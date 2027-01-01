import { MATH_CONSTANTS, SCALAR_FUNCTIONS, safeMod, safePow, samplePaletteStops } from './stdlib';
import { registerMacroGlyph } from './asciiMask';
import { ColorSpaceRegistry, defaultColorSpaceRegistry } from './colorSpaces';
import { spectrumRgb, thinFilmRgb } from './optics';
import { getLoweredAndOptimized, getLoweredProgram } from './compileCache';
import { compileJitAudioRenderer, compileJitFieldRenderer } from './jsJit';
import { classifyPostBlock, programUsesStereoPost, runAudioPostPipeline, runAudioPostStereoPipeline, runVisualPostPipeline } from './postProcessor';
import { analyzeDeterminismAndCost } from './verifier';
import { CompiledExecutor, CurveStroke, FbmslExpr, FbmslFunctionDecl, FbmslOperation, FbmslProgram } from './types';

type RegEnv = Float64Array;
type ExprThunk = (env: RegEnv) => number;
type OpRunner = (env: RegEnv, capture: ExecCapture) => void;

type ExecCapture = {
  hasOutput: boolean;
  lastVal: number;
  lastOutVal: number | null;
  hasVisualRgba: boolean;
  visR: number;
  visG: number;
  visB: number;
  visA: number;
  hasCurveXY: boolean;
  curX: number;
  curY: number;
  strokeId: number;
  hasStrokeColor: boolean;
  strokeR: number;
  strokeG: number;
  strokeB: number;
  strokeWidth: number;
  hasStereo: boolean;
  outL: number;
  outR: number;
  /** 0 = normal, 1 = break, 2 = continue */
  loopControl: 0 | 1 | 2;
};

function clamp01(v: number): number {
  if (!(v > 0)) return 0;
  if (v >= 1) return 1;
  return v;
}

function fastClamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function makeCapture(): ExecCapture {
  return {
    hasOutput: false,
    lastVal: 0,
    lastOutVal: null,
    hasVisualRgba: false,
    visR: 0,
    visG: 0,
    visB: 0,
    visA: 1,
    hasCurveXY: false,
    curX: 0,
    curY: 0,
    strokeId: 0,
    hasStrokeColor: false,
    strokeR: 0,
    strokeG: 0,
    strokeB: 0,
    strokeWidth: 0,
    hasStereo: false,
    outL: 0,
    outR: 0,
    loopControl: 0,
  };
}

function resetCapture(c: ExecCapture): void {
  c.hasOutput = false;
  c.lastVal = 0;
  c.lastOutVal = null;
  c.hasVisualRgba = false;
  c.hasCurveXY = false;
  c.strokeId = 0;
  c.hasStrokeColor = false;
  c.strokeR = 0;
  c.strokeG = 0;
  c.strokeB = 0;
  c.strokeWidth = 0;
  c.hasStereo = false;
  c.outL = 0;
  c.outR = 0;
  c.loopControl = 0;
}

export interface FbmslEvalOptions {
  registry?: ColorSpaceRegistry;
  /** Internal flag used by parity tests to compare unoptimized vs optimized execution. */
  disableOptimization?: boolean;
}

const COLOR_OUT_NAMES = new Set(['rgb', 'rgba', 'gray', 'hsl', 'hsv', 'yuv', 'cmyk', 'hex', 'spectrum', 'thin_film', 'vec3', 'vec4']);
const CURVE_OUT_NAMES = new Set(['vec2', 'polar', 'stroke', 'stereo', 'pan']);
const SWIZZLE_RE = /^[xyzwrgba]{1,4}$/;
const swizzleIdx = (ch: string): number =>
  ch === 'x' || ch === 'r' ? 0 : ch === 'y' || ch === 'g' ? 1 : ch === 'z' || ch === 'b' ? 2 : 3;

const BUILTIN_SLOTS = [
  'x',
  'y',
  'u',
  'v',
  'r',
  'theta',
  's',
  't',
  'time',
  'frame',
  'i',
  'sr',
  'dur',
  'rms',
  'bass',
  'mid',
  'high',
  'has_img',
] as const;

/**
 * Checks whether a loop body is a single un-branched guard `if (cond) { ... }`
 * whose condition only reads non-loop-index variables. Once `cond` evaluates to 0,
 * subsequent iterations can never flip it back to non-zero, so early `break` is exact.
 */
function getExactEarlyExitGuard(op: FbmslOperation): {
  condition: FbmslExpr;
  body: FbmslOperation[];
} | null {
  if (op.kind !== 'for' || !op.loop || !op.body || op.body.length !== 1) return null;
  const inner = op.body[0];
  if (inner.kind !== 'if' || !inner.branches || inner.branches.length !== 1) return null;
  if (inner.elseBody && inner.elseBody.length > 0) return null;
  const cond = inner.branches[0].condition;
  const loopVar = op.loop.varName;
  const mentionsLoopVar = (e: FbmslExpr): boolean => {
    if (e.type === 'ident') return e.name === loopVar;
    if (e.type === 'unary') return mentionsLoopVar(e.operand);
    if (e.type === 'binary') return mentionsLoopVar(e.left) || mentionsLoopVar(e.right);
    if (e.type === 'ternary') {
      return mentionsLoopVar(e.condition) || mentionsLoopVar(e.consequent) || mentionsLoopVar(e.alternate);
    }
    if (e.type === 'call') return e.args.some(mentionsLoopVar);
    if (e.type === 'array') return e.elements.some(mentionsLoopVar);
    if (e.type === 'index') return mentionsLoopVar(e.target) || mentionsLoopVar(e.index);
    if (e.type === 'member') return mentionsLoopVar(e.object);
    if (e.type === 'compose') return e.steps.some((st) => mentionsLoopVar(st.expr));
    return false;
  };
  if (mentionsLoopVar(cond)) return null;
  // Do not turn early-exit guard optimization on if body contains break/continue
  const hasLoopCtrl = (list: FbmslOperation[]): boolean =>
    list.some(
      (x) =>
        x.kind === 'break' ||
        x.kind === 'continue' ||
        (x.kind === 'if' &&
          ((x.branches?.some((b) => hasLoopCtrl(b.body)) ?? false) ||
            (x.elseBody ? hasLoopCtrl(x.elseBody) : false)))
    );
  if (hasLoopCtrl(inner.branches[0].body)) return null;
  return { condition: cond, body: inner.branches[0].body };
}

/**
 * Compiles an FBMSL semantic program into a fast, flat register-slot executor.
 * Uses integer-indexed Float64Array slots (zero string hashing, zero object deletes,
 * zero per-call heap allocations in hot loops) and pre-runs the exact IR optimizer.
 */
export function createFbmslExecutor(
  inputProgram: FbmslProgram,
  options: FbmslEvalOptions = {}
): CompiledExecutor {
  const { lowered: rawProgram, optimized: optResult } = options.disableOptimization
    ? { lowered: getLoweredProgram(inputProgram), optimized: null }
    : getLoweredAndOptimized(inputProgram);
  const program = optResult ? optResult.program : rawProgram;
  const staticVarNames = optResult ? optResult.staticVarNames : new Set<string>();
  const frameUniformVarNames = optResult ? optResult.frameUniformVarNames : new Set<string>();

  const registry = options.registry ?? defaultColorSpaceRegistry;
  const csSpec = registry.get(program.init.identity.colorSpace) ?? registry.get('RGB')!;
  const id = program.init.identity;
  const postInfo = classifyPostBlock(rawProgram);
  const processMaskDecls = rawProgram.process.masks ?? [];
  const renderExposure = program.render.exposure;
  const renderClamp = program.render.clampOutput;
  const renderGamma = program.render.gamma;
  const invGamma = renderGamma !== 1.0 ? 1 / renderGamma : 1.0;
  const needsGamma = invGamma !== 1.0;

  const fnMap = new Map<string, FbmslFunctionDecl>();
  for (const fn of program.process.functions) {
    fnMap.set(fn.name, fn);
  }

  // Assign every variable name a compact integer register slot ID
  const slotMap = new Map<string, number>();
  const getSlot = (name: string): number => {
    const existing = slotMap.get(name);
    if (existing !== undefined) return existing;
    const next = slotMap.size;
    slotMap.set(name, next);
    return next;
  };

  // Reserve builtin slots first (fixed indices for fast direct writes)
  for (const b of BUILTIN_SLOTS) getSlot(b);
  const sX = slotMap.get('x')!;
  const sY = slotMap.get('y')!;
  const sU = slotMap.get('u')!;
  const sV = slotMap.get('v')!;
  const sR = slotMap.get('r')!;
  const sTheta = slotMap.get('theta')!;
  const sS = slotMap.get('s')!;
  const sT = slotMap.get('t')!;
  const sTime = slotMap.get('time')!;
  const sFrame = slotMap.get('frame')!;
  const sI = slotMap.get('i')!;
  const sSr = slotMap.get('sr')!;
  const sDur = slotMap.get('dur')!;

  const paramSlots = program.init.params.map((p) => ({
    name: p.name,
    defaultValue: p.defaultValue,
    slot: getSlot(p.name),
  }));
  const channelSlots = program.init.channels.map((c) => ({
    slot: getSlot(c.variableName),
    initValue: c.canonicalName === 'A' ? 1 : 0,
  }));
  const stateDecls = program.init.states ?? [];
  const sampleSlots = program.init.samples.map((s) => getSlot(s.name));
  const initVarDefs = program.init.variables.map((v) => ({
    slot: getSlot(v.name),
    expr: v.expr,
  }));

  // Detect history() / history_uv() / optical_flow() / flow_warp() usage for lazy ring buffer
  let usesHistory = false;
  const detectHistory = (expr: FbmslExpr): void => {
    if (usesHistory) return;
    if (expr.type === 'call') {
      if (
        expr.name === 'history' ||
        expr.name === 'history_uv' ||
        expr.name === 'optical_flow' ||
        expr.name === 'flow_warp'
      ) {
        usesHistory = true;
        return;
      }
      expr.args.forEach(detectHistory);
    } else if (expr.type === 'unary') detectHistory(expr.operand);
    else if (expr.type === 'binary') { detectHistory(expr.left); detectHistory(expr.right); }
    else if (expr.type === 'ternary') { detectHistory(expr.condition); detectHistory(expr.consequent); detectHistory(expr.alternate); }
    else if (expr.type === 'array') expr.elements.forEach(detectHistory);
    else if (expr.type === 'index') { detectHistory(expr.target); detectHistory(expr.index); }
    else if (expr.type === 'member') detectHistory(expr.object);
    else if (expr.type === 'compose') expr.steps.forEach((s) => detectHistory(s.expr));
  };
  const detectHistoryInOps = (ops: FbmslOperation[]): void => {
    for (const op of ops) {
      detectHistory(op.expr);
      op.branches?.forEach((b) => { detectHistory(b.condition); detectHistoryInOps(b.body); });
      if (op.elseBody) detectHistoryInOps(op.elseBody);
      if (op.body) detectHistoryInOps(op.body);
    }
  };
  detectHistoryInOps(program.process.operations);
  program.process.buffers?.forEach((b) => detectHistoryInOps(b.operations));
  const MAX_HISTORY_FRAMES = 16;
  const historyFrames: Array<{ width: number; height: number; data: Float32Array }> = [];
  let lastFrameSnap: { width: number; height: number; data: Float32Array } | null = null;
  let userAudioSample: { data: Float32Array; sampleRate: number } | null = null;
  const sampleUserAudio = (timeSec: number, pitch = 1, loop = 1): number => {
    const src = userAudioSample;
    if (!src || src.data.length === 0) return 0;
    const len = src.data.length;
    const safePitch = Number.isFinite(pitch) && Math.abs(pitch) > 1e-4 ? pitch : 1;
    const pos = timeSec * src.sampleRate * safePitch;
    let fIdx: number;
    if (loop > 0.5) {
      fIdx = ((pos % len) + len) % len;
    } else {
      if (pos < 0 || pos >= len - 1) return 0;
      fIdx = pos;
    }
    const i0 = Math.floor(fIdx) % len;
    const i1 = (i0 + 1) % len;
    const frac = fIdx - Math.floor(fIdx);
    return src.data[i0] + (src.data[i1] - src.data[i0]) * frac;
  };

  const sampleHistRgba = (kRaw: number, u: number, v: number): [number, number, number, number] => {
    const len = historyFrames.length;
    if (len === 0) return [0, 0, 0, 1];
    const k = Math.max(1, Math.min(len, Math.round(kRaw || 1)));
    const snap = historyFrames[len - k];
    if (!snap || snap.width < 1 || snap.height < 1) return [0, 0, 0, 1];
    const px = Math.max(0, Math.min(snap.width - 1, Math.round(fastClamp(u, 0, 1) * (snap.width - 1))));
    const py = Math.max(0, Math.min(snap.height - 1, Math.round(fastClamp(v, 0, 1) * (snap.height - 1))));
    const idx = (py * snap.width + px) * 4;
    return [snap.data[idx], snap.data[idx + 1], snap.data[idx + 2], snap.data[idx + 3]];
  };

  const sampleScanlineLuma = (rowNorm: number, colNorm: number): number => {
    const snap = lastFrameSnap;
    if (!snap || snap.width < 1 || snap.height < 1) return 0;
    const px = Math.max(0, Math.min(snap.width - 1, Math.round(fastClamp(colNorm, 0, 1) * (snap.width - 1))));
    const py = Math.max(0, Math.min(snap.height - 1, Math.round(fastClamp(rowNorm, 0, 1) * (snap.height - 1))));
    const idx = (py * snap.width + px) * 4;
    return 0.2126 * snap.data[idx] + 0.7152 * snap.data[idx + 1] + 0.0722 * snap.data[idx + 2];
  };

  let usesR = false;
  let usesTheta = false;
  const trackBuiltinUse = (name: string) => {
    if (name === 'r') usesR = true;
    else if (name === 'theta') usesTheta = true;
  };

  // Pre-walk all expressions & operations to allocate slots deterministically
  const scanExpr = (expr: FbmslExpr): void => {
    if (expr.type === 'ident') {
      if (!(expr.name in MATH_CONSTANTS)) {
        trackBuiltinUse(expr.name);
        getSlot(expr.name);
      }
      return;
    }
    if (expr.type === 'unary') return scanExpr(expr.operand);
    if (expr.type === 'binary') {
      scanExpr(expr.left);
      scanExpr(expr.right);
      return;
    }
    if (expr.type === 'ternary') {
      scanExpr(expr.condition);
      scanExpr(expr.consequent);
      scanExpr(expr.alternate);
      return;
    }
    if (expr.type === 'call') {
      const fn = fnMap.get(expr.name);
      if (fn) {
        fn.params.forEach((p) => getSlot(p));
        scanExpr(fn.body);
      }
      expr.args.forEach(scanExpr);
      return;
    }
    if (expr.type === 'array') {
      expr.elements.forEach(scanExpr);
      return;
    }
    if (expr.type === 'index') {
      scanExpr(expr.target);
      scanExpr(expr.index);
      return;
    }
    if (expr.type === 'member') {
      scanExpr(expr.object);
      return;
    }
    if (expr.type === 'compose') {
      expr.steps.forEach((s) => scanExpr(s.expr));
    }
  };

  // Track array literals & vector expressions bound to variable names
  const paletteMap = new Map((program.init.palettes ?? []).map((p) => [p.name, p.stops]));
  const varArrayMeta = new Map<string, { len: number; baseSlot: number }>();
  const varVecMeta = new Map<string, { slots: number[] }>();

  const scanOps = (ops: FbmslOperation[]): void => {
    for (const op of ops) {
      if (op.kind === 'break' || op.kind === 'continue') continue;
      if (op.kind === 'if' && op.branches) {
        for (const br of op.branches) {
          scanExpr(br.condition);
          scanOps(br.body);
        }
        if (op.elseBody) scanOps(op.elseBody);
      } else if (op.kind === 'for' && op.loop) {
        getSlot(op.loop.varName);
        scanExpr(op.loop.start);
        scanExpr(op.loop.end);
        if (op.loop.step) scanExpr(op.loop.step);
        if (op.body) scanOps(op.body);
      } else {
        if (op.kind === 'variable' || op.kind === 'channel') {
          getSlot(op.target);
          if (op.expr.type === 'array' && !varArrayMeta.has(op.target)) {
            const baseSlot = slotMap.size;
            for (let k = 0; k < op.expr.elements.length; k++) {
              getSlot(`__arr_${op.target}_${k}`);
            }
            varArrayMeta.set(op.target, { len: op.expr.elements.length, baseSlot });
          } else if (
            op.expr.type === 'member' &&
            op.expr.property.length >= 2 &&
            SWIZZLE_RE.test(op.expr.property) &&
            !varVecMeta.has(op.target)
          ) {
            const slots: number[] = [];
            for (let k = 0; k < op.expr.property.length; k++) slots.push(getSlot(`__vec_${op.target}_${k}`));
            varVecMeta.set(op.target, { slots });
          } else if (
            op.expr.type === 'call' &&
            (op.expr.name === 'vec2' ||
              op.expr.name === 'vec3' ||
              op.expr.name === 'vec4' ||
              op.expr.name === 'rgb' ||
              op.expr.name === 'rgba' ||
              op.expr.name === 'spectrum' ||
              op.expr.name === 'thin_film' ||
              op.expr.name === 'cmyk' ||
              op.expr.name === 'hex' ||
              op.expr.name === 'hsv' ||
              op.expr.name === 'hsl' ||
              op.expr.name === 'yuv' ||
              op.expr.name === 'palette' ||
              op.expr.name === 'gradient' ||
              op.expr.name === 'prev_frame' ||
              op.expr.name === 'prev_frame_uv' ||
              op.expr.name === 'history' ||
              op.expr.name === 'history_uv' ||
              op.expr.name === 'optical_flow' ||
              op.expr.name === 'flow_warp' ||
              op.expr.name === 'sample_img' ||
              op.expr.name === 'sample_buf' ||
              op.expr.name === 'sample_buf_uv' ||
              op.expr.name === 'audio_view') &&
            !varVecMeta.has(op.target)
          ) {
            const count =
              op.expr.name === 'vec2' || op.expr.name === 'optical_flow'
                ? 2
                : op.expr.name === 'vec4' ||
                  op.expr.name === 'rgba' ||
                  op.expr.name === 'prev_frame' ||
                  op.expr.name === 'prev_frame_uv' ||
                  op.expr.name === 'history' ||
                  op.expr.name === 'history_uv' ||
                  op.expr.name === 'flow_warp' ||
                  op.expr.name === 'sample_img' ||
                  op.expr.name === 'sample_buf' ||
                  op.expr.name === 'sample_buf_uv'
                ? 4
                : 3;
            const slots: number[] = [];
            for (let k = 0; k < count; k++) slots.push(getSlot(`__vec_${op.target}_${k}`));
            varVecMeta.set(op.target, { slots });
          }
        }
        scanExpr(op.expr);
      }
    }
  };

  // Register state declaration slots & vector metadata before scanning ops
  const stateSlots = stateDecls.map((st) => {
    const baseSlot = getSlot(st.name);
    const vecSlots: number[] = [];
    if (st.dim >= 2) {
      for (let k = 0; k < st.dim; k++) vecSlots.push(getSlot(`__vec_${st.name}_${k}`));
      varVecMeta.set(st.name, { slots: vecSlots });
    }
    scanExpr(st.initial);
    return { name: st.name, dim: st.dim, baseSlot, vecSlots, initial: st.initial };
  });

  initVarDefs.forEach((v) => scanExpr(v.expr));
  const allOps = [...program.process.operations].sort((a, b) => a.orderIndex - b.orderIndex);
  const nextOps = allOps.filter((op) => op.kind === 'next');
  const processOpsNoNext = allOps.filter((op) => op.kind !== 'next');
  scanOps(allOps);
  const sAudio = getSlot('audio');
  const sSound = getSlot('sound');

  const applyRenderTone = (v: number): number => {
    let val = v * renderExposure;
    if (renderClamp) val = clamp01(val);
    if (needsGamma) {
      val = Math.pow(val > 0 ? val : 0, invGamma);
    }
    return clamp01(val);
  };

  // Pre-compile expressions into register-indexed closures
  const compileExpr = (expr: FbmslExpr, depth = 0): ExprThunk => {
    if (depth > 64) return () => 0;
    switch (expr.type) {
      case 'number': {
        const val = expr.value;
        return () => val;
      }
      case 'string': {
        return () => 0;
      }
      case 'ident': {
        if (expr.name in MATH_CONSTANTS) {
          const c = MATH_CONSTANTS[expr.name];
          return () => c;
        }
        const slot = getSlot(expr.name);
        return (env) => env[slot];
      }
      case 'unary': {
        const inner = compileExpr(expr.operand, depth + 1);
        if (expr.op === '-') return (env) => -inner(env);
        return (env) => (inner(env) === 0 ? 1 : 0);
      }
      case 'binary': {
        // Fast-path leaf operands (eliminates 2 indirect closure calls per arithmetic op)
        const le = expr.left;
        const re = expr.right;
        const lIsReg = le.type === 'ident' && !(le.name in MATH_CONSTANTS);
        const rIsReg = re.type === 'ident' && !(re.name in MATH_CONSTANTS);
        const lIsNum = le.type === 'number' || (le.type === 'ident' && le.name in MATH_CONSTANTS);
        const rIsNum = re.type === 'number' || (re.type === 'ident' && re.name in MATH_CONSTANTS);
        const lLit = le.type === 'number' ? le.value : le.type === 'ident' ? MATH_CONSTANTS[le.name] : 0;
        const rLit = re.type === 'number' ? re.value : re.type === 'ident' ? MATH_CONSTANTS[re.name] : 0;
        const ls = lIsReg ? getSlot(le.name) : 0;
        const rs = rIsReg ? getSlot(re.name) : 0;

        if (lIsReg && rIsReg) {
          switch (expr.op) {
            case '+': return (env) => env[ls] + env[rs];
            case '-': return (env) => env[ls] - env[rs];
            case '*': return (env) => env[ls] * env[rs];
            case '/': return (env) => { const rv = env[rs]; return rv === 0 ? 0 : env[ls] / rv; };
            case '<': return (env) => (env[ls] < env[rs] ? 1 : 0);
            case '<=': return (env) => (env[ls] <= env[rs] ? 1 : 0);
            case '>': return (env) => (env[ls] > env[rs] ? 1 : 0);
            case '>=': return (env) => (env[ls] >= env[rs] ? 1 : 0);
            case '==': return (env) => (env[ls] === env[rs] ? 1 : 0);
            case '!=': return (env) => (env[ls] !== env[rs] ? 1 : 0);
          }
        } else if (lIsReg && rIsNum) {
          switch (expr.op) {
            case '+': return (env) => env[ls] + rLit;
            case '-': return (env) => env[ls] - rLit;
            case '*': return (env) => env[ls] * rLit;
            case '/': return rLit === 0 ? () => 0 : (env) => env[ls] / rLit;
            case '<': return (env) => (env[ls] < rLit ? 1 : 0);
            case '<=': return (env) => (env[ls] <= rLit ? 1 : 0);
            case '>': return (env) => (env[ls] > rLit ? 1 : 0);
            case '>=': return (env) => (env[ls] >= rLit ? 1 : 0);
            case '==': return (env) => (env[ls] === rLit ? 1 : 0);
            case '!=': return (env) => (env[ls] !== rLit ? 1 : 0);
          }
        } else if (lIsNum && rIsReg) {
          switch (expr.op) {
            case '+': return (env) => lLit + env[rs];
            case '-': return (env) => lLit - env[rs];
            case '*': return (env) => lLit * env[rs];
            case '/': return (env) => { const rv = env[rs]; return rv === 0 ? 0 : lLit / rv; };
            case '<': return (env) => (lLit < env[rs] ? 1 : 0);
            case '<=': return (env) => (lLit <= env[rs] ? 1 : 0);
            case '>': return (env) => (lLit > env[rs] ? 1 : 0);
            case '>=': return (env) => (lLit >= env[rs] ? 1 : 0);
            case '==': return (env) => (lLit === env[rs] ? 1 : 0);
            case '!=': return (env) => (lLit !== env[rs] ? 1 : 0);
          }
        }

        const l = compileExpr(le, depth + 1);
        const r = compileExpr(re, depth + 1);
        switch (expr.op) {
          case '+': return (env) => l(env) + r(env);
          case '-': return (env) => l(env) - r(env);
          case '*': return (env) => l(env) * r(env);
          case '/': return (env) => { const rv = r(env); return rv === 0 ? 0 : l(env) / rv; };
          case '%': return (env) => safeMod(l(env), r(env));
          case '^': return (env) => safePow(l(env), r(env));
          case '<': return (env) => (l(env) < r(env) ? 1 : 0);
          case '<=': return (env) => (l(env) <= r(env) ? 1 : 0);
          case '>': return (env) => (l(env) > r(env) ? 1 : 0);
          case '>=': return (env) => (l(env) >= r(env) ? 1 : 0);
          case '==': return (env) => (l(env) === r(env) ? 1 : 0);
          case '!=': return (env) => (l(env) !== r(env) ? 1 : 0);
          case '&&': return (env) => (l(env) !== 0 ? (r(env) !== 0 ? 1 : 0) : 0);
          case '||': return (env) => (l(env) !== 0 ? 1 : (r(env) !== 0 ? 1 : 0));
          default: return () => 0;
        }
      }
      case 'ternary': {
        const c = compileExpr(expr.condition, depth + 1);
        const a = compileExpr(expr.consequent, depth + 1);
        const b = compileExpr(expr.alternate, depth + 1);
        return (env) => (c(env) !== 0 ? a(env) : b(env));
      }
      case 'array': {
        const f0 = expr.elements[0] ? compileExpr(expr.elements[0], depth + 1) : () => 0;
        return f0;
      }
      case 'index': {
        const idxFn = compileExpr(expr.index, depth + 1);
        if (expr.target.type === 'array') {
          const elemFns = expr.target.elements.map((e) => compileExpr(e, depth + 1));
          const len = elemFns.length;
          if (len === 0) return () => 0;
          return (env) => {
            const rawIdx = Math.floor(idxFn(env));
            const i = rawIdx < 0 ? 0 : rawIdx >= len ? len - 1 : rawIdx;
            return elemFns[i](env);
          };
        }
        if (expr.target.type === 'ident') {
          const meta = varArrayMeta.get(expr.target.name);
          if (meta && meta.len > 0) {
            const base = meta.baseSlot;
            const last = meta.len - 1;
            return (env) => {
              const rawIdx = Math.floor(idxFn(env));
              const i = rawIdx < 0 ? 0 : rawIdx > last ? last : rawIdx;
              return env[base + i];
            };
          }
        }
        return () => 0;
      }
      case 'member': {
        const prop = expr.property;
        if (prop === 'len' || prop === 'length') {
          if (expr.object.type === 'array') {
            const len = expr.object.elements.length;
            return () => len;
          }
          if (expr.object.type === 'ident') {
            const meta = varArrayMeta.get(expr.object.name);
            if (meta) {
              const len = meta.len;
              return () => len;
            }
            const vMeta = varVecMeta.get(expr.object.name);
            if (vMeta) {
              const slots = vMeta.slots;
              if (slots.length === 2) {
                const s0 = slots[0];
                const s1 = slots[1];
                return (env) => Math.hypot(env[s0], env[s1]);
              }
              if (slots.length === 3) {
                const s0 = slots[0];
                const s1 = slots[1];
                const s2 = slots[2];
                return (env) => Math.hypot(env[s0], env[s1], env[s2]);
              }
              if (slots.length >= 4) {
                const s0 = slots[0];
                const s1 = slots[1];
                const s2 = slots[2];
                const s3 = slots[3];
                return (env) => Math.sqrt(env[s0] * env[s0] + env[s1] * env[s1] + env[s2] * env[s2] + env[s3] * env[s3]);
              }
            }
          }
          if (expr.object.type === 'call') {
            const nm = expr.object.name;
            if (nm === 'vec2' || nm === 'vec3' || nm === 'rgb' || nm === 'rgba') {
              const argFns = expr.object.args.map((a) => compileExpr(a, depth + 1));
              return (env) => {
                let sum = 0;
                for (let k = 0; k < argFns.length; k++) {
                  const v = argFns[k](env);
                  sum += v * v;
                }
                return Math.sqrt(sum);
              };
            }
          }
          return () => 0;
        }
        const compIdx = SWIZZLE_RE.test(prop) ? swizzleIdx(prop[0]) : 0;
        if (expr.object.type === 'call') {
          const nm = expr.object.name;
          if (nm === 'palette' || nm === 'gradient') {
            const palArg = expr.object.args[0];
            const tFn = expr.object.args[1] ? compileExpr(expr.object.args[1], depth + 1) : () => 0;
            const stops = palArg?.type === 'ident' ? paletteMap.get(palArg.name) : undefined;
            if (stops && compIdx < 3) {
              const ci = compIdx as 0 | 1 | 2;
              return (env) => samplePaletteStops(stops, tFn(env))[ci];
            }
            return () => 0;
          }
          if (nm === 'spectrum') {
            const wlFn = expr.object.args[0] ? compileExpr(expr.object.args[0], depth + 1) : () => 550;
            return (env) => (compIdx < 3 ? spectrumRgb(wlFn(env))[compIdx] : 1);
          }
          if (nm === 'thin_film') {
            const dFn = expr.object.args[0] ? compileExpr(expr.object.args[0], depth + 1) : () => 300;
            const cFn = expr.object.args[1] ? compileExpr(expr.object.args[1], depth + 1) : () => 1;
            const iFn = expr.object.args[2] ? compileExpr(expr.object.args[2], depth + 1) : () => 1.38;
            return (env) => (compIdx < 3 ? thinFilmRgb(dFn(env), cFn(env), iFn(env))[compIdx] : 1);
          }
          if (nm === 'history' || nm === 'history_uv') {
            const kFn = expr.object.args[0] ? compileExpr(expr.object.args[0], depth + 1) : () => 1;
            const xFn = expr.object.args[1] ? compileExpr(expr.object.args[1], depth + 1) : null;
            const yFn = expr.object.args[2] ? compileExpr(expr.object.args[2], depth + 1) : null;
            const isUv = nm === 'history_uv';
            return (env) => {
              const uVal = xFn ? (isUv ? xFn(env) : 0.5 + 0.5 * xFn(env)) : env[sU];
              const vVal = yFn ? (isUv ? yFn(env) : 0.5 - 0.5 * yFn(env)) : env[sV];
              return sampleHistRgba(kFn(env), uVal, vVal)[compIdx] ?? 0;
            };
          }
          if (nm === 'vec2' || nm === 'vec3' || nm === 'vec4' || nm === 'rgb' || nm === 'rgba') {
            const a = expr.object.args[compIdx];
            return a ? compileExpr(a, depth + 1) : () => (compIdx === 3 ? 1 : 0);
          }
          if (nm === 'cmyk' || nm === 'hex' || nm === 'hsv' || nm === 'hsl' || nm === 'yuv') {
            const spec = registry.get(nm.toUpperCase());
            if (spec && compIdx < 4) {
              const argFns = expr.object.args.map((a) => compileExpr(a, depth + 1));
              const comps = new Array<number>(argFns.length);
              return (env) => {
                for (let k = 0; k < argFns.length; k++) comps[k] = argFns[k](env);
                return spec.toRgba(comps)[compIdx];
              };
            }
          }
        }
        if (expr.object.type === 'ident') {
          const vMeta = varVecMeta.get(expr.object.name);
          if (vMeta && compIdx < vMeta.slots.length) {
            const s = vMeta.slots[compIdx];
            return (env) => env[s];
          }
        }
        return compileExpr(expr.object, depth + 1);
      }
      case 'compose': {
        const seed = compileExpr(expr.steps[0].expr, depth + 1);
        const steps = expr.steps.slice(1).map((s) => ({
          op: s.op,
          fn: compileExpr(s.expr, depth + 1),
        }));
        return (env) => {
          let acc = seed(env);
          for (let i = 0; i < steps.length; i++) {
            const rhs = steps[i].fn(env);
            switch (steps[i].op) {
              case '+': acc += rhs; break;
              case '-': acc -= rhs; break;
              case '*': acc *= rhs; break;
              case '/': acc = rhs === 0 ? 0 : acc / rhs; break;
              case '%': acc = rhs === 0 ? 0 : ((acc % rhs) + rhs) % rhs; break;
              case '^': acc = Math.pow(acc > 0 ? acc : 0, rhs); break;
            }
          }
          return Number.isFinite(acc) ? acc : 0;
        };
      }
      case 'call': {
        if ((expr.name === 'sample' || expr.name === 'prev') && expr.args.length >= 1) {
          return compileExpr(expr.args[0], depth + 1);
        }
        if (expr.name === 'sonify') {
          const rowFn = expr.args[1] ? compileExpr(expr.args[1], depth + 1) : () => 0.5;
          return (env) => {
            const durVal = env[sDur] > 0 ? env[sDur] : 1;
            const col = ((env[sT] / durVal) % 1 + 1) % 1;
            return (sampleScanlineLuma(rowFn(env), col) * 2 - 1);
          };
        }
        if (expr.name === 'sonify_col') {
          const colFn = expr.args[1] ? compileExpr(expr.args[1], depth + 1) : () => 0.5;
          return (env) => {
            const durVal = env[sDur] > 0 ? env[sDur] : 1;
            const row = ((env[sT] / durVal) % 1 + 1) % 1;
            return (sampleScanlineLuma(row, colFn(env)) * 2 - 1);
          };
        }
        if (expr.name === 'sample_audio') {
          const tFn = expr.args[0] ? compileExpr(expr.args[0], depth + 1) : (env: RegEnv) => env[sT];
          const pFn = expr.args[1] ? compileExpr(expr.args[1], depth + 1) : () => 1;
          const lFn = expr.args[2] ? compileExpr(expr.args[2], depth + 1) : () => 1;
          return (env) => sampleUserAudio(tFn(env), pFn(env), lFn(env));
        }
        if (expr.name === 'wavetable') {
          const phFn = expr.args[1] ? compileExpr(expr.args[1], depth + 1) : () => 0;
          const rowFn = expr.args[2] ? compileExpr(expr.args[2], depth + 1) : () => 0.5;
          return (env) => {
            const ph = ((phFn(env) % 1) + 1) % 1;
            return (sampleScanlineLuma(rowFn(env), ph) * 2 - 1);
          };
        }
        if (expr.name === 'history' || expr.name === 'history_uv' || expr.name === 'flow_warp') {
          const kFn = expr.args[0] ? compileExpr(expr.args[0], depth + 1) : () => 1;
          const isUv = expr.name !== 'history';
          const xFn = expr.args[1] ? compileExpr(expr.args[1], depth + 1) : null;
          const yFn = expr.args[2] ? compileExpr(expr.args[2], depth + 1) : null;
          return (env) => {
            const uVal = xFn ? (isUv ? xFn(env) : 0.5 + 0.5 * xFn(env)) : env[sU];
            const vVal = yFn ? (isUv ? yFn(env) : 0.5 - 0.5 * yFn(env)) : env[sV];
            return sampleHistRgba(expr.name === 'flow_warp' ? 1 : kFn(env), uVal, vVal)[0];
          };
        }
        if (expr.name === 'optical_flow') {
          return () => 0;
        }
        if (expr.name === 'spectrum') {
          const wlFn = expr.args[0] ? compileExpr(expr.args[0], depth + 1) : () => 550;
          return (env) => spectrumRgb(wlFn(env))[0];
        }
        if (expr.name === 'thin_film') {
          const dFn = expr.args[0] ? compileExpr(expr.args[0], depth + 1) : () => 300;
          const cFn = expr.args[1] ? compileExpr(expr.args[1], depth + 1) : () => 1;
          const iFn = expr.args[2] ? compileExpr(expr.args[2], depth + 1) : () => 1.38;
          return (env) => thinFilmRgb(dFn(env), cFn(env), iFn(env))[0];
        }
        if (
          expr.name === 'prev_frame' ||
          expr.name === 'prev_frame_uv' ||
          expr.name === 'sample_img' ||
          expr.name === 'sample_buf' ||
          expr.name === 'sample_buf_uv' ||
          expr.name === 'audio_view' ||
          expr.name === 'audio_env_max' ||
          expr.name === 'audio_env_min' ||
          expr.name === 'audio_dry_max' ||
          expr.name === 'audio_dry_min' ||
          expr.name === 'audio_wave' ||
          expr.name === 'audio_wave_dry' ||
          expr.name === 'audio_fft' ||
          expr.name === 'audio_fft_dry' ||
          expr.name === 'audio_stft'
        ) {
          return () => 0;
        }

        if (
          (expr.name === 'palette_r' ||
            expr.name === 'palette_g' ||
            expr.name === 'palette_b' ||
            expr.name === 'gradient_r' ||
            expr.name === 'gradient_g' ||
            expr.name === 'gradient_b') &&
          expr.args.length >= 2
        ) {
          const palArg = expr.args[0];
          const tFn = compileExpr(expr.args[1], depth + 1);
          const stops = palArg.type === 'ident' ? paletteMap.get(palArg.name) : undefined;
          const ch = expr.name.endsWith('_r') ? 0 : expr.name.endsWith('_g') ? 1 : 2;
          if (stops) return (env) => samplePaletteStops(stops, tFn(env))[ch];
          return () => 0;
        }

        const userFn = fnMap.get(expr.name);
        if (userFn) {
          const n = userFn.params.length;
          const pSlots = new Int32Array(n);
          for (let i = 0; i < n; i++) pSlots[i] = getSlot(userFn.params[i]);
          const compiledArgs = userFn.params.map((_, i) =>
            expr.args[i] ? compileExpr(expr.args[i], depth + 1) : () => 0
          );
          const bodyThunk = compileExpr(userFn.body, depth + 1);
          // Fast zero-alloc scratch for non-reentrant calls; stack-safe fallback for nested f(f(x))
          const saved = new Float64Array(n);
          const evaled = new Float64Array(n);
          let inUse = false;
          return (env) => {
            if (!inUse) {
              inUse = true;
              try {
                for (let i = 0; i < n; i++) evaled[i] = compiledArgs[i](env);
                for (let i = 0; i < n; i++) {
                  const s = pSlots[i];
                  saved[i] = env[s];
                  env[s] = evaled[i];
                }
                const res = bodyThunk(env);
                for (let i = 0; i < n; i++) env[pSlots[i]] = saved[i];
                return Number.isFinite(res) ? res : 0;
              } finally {
                inUse = false;
              }
            }
            const localEval = new Float64Array(n);
            const localSave = new Float64Array(n);
            for (let i = 0; i < n; i++) localEval[i] = compiledArgs[i](env);
            for (let i = 0; i < n; i++) {
              const s = pSlots[i];
              localSave[i] = env[s];
              env[s] = localEval[i];
            }
            const res = bodyThunk(env);
            for (let i = 0; i < n; i++) env[pSlots[i]] = localSave[i];
            return Number.isFinite(res) ? res : 0;
          };
        }

        // Inline fast-paths for the hottest stdlib math primitives
        const argc = expr.args.length;
        if (argc === 1) {
          const a0 = compileExpr(expr.args[0], depth + 1);
          switch (expr.name) {
            case 'sin': return (env) => Math.sin(a0(env));
            case 'cos': return (env) => Math.cos(a0(env));
            case 'abs': return (env) => Math.abs(a0(env));
            case 'floor': return (env) => Math.floor(a0(env));
            case 'ceil': return (env) => Math.ceil(a0(env));
            case 'round': return (env) => Math.round(a0(env));
            case 'fract': return (env) => { const v = a0(env); return v - Math.floor(v); };
            case 'sqrt': return (env) => { const v = a0(env); return v > 0 ? Math.sqrt(v) : 0; };
            case 'exp': return (env) => Math.exp(fastClamp(a0(env), -40, 40));
            case 'log': return (env) => { const v = a0(env); return Math.log(v > 1e-9 ? v : 1e-9); };
            case 'tanh': return (env) => Math.tanh(a0(env));
            case 'sign': return (env) => Math.sign(a0(env));
          }
        } else if (argc === 2) {
          const a0 = compileExpr(expr.args[0], depth + 1);
          const a1 = compileExpr(expr.args[1], depth + 1);
          switch (expr.name) {
            case 'hypot': return (env) => { const x = a0(env); const y = a1(env); return Math.sqrt(x * x + y * y); };
            case 'atan2': return (env) => Math.atan2(a0(env), a1(env));
            case 'min': return (env) => { const x = a0(env); const y = a1(env); return x < y ? x : y; };
            case 'max': return (env) => { const x = a0(env); const y = a1(env); return x > y ? x : y; };
            case 'step': return (env) => (a1(env) < a0(env) ? 0 : 1);
            case 'pow': return (env) => safePow(a0(env), a1(env));
            case 'mod': return (env) => safeMod(a0(env), a1(env));
          }
        } else if (argc === 3) {
          const a0 = compileExpr(expr.args[0], depth + 1);
          const a1 = compileExpr(expr.args[1], depth + 1);
          const a2 = compileExpr(expr.args[2], depth + 1);
          switch (expr.name) {
            case 'clamp': return (env) => fastClamp(a0(env), a1(env), a2(env));
            case 'mix':
            case 'lerp':
              return (env) => {
                const x = a0(env);
                const y = a1(env);
                return x + (y - x) * a2(env);
              };
            case 'smoothstep': return (env) => {
              const e0 = a0(env);
              const e1 = a1(env);
              const x = a2(env);
              if (e0 === e1) return x < e0 ? 0 : 1;
              const u = fastClamp((x - e0) / (e1 - e0), 0, 1);
              return u * u * (3 - 2 * u);
            };
          }
        }

        const std = SCALAR_FUNCTIONS[expr.name];
        if (!std) return () => 0;
        const fn = std.fn;
        if (argc === 0) {
          return () => {
            const res = fn();
            return Number.isFinite(res) ? res : 0;
          };
        }
        if (argc === 1) {
          const a0 = compileExpr(expr.args[0], depth + 1);
          return (env) => {
            const res = fn(a0(env));
            return Number.isFinite(res) ? res : 0;
          };
        }
        if (argc === 2) {
          const a0 = compileExpr(expr.args[0], depth + 1);
          const a1 = compileExpr(expr.args[1], depth + 1);
          return (env) => {
            const res = fn(a0(env), a1(env));
            return Number.isFinite(res) ? res : 0;
          };
        }
        if (argc === 3) {
          const a0 = compileExpr(expr.args[0], depth + 1);
          const a1 = compileExpr(expr.args[1], depth + 1);
          const a2 = compileExpr(expr.args[2], depth + 1);
          return (env) => {
            const res = fn(a0(env), a1(env), a2(env));
            return Number.isFinite(res) ? res : 0;
          };
        }
        const argThunks = expr.args.map((a) => compileExpr(a, depth + 1));
        const scratch = new Array<number>(argc);
        return (env) => {
          for (let i = 0; i < argc; i++) scratch[i] = argThunks[i](env);
          const res = fn(...scratch);
          return Number.isFinite(res) ? res : 0;
        };
      }
    }
  };

  // Pre-compile init variables
  const initVarThunks = initVarDefs.map((v) => ({
    slot: v.slot,
    thunk: compileExpr(v.expr),
  }));

  // Separate top-level static / frame-uniform operations so tight loops skip them entirely
  const staticOps: FbmslOperation[] = [];
  const frameUniformOps: FbmslOperation[] = [];
  const hotOps: FbmslOperation[] = [];
  for (const op of processOpsNoNext) {
    if (
      op.kind === 'variable' &&
      staticVarNames.has(op.target) &&
      !varArrayMeta.has(op.target) &&
      !varVecMeta.has(op.target)
    ) {
      staticOps.push(op);
    } else if (
      op.kind === 'variable' &&
      frameUniformVarNames.has(op.target) &&
      !varArrayMeta.has(op.target) &&
      !varVecMeta.has(op.target)
    ) {
      frameUniformOps.push(op);
    } else {
      hotOps.push(op);
    }
  }

  const trackLastVal = program.render.mode === 'audio';

  // Pre-compile process operations into direct register-slot runners
  const compileOpList = (list: FbmslOperation[]): OpRunner => {
    const runners: OpRunner[] = list.map((op) => {
      if (op.kind === 'break') {
        return (_env, capture) => {
          capture.loopControl = 1;
        };
      }
      if (op.kind === 'continue') {
        return (_env, capture) => {
          capture.loopControl = 2;
        };
      }
      if (op.kind === 'if' && op.branches) {
        if (op.branches.length === 1 && (!op.elseBody || op.elseBody.length === 0)) {
          const cond = compileExpr(op.branches[0].condition);
          const bodyRun = compileOpList(op.branches[0].body);
          return (env, capture) => {
            if (cond(env) !== 0) bodyRun(env, capture);
          };
        }
        const branches = op.branches.map((br) => ({
          cond: compileExpr(br.condition),
          run: compileOpList(br.body),
        }));
        const elseRun = op.elseBody ? compileOpList(op.elseBody) : null;
        return (env, capture) => {
          for (let b = 0; b < branches.length; b++) {
            if (branches[b].cond(env) !== 0) {
              branches[b].run(env, capture);
              return;
            }
          }
          if (elseRun) elseRun(env, capture);
        };
      }

      if (op.kind === 'for' && op.loop) {
        const startFn = compileExpr(op.loop.start);
        const endFn = compileExpr(op.loop.end);
        const stepFn = op.loop.step ? compileExpr(op.loop.step) : () => 1;
        const lvSlot = getSlot(op.loop.varName);
        const isCountLoop = Boolean(op.loop.isCountLoop);
        const earlyExit = getExactEarlyExitGuard(op);
        if (earlyExit) {
          const guardCond = compileExpr(earlyExit.condition);
          const guardBody = compileOpList(earlyExit.body);
          return (env, capture) => {
            const start = startFn(env);
            const end = endFn(env);
            const step = stepFn(env);
            if (
              Math.abs(step) < 1e-9 ||
              !Number.isFinite(start) ||
              !Number.isFinite(end) ||
              !Number.isFinite(step)
            ) {
              return;
            }
            let val = start;
            for (let iter = 0; iter < 256; iter++) {
              if (isCountLoop) {
                if (val >= end) break;
              } else if (step > 0 ? val > end : val < end) {
                break;
              }
              if (guardCond(env) === 0) break;
              env[lvSlot] = val;
              guardBody(env, capture);
              val += step;
            }
          };
        }

        const bodyRun = compileOpList(op.body ?? []);
        return (env, capture) => {
          const start = startFn(env);
          const end = endFn(env);
          const step = stepFn(env);
          if (
            Math.abs(step) < 1e-9 ||
            !Number.isFinite(start) ||
            !Number.isFinite(end) ||
            !Number.isFinite(step)
          ) {
            return;
          }
          let val = start;
          for (let iter = 0; iter < 256; iter++) {
            if (isCountLoop) {
              if (val >= end) break;
            } else if (step > 0 ? val > end : val < end) {
              break;
            }
            env[lvSlot] = val;
            bodyRun(env, capture);
            if (capture.loopControl === 1) {
              capture.loopControl = 0;
              break;
            }
            if (capture.loopControl === 2) {
              capture.loopControl = 0;
            }
            val += step;
          }
        };
      }

      if (op.kind === 'output') {
        if (
          op.expr.type === 'call' &&
          (op.expr.name === 'palette' || op.expr.name === 'gradient') &&
          op.expr.args.length >= 2
        ) {
          const palArg = op.expr.args[0];
          const tFn = compileExpr(op.expr.args[1]);
          const stops = palArg.type === 'ident' ? paletteMap.get(palArg.name) : undefined;
          return (env, capture) => {
            const rgb = stops ? samplePaletteStops(stops, tFn(env)) : ([0, 0, 0] as [number, number, number]);
            capture.hasOutput = true;
            capture.hasVisualRgba = true;
            capture.visR = applyRenderTone(rgb[0]);
            capture.visG = applyRenderTone(rgb[1]);
            capture.visB = applyRenderTone(rgb[2]);
            capture.visA = 1;
          };
        }
        if (op.expr.type === 'call' && COLOR_OUT_NAMES.has(op.expr.name)) {
          const name = op.expr.name;
          if (name === 'spectrum') {
            const wlFn = op.expr.args[0] ? compileExpr(op.expr.args[0]) : () => 550;
            return (env, capture) => {
              const rgb = spectrumRgb(wlFn(env));
              capture.hasOutput = true;
              capture.hasVisualRgba = true;
              capture.visR = applyRenderTone(rgb[0]);
              capture.visG = applyRenderTone(rgb[1]);
              capture.visB = applyRenderTone(rgb[2]);
              capture.visA = 1;
            };
          }
          if (name === 'thin_film') {
            const dFn = op.expr.args[0] ? compileExpr(op.expr.args[0]) : () => 300;
            const cFn = op.expr.args[1] ? compileExpr(op.expr.args[1]) : () => 1;
            const iFn = op.expr.args[2] ? compileExpr(op.expr.args[2]) : () => 1.38;
            return (env, capture) => {
              const rgb = thinFilmRgb(dFn(env), cFn(env), iFn(env));
              capture.hasOutput = true;
              capture.hasVisualRgba = true;
              capture.visR = applyRenderTone(rgb[0]);
              capture.visG = applyRenderTone(rgb[1]);
              capture.visB = applyRenderTone(rgb[2]);
              capture.visA = 1;
            };
          }
          if (name === 'rgb' || name === 'rgba' || name === 'vec3' || name === 'vec4') {
            const c0 = op.expr.args[0] ? compileExpr(op.expr.args[0]) : () => 0;
            const c1 = op.expr.args[1] ? compileExpr(op.expr.args[1]) : () => 0;
            const c2 = op.expr.args[2] ? compileExpr(op.expr.args[2]) : () => 0;
            const c3 = op.expr.args[3] ? compileExpr(op.expr.args[3]) : null;
            return (env, capture) => {
              capture.hasOutput = true;
              capture.hasVisualRgba = true;
              capture.visR = applyRenderTone(c0(env));
              capture.visG = applyRenderTone(c1(env));
              capture.visB = applyRenderTone(c2(env));
              capture.visA = c3 ? clamp01(c3(env)) : 1;
            };
          }
          if (name === 'gray') {
            const gFn = op.expr.args[0] ? compileExpr(op.expr.args[0]) : () => 0;
            return (env, capture) => {
              const g = applyRenderTone(gFn(env));
              capture.hasOutput = true;
              capture.hasVisualRgba = true;
              capture.visR = g;
              capture.visG = g;
              capture.visB = g;
              capture.visA = 1;
            };
          }
          const spec = registry.get(name.toUpperCase()) ?? csSpec;
          const argFns = op.expr.args.map((a) => compileExpr(a));
          const comps = new Array<number>(argFns.length);
          return (env, capture) => {
            for (let i = 0; i < argFns.length; i++) comps[i] = argFns[i](env);
            const rgba = spec.toRgba(comps);
            capture.hasOutput = true;
            capture.hasVisualRgba = true;
            capture.visR = applyRenderTone(rgba[0]);
            capture.visG = applyRenderTone(rgba[1]);
            capture.visB = applyRenderTone(rgba[2]);
            capture.visA = rgba[3];
          };
        }

        if (op.expr.type === 'call' && CURVE_OUT_NAMES.has(op.expr.name)) {
          const name = op.expr.name;
          const a0 = op.expr.args[0] ? compileExpr(op.expr.args[0]) : () => 0;
          const a1 = op.expr.args[1] ? compileExpr(op.expr.args[1]) : () => 0;
          if (name === 'stroke') {
            const a2 = op.expr.args[2] ? compileExpr(op.expr.args[2]) : () => 0;
            const hasCol = op.expr.args.length >= 6;
            const a3 = hasCol ? compileExpr(op.expr.args[3]) : () => 0;
            const a4 = hasCol ? compileExpr(op.expr.args[4]) : () => 0;
            const a5 = hasCol ? compileExpr(op.expr.args[5]) : () => 0;
            const a6 = op.expr.args[6] ? compileExpr(op.expr.args[6]) : () => 0;
            return (env, capture) => {
              capture.hasOutput = true;
              capture.hasCurveXY = true;
              capture.curX = a0(env) + id.xOffset;
              capture.curY = a1(env) + id.yOffset;
              capture.strokeId = Math.round(a2(env));
              if (hasCol) {
                capture.hasStrokeColor = true;
                capture.strokeR = clamp01(a3(env));
                capture.strokeG = clamp01(a4(env));
                capture.strokeB = clamp01(a5(env));
              }
              const w = a6(env);
              if (w > 0) capture.strokeWidth = Math.min(24, w);
            };
          }
          if (name === 'stereo' || name === 'pan') {
            return (env, capture) => {
              capture.hasOutput = true;
              capture.hasStereo = true;
              if (name === 'stereo') {
                capture.outL = a0(env);
                capture.outR = a1(env);
              } else {
                const sig = a0(env);
                const p = fastClamp(a1(env), -1, 1);
                const ang = (p * 0.5 + 0.5) * Math.PI * 0.5;
                capture.outL = sig * Math.cos(ang);
                capture.outR = sig * Math.sin(ang);
              }
              capture.lastVal = 0.5 * (capture.outL + capture.outR);
              capture.lastOutVal = capture.lastVal;
            };
          }
          if (name === 'vec2') {
            if (program.render.mode === 'audio') {
              return (env, capture) => {
                capture.hasOutput = true;
                capture.hasStereo = true;
                capture.outL = a0(env);
                capture.outR = a1(env);
                capture.lastVal = 0.5 * (capture.outL + capture.outR);
                capture.lastOutVal = capture.lastVal;
              };
            }
            return (env, capture) => {
              capture.hasOutput = true;
              capture.hasCurveXY = true;
              capture.curX = a0(env) + id.xOffset;
              capture.curY = a1(env) + id.yOffset;
            };
          }
          return (env, capture) => {
            const rad = a0(env);
            const ang = a1(env);
            capture.hasOutput = true;
            capture.hasCurveXY = true;
            capture.curX = rad * Math.cos(ang) + id.xOffset;
            capture.curY = rad * Math.sin(ang) + id.yOffset;
          };
        }

        // Support outputting a swizzled vector directly e.g. `output c.bgr;`
        if (op.expr.type === 'member' && op.expr.property.length >= 2 && SWIZZLE_RE.test(op.expr.property)) {
          const prop = op.expr.property;
          const obj = op.expr.object;
          const compFn = (ci: number): ExprThunk =>
            compileExpr({ type: 'member', object: obj, property: prop[ci] ?? 'x', span: op.span });
          const f0 = compFn(0);
          const f1 = compFn(1);
          const f2 = prop.length >= 3 ? compFn(2) : () => 0;
          const f3 = prop.length >= 4 ? compFn(3) : () => 1;
          return (env, capture) => {
            capture.hasOutput = true;
            capture.hasVisualRgba = true;
            capture.visR = applyRenderTone(f0(env));
            capture.visG = applyRenderTone(f1(env));
            capture.visB = applyRenderTone(f2(env));
            capture.visA = clamp01(f3(env));
          };
        }

        const valFn = compileExpr(op.expr);
        return (env, capture) => {
          const val = valFn(env);
          capture.hasOutput = true;
          capture.lastVal = val;
          capture.lastOutVal = val;
        };
      }

      const targetSlot = getSlot(op.target);
      if (op.expr.type === 'array' && varArrayMeta.has(op.target)) {
        const meta = varArrayMeta.get(op.target)!;
        const elemFns = op.expr.elements.map((e) => compileExpr(e));
        const base = meta.baseSlot;
        return (env) => {
          for (let k = 0; k < elemFns.length; k++) {
            env[base + k] = elemFns[k](env);
          }
          env[targetSlot] = elemFns.length > 0 ? env[base] : 0;
        };
      }
      if (op.expr.type === 'member' && op.expr.property.length >= 2 && SWIZZLE_RE.test(op.expr.property) && varVecMeta.has(op.target)) {
        const vMeta = varVecMeta.get(op.target)!;
        const prop = op.expr.property;
        const obj = op.expr.object;
        const fns = vMeta.slots.map((_, k) =>
          compileExpr({ type: 'member', object: obj, property: prop[k] ?? 'x', span: op.span })
        );
        const slots = vMeta.slots;
        return (env) => {
          for (let k = 0; k < slots.length; k++) env[slots[k]] = fns[k](env);
          env[targetSlot] = slots.length > 0 ? env[slots[0]] : 0;
        };
      }
      if (op.expr.type === 'call' && varVecMeta.has(op.target)) {
        const vMeta = varVecMeta.get(op.target)!;
        if (op.expr.name === 'spectrum') {
          const wlFn = op.expr.args[0] ? compileExpr(op.expr.args[0]) : () => 550;
          const [s0, s1, s2] = vMeta.slots;
          return (env) => {
            const rgb = spectrumRgb(wlFn(env));
            env[s0] = rgb[0]; env[s1] = rgb[1]; env[s2] = rgb[2];
            env[targetSlot] = rgb[0];
          };
        }
        if (op.expr.name === 'thin_film') {
          const dFn = op.expr.args[0] ? compileExpr(op.expr.args[0]) : () => 300;
          const cFn = op.expr.args[1] ? compileExpr(op.expr.args[1]) : () => 1;
          const iFn = op.expr.args[2] ? compileExpr(op.expr.args[2]) : () => 1.38;
          const [s0, s1, s2] = vMeta.slots;
          return (env) => {
            const rgb = thinFilmRgb(dFn(env), cFn(env), iFn(env));
            env[s0] = rgb[0]; env[s1] = rgb[1]; env[s2] = rgb[2];
            env[targetSlot] = rgb[0];
          };
        }
        if (op.expr.name === 'history' || op.expr.name === 'history_uv') {
          const kFn = op.expr.args[0] ? compileExpr(op.expr.args[0]) : () => 1;
          const isUv = op.expr.name === 'history_uv';
          const xFn = op.expr.args[1] ? compileExpr(op.expr.args[1]) : null;
          const yFn = op.expr.args[2] ? compileExpr(op.expr.args[2]) : null;
          const slots = vMeta.slots;
          return (env) => {
            const uVal = xFn ? (isUv ? xFn(env) : 0.5 + 0.5 * xFn(env)) : env[sU];
            const vVal = yFn ? (isUv ? yFn(env) : 0.5 - 0.5 * yFn(env)) : env[sV];
            const px = sampleHistRgba(kFn(env), uVal, vVal);
            for (let k = 0; k < slots.length; k++) env[slots[k]] = px[k] ?? 0;
            env[targetSlot] = slots.length > 0 ? env[slots[0]] : 0;
          };
        }
        if (op.expr.name === 'palette' || op.expr.name === 'gradient') {
          const palArg = op.expr.args[0];
          const tFn = op.expr.args[1] ? compileExpr(op.expr.args[1]) : () => 0;
          const stops = palArg?.type === 'ident' ? paletteMap.get(palArg.name) : undefined;
          const s0 = vMeta.slots[0];
          const s1 = vMeta.slots[1];
          const s2 = vMeta.slots[2];
          return (env) => {
            const rgb = stops ? samplePaletteStops(stops, tFn(env)) : ([0, 0, 0] as [number, number, number]);
            env[s0] = rgb[0];
            env[s1] = rgb[1];
            env[s2] = rgb[2];
            env[targetSlot] = rgb[0];
          };
        }
        if (
          op.expr.name === 'cmyk' ||
          op.expr.name === 'hex' ||
          op.expr.name === 'hsv' ||
          op.expr.name === 'hsl' ||
          op.expr.name === 'yuv'
        ) {
          const spec = registry.get(op.expr.name.toUpperCase());
          if (spec) {
            const argFns = op.expr.args.map((a) => compileExpr(a));
            const comps = new Array<number>(argFns.length);
            const slots = vMeta.slots;
            return (env) => {
              for (let k = 0; k < argFns.length; k++) comps[k] = argFns[k](env);
              const rgba = spec.toRgba(comps);
              for (let k = 0; k < slots.length; k++) env[slots[k]] = rgba[k] ?? 0;
              env[targetSlot] = slots.length > 0 ? env[slots[0]] : 0;
            };
          }
        }
        const argFns = vMeta.slots.map((_, k) => (op.expr.type === 'call' && op.expr.args[k] ? compileExpr(op.expr.args[k]) : () => 0));
        const slots = vMeta.slots;
        return (env) => {
          for (let k = 0; k < slots.length; k++) {
            env[slots[k]] = argFns[k](env);
          }
          env[targetSlot] = slots.length > 0 ? env[slots[0]] : 0;
        };
      }
      if (!trackLastVal) {
        if (op.expr.type === 'number') {
          const lit = op.expr.value;
          return (env) => { env[targetSlot] = lit; };
        }
        if (op.expr.type === 'ident' && !(op.expr.name in MATH_CONSTANTS)) {
          const srcSlot = getSlot(op.expr.name);
          return (env) => { env[targetSlot] = env[srcSlot]; };
        }
        const valFn = compileExpr(op.expr);
        return (env) => { env[targetSlot] = valFn(env); };
      }
      const valFn = compileExpr(op.expr);
      return (env, capture) => {
        const val = valFn(env);
        env[targetSlot] = val;
        capture.lastVal = val;
      };
    });

    if (runners.length === 0) return () => {};
    if (runners.length === 1) return runners[0];
    return (env, capture) => {
      for (let i = 0; i < runners.length; i++) {
        runners[i](env, capture);
        if (capture.loopControl !== 0) return;
      }
    };
  };

  const runStaticOps = compileOpList(staticOps);
  const runFrameUniformOps = compileOpList(frameUniformOps);
  const runHotOps = compileOpList(hotOps);
  const runAllOpsOrdered = compileOpList(allOps);

  const channelSlotIds = new Int32Array(channelSlots.length);
  for (let i = 0; i < channelSlots.length; i++) channelSlotIds[i] = channelSlots[i].slot;
  const channelScratch = new Array<number>(channelSlots.length);
  const isAvMode = program.render.mode === 'av';

  const slotCount = slotMap.size;
  const scratchCapture = makeCapture();
  const baseRegs = new Float64Array(slotCount);
  const workRegs = new Float64Array(slotCount);
  const tempRgba = new Float64Array(4);

  // Rasterize any init macro-glyphs into 5×7 procedural bitmaps
  for (const gl of rawProgram.init.glyphs ?? []) {
    const glRunner = compileOpList(gl.operations);
    const glEnv = new Float64Array(slotMap.size);
    const glCap = makeCapture();
    const rows: number[] = [];
    for (let gy = 0; gy < 7; gy++) {
      let rowMask = 0;
      for (let gx = 0; gx < 5; gx++) {
        glEnv.fill(0);
        const gu = (gx + 0.5) / 5;
        const gv = (gy + 0.5) / 7;
        glEnv[sU] = gu;
        glEnv[sV] = gv;
        glEnv[sX] = 2 * gu - 1;
        glEnv[sY] = 1 - 2 * gv;
        glEnv[sR] = Math.sqrt(glEnv[sX] * glEnv[sX] + glEnv[sY] * glEnv[sY]);
        glEnv[sTheta] = Math.atan2(glEnv[sY], glEnv[sX]);
        resetCapture(glCap);
        glRunner(glEnv, glCap);
        const val = glCap.lastOutVal !== null ? glCap.lastOutVal : glCap.hasVisualRgba ? glCap.visR : glCap.lastVal;
        if (val > 0.5) rowMask |= 1 << (4 - gx);
      }
      rows.push(rowMask);
    }
    registerMacroGlyph(gl.char, rows);
  }

  // Persistent simulation state storage + per-frame `next` transitions
  const stateValues: number[][] = [];
  const initStateValues = () => {
    const env = new Float64Array(slotCount);
    for (let i = 0; i < paramSlots.length; i++) env[paramSlots[i].slot] = paramSlots[i].defaultValue;
    for (let i = 0; i < initVarThunks.length; i++) env[initVarThunks[i].slot] = initVarThunks[i].thunk(env);
    stateValues.length = 0;
    for (const st of stateSlots) {
      if (st.dim >= 2 && st.initial.type === 'call') {
        const vals = st.vecSlots.map((_, k) =>
          st.initial.type === 'call' && st.initial.args[k] ? compileExpr(st.initial.args[k])(env) : 0
        );
        stateValues.push(vals);
        for (let k = 0; k < vals.length; k++) env[st.vecSlots[k]] = vals[k];
        env[st.baseSlot] = vals[0] ?? 0;
      } else {
        const v = compileExpr(st.initial)(env);
        stateValues.push([v]);
        env[st.baseSlot] = v;
      }
    }
  };
  initStateValues();

  const nextStepThunks = nextOps.map((op) => {
    const stIdx = stateSlots.findIndex((s) => s.name === op.target);
    if (stIdx < 0) return null;
    const st = stateSlots[stIdx];
    if (st.dim >= 2 && op.expr.type === 'call') {
      const fns = st.vecSlots.map((_, k) =>
        op.expr.type === 'call' && op.expr.args[k] ? compileExpr(op.expr.args[k]) : () => 0
      );
      return { stIdx, dim: st.dim, fns };
    }
    return { stIdx, dim: 1, fns: [compileExpr(op.expr)] };
  }).filter((x): x is { stIdx: number; dim: number; fns: ExprThunk[] } => x !== null);

  const stepPersistentState = (env: RegEnv) => {
    if (nextStepThunks.length === 0) return;
    const computed: Array<{ stIdx: number; vals: number[] }> = [];
    for (const step of nextStepThunks) {
      const vals = step.fns.map((f) => {
        const r = f(env);
        return Number.isFinite(r) ? r : 0;
      });
      computed.push({ stIdx: step.stIdx, vals });
    }
    for (const c of computed) {
      stateValues[c.stIdx] = c.vals;
    }
  };

  const resetState = () => {
    initStateValues();
    historyFrames.length = 0;
  };

  const verifierReport = analyzeDeterminismAndCost(rawProgram);

  const fillBaseRegs = (params: Record<string, number>, out: RegEnv): void => {
    out.fill(0);
    for (let i = 0; i < paramSlots.length; i++) {
      const ps = paramSlots[i];
      const pv = params[ps.name];
      out[ps.slot] = pv !== undefined ? pv : ps.defaultValue;
    }
    for (let i = 0; i < channelSlots.length; i++) {
      out[channelSlots[i].slot] = channelSlots[i].initValue;
    }
    for (let i = 0; i < initVarThunks.length; i++) {
      out[initVarThunks[i].slot] = initVarThunks[i].thunk(out);
    }
    for (let i = 0; i < stateSlots.length; i++) {
      const st = stateSlots[i];
      const vals = stateValues[i] ?? [0];
      out[st.baseSlot] = vals[0] ?? 0;
      for (let k = 0; k < st.vecSlots.length; k++) {
        out[st.vecSlots[k]] = vals[k] ?? 0;
      }
    }
    for (let i = 0; i < sampleSlots.length; i++) {
      out[sampleSlots[i]] = 0;
    }
    if (staticOps.length > 0) {
      resetCapture(scratchCapture);
      runStaticOps(out, scratchCapture);
    }
  };

  const evalVisualPoint = (
    x: number,
    y: number,
    u: number,
    v: number,
    effT: number,
    effFrame: number,
    workEnv: RegEnv,
    outRgba: Float64Array
  ) => {
    const effX = x + id.xOffset;
    const effY = y + id.yOffset;
    workEnv[sX] = effX;
    workEnv[sY] = effY;
    workEnv[sU] = u;
    workEnv[sV] = v;
    workEnv[sT] = effT;
    workEnv[sTime] = effT;
    workEnv[sFrame] = effFrame;
    if (usesR) workEnv[sR] = Math.sqrt(effX * effX + effY * effY);
    if (usesTheta) workEnv[sTheta] = Math.atan2(effY, effX);

    resetCapture(scratchCapture);
    runHotOps(workEnv, scratchCapture);

    if (scratchCapture.hasVisualRgba) {
      outRgba[0] = scratchCapture.visR;
      outRgba[1] = scratchCapture.visG;
      outRgba[2] = scratchCapture.visB;
      outRgba[3] = scratchCapture.visA;
      return;
    }

    for (let i = 0; i < channelSlotIds.length; i++) {
      channelScratch[i] = workEnv[channelSlotIds[i]];
    }
    const rgba = csSpec.toRgba(channelScratch);
    outRgba[0] = applyRenderTone(rgba[0]);
    outRgba[1] = applyRenderTone(rgba[1]);
    outRgba[2] = applyRenderTone(rgba[2]);
    outRgba[3] = rgba[3];
  };

  const hasScalarOutputOp = (list: FbmslOperation[]): boolean => {
    for (const op of list) {
      if (op.kind === 'output') {
        if (
          !(
            op.expr.type === 'call' &&
            (COLOR_OUT_NAMES.has(op.expr.name) ||
              CURVE_OUT_NAMES.has(op.expr.name) ||
              op.expr.name === 'palette' ||
              op.expr.name === 'gradient')
          )
        ) {
          return true;
        }
      } else if (op.kind === 'if') {
        if (op.branches?.some((b) => hasScalarOutputOp(b.body))) return true;
        if (op.elseBody && hasScalarOutputOp(op.elseBody)) return true;
      } else if (op.kind === 'for' && op.body && hasScalarOutputOp(op.body)) {
        return true;
      }
    }
    return false;
  };
  const isCurveAudioMode = program.render.mode === 'curve' && hasScalarOutputOp(allOps);

  const hasStereoOutputOp = (list: FbmslOperation[]): boolean => {
    for (const op of list) {
      if (op.kind === 'output' && op.expr.type === 'call') {
        if (op.expr.name === 'stereo' || op.expr.name === 'pan') return true;
        if (program.render.mode === 'audio' && op.expr.name === 'vec2') return true;
      } else if (op.kind === 'if') {
        if (op.branches?.some((b) => hasStereoOutputOp(b.body))) return true;
        if (op.elseBody && hasStereoOutputOp(op.elseBody)) return true;
      } else if (op.kind === 'for' && op.body && hasStereoOutputOp(op.body)) {
        return true;
      }
    }
    return false;
  };
  const usesStereo = hasStereoOutputOp(allOps) || programUsesStereoPost(rawProgram);

  const jitCtx = {
    program,
    hotOps,
    frameUniformOps,
    slotMap,
    channelSlotIds: Array.from(channelSlotIds),
    colorSpace: id.colorSpace,
    xOffset: id.xOffset,
    yOffset: id.yOffset,
    exposure: renderExposure,
    gamma: renderGamma,
    clampOutput: renderClamp,
    paletteMap,
    processMaskDecls,
    usesR,
    usesTheta,
    usesHistory,
    isAvMode,
    hasAudioReactive: false,
    hasSampleImg: false,
    hasSampleBuf: Boolean(program.process.buffers && program.process.buffers.length > 0),
    hasAudioScope: false,
    hasPersistentState: false,
    hasProcessVarsWithArrayOrVec: false,
  };
  let jitFieldCompiled = false;
  let jitField: ReturnType<typeof compileJitFieldRenderer> = null;
  let jitAudioCompiled = false;
  let jitAudio: ReturnType<typeof compileJitAudioRenderer> = null;
  const getJitField = () => {
    if (!jitFieldCompiled) {
      jitFieldCompiled = true;
      jitField = compileJitFieldRenderer(jitCtx);
    }
    return jitField;
  };
  const getJitAudio = () => {
    if (!jitAudioCompiled) {
      jitAudioCompiled = true;
      jitAudio = !usesStereo ? compileJitAudioRenderer(jitCtx) : null;
    }
    return jitAudio;
  };

  const evalAudioSample = (
    effT: number,
    effFrame: number,
    sampleIdx: number,
    sr: number,
    dur: number,
    workEnv: RegEnv
  ): number => {
    workEnv[sT] = effT;
    workEnv[sTime] = effT;
    workEnv[sI] = sampleIdx;
    workEnv[sSr] = sr;
    workEnv[sDur] = dur;
    workEnv[sFrame] = effFrame;

    resetCapture(scratchCapture);
    if (frameUniformOps.length > 0) runFrameUniformOps(workEnv, scratchCapture);
    runHotOps(workEnv, scratchCapture);

    const finalVal =
      isAvMode || isCurveAudioMode
        ? scratchCapture.lastOutVal !== null
          ? scratchCapture.lastOutVal
          : workEnv[sAudio] || workEnv[sSound] || 0
        : scratchCapture.lastVal;
    if (renderClamp) {
      return Number.isFinite(finalVal) ? fastClamp(finalVal, -1, 1) : 0;
    }
    return Number.isFinite(finalVal) ? finalVal : 0;
  };

  const evalAudioStereoSample = (
    effT: number,
    effFrame: number,
    sampleIdx: number,
    sr: number,
    dur: number,
    workEnv: RegEnv,
    outLR: Float64Array
  ): void => {
    workEnv[sT] = effT;
    workEnv[sTime] = effT;
    workEnv[sI] = sampleIdx;
    workEnv[sSr] = sr;
    workEnv[sDur] = dur;
    workEnv[sFrame] = effFrame;

    resetCapture(scratchCapture);
    if (frameUniformOps.length > 0) runFrameUniformOps(workEnv, scratchCapture);
    runHotOps(workEnv, scratchCapture);

    let l: number;
    let r: number;
    if (scratchCapture.hasStereo) {
      l = scratchCapture.outL;
      r = scratchCapture.outR;
    } else {
      const m =
        isAvMode || isCurveAudioMode
          ? scratchCapture.lastOutVal !== null
            ? scratchCapture.lastOutVal
            : workEnv[sAudio] || workEnv[sSound] || 0
          : scratchCapture.lastVal;
      l = m;
      r = m;
    }
    if (renderClamp) {
      outLR[0] = Number.isFinite(l) ? fastClamp(l, -1, 1) : 0;
      outLR[1] = Number.isFinite(r) ? fastClamp(r, -1, 1) : 0;
    } else {
      outLR[0] = Number.isFinite(l) ? l : 0;
      outLR[1] = Number.isFinite(r) ? r : 0;
    }
  };

  const evalCurvePoint = (
    u: number,
    s: number,
    effT: number,
    effFrame: number,
    workEnv: RegEnv,
    outXY: Float64Array
  ) => {
    workEnv[sU] = u;
    workEnv[sS] = s;
    workEnv[sT] = effT;
    workEnv[sTime] = effT;
    workEnv[sFrame] = effFrame;

    resetCapture(scratchCapture);
    runHotOps(workEnv, scratchCapture);

    if (scratchCapture.hasCurveXY) {
      outXY[0] = scratchCapture.curX;
      outXY[1] = scratchCapture.curY;
      return;
    }

    outXY[0] = workEnv[channelSlotIds[0]] + id.xOffset;
    outXY[1] = (channelSlotIds.length > 1 ? workEnv[channelSlotIds[1]] : 0) + id.yOffset;
  };

  const compatProgram = {
    type: 'program' as const,
    name: program.name,
    domain:
      program.render.mode === 'av'
        ? ('av' as const)
        : program.render.mode === 'audio'
        ? ('audio' as const)
        : program.render.mode === 'curve'
        ? ('curve' as const)
        : ('field' as const),
    title: program.title,
    duration: id.duration,
    params: program.init.params.map((p) => ({ type: 'param' as const, ...p })),
    bindings: [],
    output: { type: 'number' as const, value: 0, span: { line: 1, column: 1, offset: 0, length: 0 } },
    sourceDialect: program.variant,
  };

  const hasColoredStrokes = (() => {
    const checkOps = (ops: FbmslOperation[]): boolean => {
      for (const op of ops) {
        if (op.kind === 'output' && op.expr.type === 'call') {
          if (op.expr.name === 'stroke' || COLOR_OUT_NAMES.has(op.expr.name)) return true;
        }
        if (op.kind === 'channel') return true;
        if (op.kind === 'if') {
          if (op.branches?.some((br) => checkOps(br.body))) return true;
          if (op.elseBody && checkOps(op.elseBody)) return true;
        }
        if (op.kind === 'for' && op.body && checkOps(op.body)) return true;
      }
      return false;
    };
    return program.render.mode === 'curve' && checkOps(allOps);
  })();

  return {
    optimization: optResult?.stats,
    verifier: verifierReport,
    hasState: stateSlots.length > 0,
    usesHistory,
    resetState,
    getStateValues() {
      const out: Record<string, [number, number, number, number]> = {};
      for (let i = 0; i < stateSlots.length; i++) {
        const vals = stateValues[i] ?? [0];
        out[stateSlots[i].name] = [vals[0] ?? 0, vals[1] ?? 0, vals[2] ?? 0, vals[3] ?? 0];
      }
      return out;
    },
    stepState(t, params, frameIdx) {
      if (stateSlots.length === 0) return {};
      fillBaseRegs(params, workRegs);
      const effT = t + id.timeOffset;
      workRegs[sT] = effT;
      if (sTime !== undefined) workRegs[sTime] = effT;
      if (sFrame !== undefined) {
        workRegs[sFrame] = (frameIdx ?? Math.floor(effT * id.fps)) + id.frameOffset;
      }
      if (nextStepThunks.length > 0) {
        stepPersistentState(workRegs);
      }
      const out: Record<string, [number, number, number, number]> = {};
      for (let i = 0; i < stateSlots.length; i++) {
        const vals = stateValues[i] ?? [0];
        out[stateSlots[i].name] = [vals[0] ?? 0, vals[1] ?? 0, vals[2] ?? 0, vals[3] ?? 0];
      }
      return out;
    },
    hasAudio: program.render.mode === 'audio' || isAvMode || isCurveAudioMode,
    hasStereo: usesStereo,
    hasPost: postInfo.hasPost,
    hasVisualPost: postInfo.hasVisualPost,
    hasAudioPost: postInfo.hasAudioPost,
    hasColoredStrokes,
    setUserAudioSample(samples, sr = 44100) {
      userAudioSample = samples && samples.length > 0 ? { data: samples, sampleRate: sr > 0 ? sr : 44100 } : null;
    },
    program: compatProgram,
    prepareParams: () => {},
    evaluateField(x, y, u, v, t, params, outRgb) {
      fillBaseRegs(params, workRegs);
      const effT = t + id.timeOffset;
      const effFrame = Math.floor(effT * id.fps) + id.frameOffset;
      const effX = x + id.xOffset;
      const effY = y + id.yOffset;
      workRegs[sX] = effX;
      workRegs[sY] = effY;
      workRegs[sU] = u;
      workRegs[sV] = v;
      workRegs[sT] = effT;
      workRegs[sTime] = effT;
      workRegs[sFrame] = effFrame;
      workRegs[sR] = Math.hypot(effX, effY);
      workRegs[sTheta] = Math.atan2(effY, effX);
      resetCapture(scratchCapture);
      if (frameUniformOps.length > 0) runFrameUniformOps(workRegs, scratchCapture);
      resetCapture(scratchCapture);
      runHotOps(workRegs, scratchCapture);
      if (scratchCapture.hasVisualRgba) {
        outRgb[0] = scratchCapture.visR;
        outRgb[1] = scratchCapture.visG;
        outRgb[2] = scratchCapture.visB;
        return;
      }
      for (let i = 0; i < channelSlotIds.length; i++) {
        channelScratch[i] = workRegs[channelSlotIds[i]];
      }
      const rgba = csSpec.toRgba(channelScratch);
      outRgb[0] = applyRenderTone(rgba[0]);
      outRgb[1] = applyRenderTone(rgba[1]);
      outRgb[2] = applyRenderTone(rgba[2]);
    },
    evaluateAudio(t, i, sr, dur, params) {
      fillBaseRegs(params, workRegs);
      const effT = t + id.timeOffset;
      const effFrame = Math.floor(effT * id.fps) + id.frameOffset;
      return evalAudioSample(effT, effFrame, i, sr, dur, workRegs);
    },
    evaluateCurve(u, s, t, params, outXY) {
      fillBaseRegs(params, workRegs);
      const effT = t + id.timeOffset;
      const effFrame = Math.floor(effT * id.fps) + id.frameOffset;
      workRegs[sT] = effT;
      workRegs[sTime] = effT;
      workRegs[sFrame] = effFrame;
      if (frameUniformOps.length > 0) {
        resetCapture(scratchCapture);
        runFrameUniformOps(workRegs, scratchCapture);
      }
      evalCurvePoint(u, s, effT, effFrame, workRegs, outXY);
    },
    renderFieldBuffer(width, height, t, params, pixels, renderOpts) {
      fillBaseRegs(params, baseRegs);
      const effT = t + id.timeOffset;
      const effFrame = Math.floor(effT * id.fps) + id.frameOffset;
      baseRegs[sT] = effT;
      baseRegs[sTime] = effT;
      baseRegs[sFrame] = effFrame;
      // Run frame-uniform ops ONCE per frame instead of once per pixel!
      if (frameUniformOps.length > 0) {
        resetCapture(scratchCapture);
        runFrameUniformOps(baseRegs, scratchCapture);
      }
      const invW = width > 1 ? 1 / (width - 1) : 1;
      const invH = height > 1 ? 1 / (height - 1) : 1;
      const scaleX = width >= height ? width / Math.max(1, height) : 1;
      const scaleY = height > width ? height / Math.max(1, width) : 1;
      const shouldRunPost = postInfo.hasVisualPost && !renderOpts?.skipPost;
      if (!shouldRunPost) {
        const jf = getJitField();
        if (jf) {
          jf(width, height, effT, effFrame, baseRegs, pixels);
        } else {
          let offset = 0;
          for (let py = 0; py < height; py++) {
            const v = py * invH;
            const y = (1 - 2 * v) * scaleY;
            for (let px = 0; px < width; px++) {
              const u = px * invW;
              const x = (2 * u - 1) * scaleX;
              workRegs.set(baseRegs);
              evalVisualPoint(x, y, u, v, effT, effFrame, workRegs, tempRgba);
              pixels[offset++] = (clamp01(tempRgba[0]) * 255) | 0;
              pixels[offset++] = (clamp01(tempRgba[1]) * 255) | 0;
              pixels[offset++] = (clamp01(tempRgba[2]) * 255) | 0;
              pixels[offset++] = (clamp01(tempRgba[3]) * 255) | 0;
            }
          }
        }
        if (nextStepThunks.length > 0) stepPersistentState(baseRegs);
        if (usesHistory || isAvMode) {
          const snapLen = width * height * 4;
          const snapData =
            !usesHistory &&
            lastFrameSnap &&
            lastFrameSnap.width === width &&
            lastFrameSnap.height === height &&
            lastFrameSnap.data.length === snapLen
              ? lastFrameSnap.data
              : new Float32Array(snapLen);
          const inv255 = 1 / 255;
          for (let i = 0; i < snapLen; i++) snapData[i] = pixels[i] * inv255;
          lastFrameSnap = { width, height, data: snapData };
          if (usesHistory) {
            historyFrames.push(lastFrameSnap);
            if (historyFrames.length > MAX_HISTORY_FRAMES) historyFrames.shift();
          }
        }
        return;
      }

      const processRgba = new Float32Array(width * height * 4);
      const maskSlots = processMaskDecls.map((m) => ({
        name: m.name,
        slot: slotMap.get(m.name),
        plane: new Float32Array(width * height),
      }));
      const rawCell = renderOpts?.asciiCellSize;
      const useCellRate =
        typeof rawCell === 'number' && Number.isFinite(rawCell) && rawCell > 0;
      if (useCellRate) {
        const cellPx = Math.max(
          2,
          Math.min(256, rawCell < 1 ? rawCell * Math.min(width, height) : rawCell)
        );
        const cols = Math.max(1, Math.ceil(width / cellPx));
        const rows = Math.max(1, Math.ceil(height / cellPx));
        for (let cy = 0; cy < rows; cy++) {
          const y0 = Math.floor(cy * cellPx);
          const y1 = Math.min(height, Math.floor((cy + 1) * cellPx));
          if (y1 <= y0) continue;
          const sy = Math.min(height - 1, Math.floor((y0 + y1 - 1) * 0.5));
          const v = sy * invH;
          const y = (1 - 2 * v) * scaleY;
          for (let cx = 0; cx < cols; cx++) {
            const x0 = Math.floor(cx * cellPx);
            const x1 = Math.min(width, Math.floor((cx + 1) * cellPx));
            if (x1 <= x0) continue;
            const sx = Math.min(width - 1, Math.floor((x0 + x1 - 1) * 0.5));
            const u = sx * invW;
            const x = (2 * u - 1) * scaleX;
            workRegs.set(baseRegs);
            evalVisualPoint(x, y, u, v, effT, effFrame, workRegs, tempRgba);
            const r0 = tempRgba[0];
            const g0 = tempRgba[1];
            const b0 = tempRgba[2];
            const a0 = tempRgba[3];
            for (let py = y0; py < y1; py++) {
              const rowOff = py * width;
              for (let px = x0; px < x1; px++) {
                const pIdx = rowOff + px;
                const off = pIdx * 4;
                processRgba[off] = r0;
                processRgba[off + 1] = g0;
                processRgba[off + 2] = b0;
                processRgba[off + 3] = a0;
                for (let mi = 0; mi < maskSlots.length; mi++) {
                  const sl = maskSlots[mi].slot;
                  maskSlots[mi].plane[pIdx] = sl !== undefined ? clamp01(workRegs[sl]) : 0;
                }
              }
            }
          }
        }
      } else {
        let pOff = 0;
        let pIdx = 0;
        for (let py = 0; py < height; py++) {
          const v = py * invH;
          const y = (1 - 2 * v) * scaleY;
          for (let px = 0; px < width; px++) {
            const u = px * invW;
            const x = (2 * u - 1) * scaleX;
            workRegs.set(baseRegs);
            evalVisualPoint(x, y, u, v, effT, effFrame, workRegs, tempRgba);
            processRgba[pOff++] = tempRgba[0];
            processRgba[pOff++] = tempRgba[1];
            processRgba[pOff++] = tempRgba[2];
            processRgba[pOff++] = tempRgba[3];
            for (let mi = 0; mi < maskSlots.length; mi++) {
              const sl = maskSlots[mi].slot;
              maskSlots[mi].plane[pIdx] = sl !== undefined ? clamp01(workRegs[sl]) : 0;
            }
            pIdx++;
          }
        }
      }
      const processMasks = new Map<string, Float32Array>();
      for (const ms of maskSlots) processMasks.set(ms.name, ms.plane);

      const postRgba = runVisualPostPipeline({
        program: rawProgram,
        width,
        height,
        t: effT,
        frame: effFrame,
        params,
        processRgba,
        processMasks,
        registry,
      });
      for (let i = 0; i < width * height * 4; i++) {
        pixels[i] = (clamp01(postRgba[i]) * 255) | 0;
      }
      if (nextStepThunks.length > 0) stepPersistentState(baseRegs);
      if (usesHistory || isAvMode) {
        lastFrameSnap = { width, height, data: postRgba };
        if (usesHistory) {
          historyFrames.push(lastFrameSnap);
          if (historyFrames.length > MAX_HISTORY_FRAMES) historyFrames.shift();
        }
      }
    },
    renderAudioBuffer(sampleCount, sampleRate, params, renderOpts) {
      fillBaseRegs(params, baseRegs);
      const buf = new Float32Array(sampleCount);
      const dur = id.duration || sampleCount / sampleRate;
      const invSr = 1 / sampleRate;
      baseRegs[sSr] = sampleRate;
      baseRegs[sDur] = dur;
      const ja = getJitAudio();
      if (ja) {
        ja(sampleCount, sampleRate, dur, id.timeOffset, id.fps, id.frameOffset, baseRegs, buf);
      } else {
        for (let i = 0; i < sampleCount; i++) {
          const effT = i * invSr + id.timeOffset;
          const effFrame = Math.floor(effT * id.fps) + id.frameOffset;
          workRegs.set(baseRegs);
          buf[i] = evalAudioSample(effT, effFrame, i, sampleRate, dur, workRegs);
        }
      }
      if (postInfo.hasAudioPost && !renderOpts?.skipPost) {
        return runAudioPostPipeline({
          program: rawProgram,
          samples: buf,
          sampleRate,
          params,
        });
      }
      return buf;
    },
    renderAudioChunk(offset, count, totalSamples, sampleRate, params, out) {
      const start = Math.max(0, offset | 0);
      const end = Math.min(out.length, start + Math.max(0, count | 0));
      if (end <= start) return;
      fillBaseRegs(params, baseRegs);
      const dur = id.duration || totalSamples / sampleRate;
      const invSr = 1 / sampleRate;
      baseRegs[sSr] = sampleRate;
      baseRegs[sDur] = dur;
      for (let i = start; i < end; i++) {
        const effT = i * invSr + id.timeOffset;
        const effFrame = Math.floor(effT * id.fps) + id.frameOffset;
        workRegs.set(baseRegs);
        out[i] = evalAudioSample(effT, effFrame, i, sampleRate, dur, workRegs);
      }
    },
    applyAudioPost(drySamples, sampleRate, params) {
      if (!postInfo.hasAudioPost) return drySamples;
      return runAudioPostPipeline({
        program: rawProgram,
        samples: drySamples.slice(),
        sampleRate,
        params,
      });
    },
    renderAudioStereoBuffer(sampleCount, sampleRate, params, renderOpts) {
      fillBaseRegs(params, baseRegs);
      const left = new Float32Array(sampleCount);
      const right = new Float32Array(sampleCount);
      const dur = id.duration || sampleCount / sampleRate;
      const invSr = 1 / sampleRate;
      const outLR = new Float64Array(2);
      baseRegs[sSr] = sampleRate;
      baseRegs[sDur] = dur;
      for (let i = 0; i < sampleCount; i++) {
        const effT = i * invSr + id.timeOffset;
        const effFrame = Math.floor(effT * id.fps) + id.frameOffset;
        workRegs.set(baseRegs);
        evalAudioStereoSample(effT, effFrame, i, sampleRate, dur, workRegs, outLR);
        left[i] = outLR[0];
        right[i] = outLR[1];
      }
      if (postInfo.hasAudioPost && !renderOpts?.skipPost) {
        return runAudioPostStereoPipeline({
          program: rawProgram,
          left,
          right,
          sampleRate,
          params,
        });
      }
      return { left, right };
    },
    renderAudioStereoChunk(offset, count, totalSamples, sampleRate, params, outLeft, outRight) {
      const start = Math.max(0, offset | 0);
      const end = Math.min(outLeft.length, outRight.length, start + Math.max(0, count | 0));
      if (end <= start) return;
      fillBaseRegs(params, baseRegs);
      const dur = id.duration || totalSamples / sampleRate;
      const invSr = 1 / sampleRate;
      const outLR = new Float64Array(2);
      baseRegs[sSr] = sampleRate;
      baseRegs[sDur] = dur;
      for (let i = start; i < end; i++) {
        const effT = i * invSr + id.timeOffset;
        const effFrame = Math.floor(effT * id.fps) + id.frameOffset;
        workRegs.set(baseRegs);
        evalAudioStereoSample(effT, effFrame, i, sampleRate, dur, workRegs, outLR);
        outLeft[i] = outLR[0];
        outRight[i] = outLR[1];
      }
    },
    applyAudioPostStereo(left, right, sampleRate, params) {
      if (!postInfo.hasAudioPost) return { left, right };
      return runAudioPostStereoPipeline({
        program: rawProgram,
        left,
        right,
        sampleRate,
        params,
      });
    },
    renderCurvePoints(sampleCount, t, params) {
      fillBaseRegs(params, baseRegs);
      const effT = t + id.timeOffset;
      const effFrame = Math.floor(effT * id.fps) + id.frameOffset;
      baseRegs[sT] = effT;
      baseRegs[sTime] = effT;
      baseRegs[sFrame] = effFrame;
      if (frameUniformOps.length > 0) {
        resetCapture(scratchCapture);
        runFrameUniformOps(baseRegs, scratchCapture);
      }
      const points = new Float32Array(sampleCount * 2);
      const denom = Math.max(1, sampleCount - 1);
      const outXY = new Float64Array(2);
      for (let i = 0; i < sampleCount; i++) {
        const u = i / denom;
        workRegs.set(baseRegs);
        evalCurvePoint(u, u * Math.PI * 2, effT, effFrame, workRegs, outXY);
        points[i * 2] = outXY[0];
        points[i * 2 + 1] = outXY[1];
      }
      return points;
    },
    renderCurveStrokes(sampleCount, t, params) {
      fillBaseRegs(params, baseRegs);
      const effT = t + id.timeOffset;
      const effFrame = Math.floor(effT * id.fps) + id.frameOffset;
      baseRegs[sT] = effT;
      baseRegs[sTime] = effT;
      baseRegs[sFrame] = effFrame;
      if (frameUniformOps.length > 0) {
        resetCapture(scratchCapture);
        runFrameUniformOps(baseRegs, scratchCapture);
      }
      const denom = Math.max(1, sampleCount - 1);
      const outXY = new Float64Array(2);
      const strokeMap = new Map<number, { coords: number[]; colors: number[]; width: number; hasColor: boolean; varying: boolean; baseR: number; baseG: number; baseB: number }>();
      let anyExplicitColor = false;
      const order: number[] = [];

      for (let i = 0; i < sampleCount; i++) {
        const u = i / denom;
        workRegs.set(baseRegs);
        evalCurvePoint(u, u * Math.PI * 2, effT, effFrame, workRegs, outXY);
        const sid = scratchCapture.strokeId || 0;
        let bucket = strokeMap.get(sid);
        if (!bucket) {
          bucket = { coords: [], colors: [], width: 0, hasColor: false, varying: false, baseR: 0, baseG: 0, baseB: 0 };
          strokeMap.set(sid, bucket);
          order.push(sid);
        }
        bucket.coords.push(outXY[0], outXY[1]);
        let r = 0;
        let g = 0;
        let b = 0;
        let sampleHasCol = false;
        if (scratchCapture.hasStrokeColor) {
          r = scratchCapture.strokeR;
          g = scratchCapture.strokeG;
          b = scratchCapture.strokeB;
          sampleHasCol = true;
        } else if (scratchCapture.hasVisualRgba) {
          r = clamp01(scratchCapture.visR);
          g = clamp01(scratchCapture.visG);
          b = clamp01(scratchCapture.visB);
          sampleHasCol = true;
        } else if (channelSlotIds.length >= 3) {
          const c0 = workRegs[channelSlotIds[0]];
          const c1 = workRegs[channelSlotIds[1]];
          const c2 = workRegs[channelSlotIds[2]];
          if (Math.abs(c0) > 1e-6 || Math.abs(c1) > 1e-6 || Math.abs(c2) > 1e-6) {
            const rgba = csSpec.toRgba([c0, c1, c2, 1]);
            r = clamp01(rgba[0]);
            g = clamp01(rgba[1]);
            b = clamp01(rgba[2]);
            sampleHasCol = true;
          }
        }
        if (sampleHasCol) {
          anyExplicitColor = true;
          if (!bucket.hasColor) {
            bucket.hasColor = true;
            bucket.baseR = r;
            bucket.baseG = g;
            bucket.baseB = b;
          } else if (
            Math.abs(r - bucket.baseR) > 0.01 ||
            Math.abs(g - bucket.baseG) > 0.01 ||
            Math.abs(b - bucket.baseB) > 0.01
          ) {
            bucket.varying = true;
          }
        }
        bucket.colors.push(r, g, b);
        if (scratchCapture.strokeWidth > 0 && bucket.width === 0) {
          bucket.width = scratchCapture.strokeWidth;
        }
      }

      const result: CurveStroke[] = [];
      for (const sid of order) {
        const bucket = strokeMap.get(sid)!;
        const pts = new Float32Array(bucket.coords);
        const color: [number, number, number] = bucket.hasColor
          ? [bucket.baseR, bucket.baseG, bucket.baseB]
          : anyExplicitColor
          ? [0.29, 0.57, 0.98]
          : [0.29, 0.57, 0.98];
        result.push({
          id: sid,
          points: pts,
          color,
          width: bucket.width > 0 ? bucket.width : undefined,
          pointColors: bucket.varying ? new Float32Array(bucket.colors) : undefined,
        });
      }
      return result;
    },
  };

  // Preserve reference check for TS strict unused check
  void runAllOpsOrdered;
}
