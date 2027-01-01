import { MATH_CONSTANTS } from './stdlib';
import { FbmslExpr, FbmslFunctionDecl, FbmslLoopSpec, FbmslOperation, FbmslProgram } from './types';

export interface RangeInfo {
  min: number;
  max: number;
  isInt: boolean;
  isBool: boolean;
  nonZero: boolean;
}

const UNKNOWN_RANGE: RangeInfo = {
  min: -Infinity,
  max: Infinity,
  isInt: false,
  isBool: false,
  nonZero: false,
};

export function makeRange(min: number, max: number, isInt = false, isBool = false, nonZero?: boolean): RangeInfo {
  const nz = nonZero ?? (min > 0 || max < 0);
  return { min, max, isInt, isBool, nonZero: nz };
}

export function countExprNodes(expr: FbmslExpr | undefined): number {
  if (!expr) return 0;
  switch (expr.type) {
    case 'number':
    case 'string':
    case 'ident':
      return 1;
    case 'unary':
      return 1 + countExprNodes(expr.operand);
    case 'binary':
      return 1 + countExprNodes(expr.left) + countExprNodes(expr.right);
    case 'ternary':
      return 1 + countExprNodes(expr.condition) + countExprNodes(expr.consequent) + countExprNodes(expr.alternate);
    case 'array':
      return 1 + expr.elements.reduce((acc, el) => acc + countExprNodes(el), 0);
    case 'index':
      return 1 + countExprNodes(expr.target) + countExprNodes(expr.index);
    case 'member':
      return 1 + countExprNodes(expr.object);
    case 'compose':
      return 1 + expr.steps.reduce((acc, st) => acc + countExprNodes(st.expr), 0);
    case 'call':
      return 1 + expr.args.reduce((acc, a) => acc + countExprNodes(a), 0);
  }
}

export function getConstNumber(expr: FbmslExpr | undefined): number | null {
  if (!expr) return null;
  if (expr.type === 'number' && Number.isFinite(expr.value)) return expr.value;
  if (expr.type === 'unary' && expr.op === '-') {
    const inner = getConstNumber(expr.operand);
    return inner !== null ? -inner : null;
  }
  return null;
}

export function getConstInt(expr: FbmslExpr | undefined): number | null {
  const n = getConstNumber(expr);
  if (n !== null && Number.isInteger(n)) return n;
  return null;
}

export interface ConstLoopBounds {
  start: number;
  end: number;
  step: number;
  isCountLoop: boolean;
  iterations: number;
}

/**
 * Returns exact integer loop bounds when start, end, and step are compile-time
 * integer constants within the GLSL loop safety cap (256 iterations).
 */
export function getConstLoopBounds(loop: FbmslLoopSpec): ConstLoopBounds | null {
  const start = getConstInt(loop.start);
  const end = getConstInt(loop.end);
  const step = loop.step ? getConstInt(loop.step) : 1;
  if (start === null || end === null || step === null || step === 0) return null;
  let iterations = 0;
  if (loop.isCountLoop) {
    if (step < 0) return null;
    if (start >= end) return { start, end, step, isCountLoop: true, iterations: 0 };
    iterations = Math.ceil((end - start) / step);
  } else {
    if (step > 0) {
      if (start > end) return { start, end, step, isCountLoop: false, iterations: 0 };
      iterations = Math.floor((end - start) / step) + 1;
    } else {
      if (start < end) return { start, end, step, isCountLoop: false, iterations: 0 };
      iterations = Math.floor((start - end) / (-step)) + 1;
    }
  }
  if (!Number.isFinite(iterations) || iterations < 0 || iterations > 256) return null;
  return { start, end, step, isCountLoop: Boolean(loop.isCountLoop), iterations };
}

/**
 * Conservative interval & type analyzer for FBMSL scalar expressions.
 * Used to prove safety (non-negative sqrt/pow, positive log, non-zero divisors)
 * and identify native boolean/integer expressions without changing language semantics.
 */
export function inferExprRange(
  expr: FbmslExpr | undefined,
  env?: ReadonlyMap<string, RangeInfo>
): RangeInfo {
  if (!expr) return UNKNOWN_RANGE;
  switch (expr.type) {
    case 'number':
      return makeRange(expr.value, expr.value, Number.isInteger(expr.value), false, expr.value !== 0);
    case 'string':
      return makeRange(0, 0, true, false, false);
    case 'ident': {
      if (expr.name in MATH_CONSTANTS) {
        const v = MATH_CONSTANTS[expr.name];
        return makeRange(v, v, false, false, v !== 0);
      }
      if (expr.name === 'u' || expr.name === 'v') return makeRange(0, 1);
      if (expr.name === 'r') return makeRange(0, Infinity);
      if (expr.name === 'theta') return makeRange(-Math.PI, Math.PI);
      if (expr.name === 'i') return makeRange(0, Infinity, true);
      if (expr.name === 'sr' || expr.name === 'dur') return makeRange(1e-3, Infinity, false, false, true);
      return env?.get(expr.name) ?? UNKNOWN_RANGE;
    }
    case 'unary': {
      const inner = inferExprRange(expr.operand, env);
      if (expr.op === '-') {
        return makeRange(-inner.max, -inner.min, inner.isInt, false, inner.nonZero);
      }
      return makeRange(0, 1, true, true, false);
    }
    case 'binary': {
      const l = inferExprRange(expr.left, env);
      const r = inferExprRange(expr.right, env);
      if (expr.op === '<' || expr.op === '<=' || expr.op === '>' || expr.op === '>=' ||
          expr.op === '==' || expr.op === '!=' || expr.op === '&&' || expr.op === '||') {
        return makeRange(0, 1, true, true, false);
      }
      if (expr.op === '+') {
        const min = l.min + r.min;
        const max = l.max + r.max;
        return makeRange(min, max, l.isInt && r.isInt, false, min > 0 || max < 0);
      }
      if (expr.op === '-') {
        const min = l.min - r.max;
        const max = l.max - r.min;
        return makeRange(min, max, l.isInt && r.isInt, false, min > 0 || max < 0);
      }
      if (expr.op === '*') {
        // Exact x * x is always non-negative
        if (expr.left.type === 'ident' && expr.right.type === 'ident' && expr.left.name === expr.right.name) {
          const maxSq = Math.max(l.min * l.min, l.max * l.max);
          return makeRange(l.nonZero ? Math.min(l.min * l.min, l.max * l.max) : 0, maxSq, l.isInt, false, l.nonZero);
        }
        if (Number.isFinite(l.min) && Number.isFinite(l.max) && Number.isFinite(r.min) && Number.isFinite(r.max)) {
          const c = [l.min * r.min, l.min * r.max, l.max * r.min, l.max * r.max];
          const min = Math.min(...c);
          const max = Math.max(...c);
          return makeRange(min, max, l.isInt && r.isInt, false, l.nonZero && r.nonZero);
        }
        const nz = l.nonZero && r.nonZero;
        if (l.min >= 0 && r.min >= 0) return makeRange(0, Infinity, l.isInt && r.isInt, false, nz);
        if (l.max <= 0 && r.max <= 0) return makeRange(0, Infinity, l.isInt && r.isInt, false, nz);
        return makeRange(-Infinity, Infinity, l.isInt && r.isInt, false, nz);
      }
      if (expr.op === '/') {
        if (r.nonZero) {
          if (l.min >= 0 && r.min > 0) return makeRange(0, Infinity, false, false, l.min > 0);
          if (l.max <= 0 && r.max < 0) return makeRange(0, Infinity, false, false, l.max < 0);
        }
        return UNKNOWN_RANGE;
      }
      if (expr.op === '^') {
        const expConst = getConstNumber(expr.right);
        if (expConst === 2 || expConst === 4 || (expConst !== null && Number.isInteger(expConst) && expConst > 0 && expConst % 2 === 0)) {
          return makeRange(0, Infinity, l.isInt, false, l.nonZero);
        }
        if (l.min >= 0 && expConst !== null && expConst > 0) {
          return makeRange(0, Infinity, false, false, l.min > 0);
        }
        return UNKNOWN_RANGE;
      }
      if (expr.op === '%') {
        if (r.min > 0 && Number.isFinite(r.max)) return makeRange(0, r.max, l.isInt && r.isInt, false, false);
        return makeRange(0, Infinity);
      }
      return UNKNOWN_RANGE;
    }
    case 'ternary': {
      const a = inferExprRange(expr.consequent, env);
      const b = inferExprRange(expr.alternate, env);
      return makeRange(
        Math.min(a.min, b.min),
        Math.max(a.max, b.max),
        a.isInt && b.isInt,
        a.isBool && b.isBool,
        a.nonZero && b.nonZero && ((a.min > 0 && b.min > 0) || (a.max < 0 && b.max < 0))
      );
    }
    case 'call': {
      const a0 = inferExprRange(expr.args[0], env);
      const a1 = inferExprRange(expr.args[1], env);
      const a2 = inferExprRange(expr.args[2], env);
      switch (expr.name) {
        case 'abs': {
          const minAbs = a0.min > 0 ? a0.min : a0.max < 0 ? -a0.max : 0;
          const maxAbs = Math.max(Math.abs(a0.min), Math.abs(a0.max));
          return makeRange(minAbs, maxAbs, a0.isInt, false, a0.nonZero);
        }
        case 'sin':
        case 'cos':
        case 'tri':
        case 'saw':
        case 'square':
        case 'pulse':
          return makeRange(-1, 1);
        case 'tanh':
          return makeRange(-1, 1);
        case 'fract':
        case 'hash':
        case 'hash3':
        case 'rand':
        case 'noise':
        case 'noise3':
        case 'fbm':
        case 'fbm3':
        case 'ridged':
        case 'turbulence':
        case 'warp_noise':
        case 'smoothstep':
        case 'step':
        case 'euclid':
          return makeRange(0, 1);
        case 'perlin':
        case 'perlin3':
        case 'simplex':
        case 'simplex3':
          return makeRange(-1, 1);
        case 'hypot':
        case 'len2':
        case 'len3':
        case 'dist2':
        case 'dist3':
        case 'dot2':
          return expr.name === 'dot2' ? UNKNOWN_RANGE : makeRange(0, Infinity);
        case 'voronoi':
        case 'worley':
        case 'voronoi_edge':
        case 'voronoi_id':
        case 'caustics':
        case 'fresnel':
          return makeRange(0, Infinity);
        case 'exp':
        case 'cosh':
          return makeRange(expr.name === 'cosh' ? 1 : 1e-18, Infinity, false, false, true);
        case 'sqrt':
          return makeRange(0, Infinity, false, false, a0.min > 0);
        case 'clamp': {
          const lo = getConstNumber(expr.args[1]);
          const hi = getConstNumber(expr.args[2]);
          if (lo !== null && hi !== null) {
            const min = Math.min(lo, hi);
            const max = Math.max(lo, hi);
            return makeRange(min, max, false, false, min > 0 || max < 0);
          }
          return makeRange(Math.max(a0.min, a1.min), Math.min(a0.max, a2.max));
        }
        case 'max': {
          const min = Math.max(a0.min, a1.min);
          const max = Math.max(a0.max, a1.max);
          return makeRange(min, max, a0.isInt && a1.isInt, false, min > 0);
        }
        case 'min': {
          const min = Math.min(a0.min, a1.min);
          const max = Math.min(a0.max, a1.max);
          return makeRange(min, max, a0.isInt && a1.isInt, false, max < 0);
        }
        case 'mix':
        case 'lerp':
          return makeRange(Math.min(a0.min, a1.min), Math.max(a0.max, a1.max));
        case 'floor':
        case 'ceil':
        case 'round':
          return makeRange(Math.floor(a0.min), Math.ceil(a0.max), true);
        default:
          return UNKNOWN_RANGE;
      }
    }
    default:
      return UNKNOWN_RANGE;
  }
}

export function isNonNegativeExpr(expr: FbmslExpr | undefined, env?: ReadonlyMap<string, RangeInfo>): boolean {
  return inferExprRange(expr, env).min >= 0;
}

export function isStrictlyPositiveExpr(expr: FbmslExpr | undefined, env?: ReadonlyMap<string, RangeInfo>): boolean {
  return inferExprRange(expr, env).min > 0;
}

export function isNonZeroExpr(expr: FbmslExpr | undefined, env?: ReadonlyMap<string, RangeInfo>): boolean {
  return inferExprRange(expr, env).nonZero;
}

export function isPureBoolExpr(expr: FbmslExpr | undefined): boolean {
  if (!expr) return false;
  if (expr.type === 'unary' && expr.op === '!') return true;
  if (expr.type === 'binary') {
    return expr.op === '<' || expr.op === '<=' || expr.op === '>' || expr.op === '>=' ||
      expr.op === '==' || expr.op === '!=' || expr.op === '&&' || expr.op === '||';
  }
  return false;
}

const PURE_GLSL_BUILTINS = new Set([
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh',
  'abs', 'sign', 'floor', 'ceil', 'round', 'fract', 'mod', 'min', 'max', 'clamp',
  'sqrt', 'pow', 'exp', 'log', 'hypot', 'mix', 'lerp', 'step', 'smoothstep',
  'dot2', 'dot3', 'len2', 'len3', 'dist2', 'dist3',
  'norm2x', 'norm2y', 'norm3x', 'norm3y', 'norm3z',
  'cross3x', 'cross3y', 'cross3z', 'reflect2x', 'reflect2y',
  'tri', 'saw', 'square', 'pulse', 'env', 'env_ar',
  'hash', 'hash3', 'rand', 'rand_range', 'noise', 'noise3',
  'perlin', 'perlin3', 'simplex', 'simplex3', 'fbm', 'fbm3',
  'ridged', 'turbulence', 'voronoi', 'worley', 'voronoi_edge', 'voronoi_id', 'warp_noise',
  'sd_sphere', 'sd_box', 'sd_round_box', 'sd_torus', 'sd_cylinder',
  'sd_octahedron', 'sd_capsule', 'sd_plane', 'smin', 'smax', 's_sub', 'op_rep',
  'rot2x', 'rot2y', 'midi_hz', 'db_lin', 'lin_db', 'soft_clip', 'fold',
  'bitcrush', 'quantize', 'cheby', 'phasor', 'fm_osc', 'euclid',
  'pan_l', 'pan_r', 'remap', 'fresnel', 'caustics', 'curve_audio',
]);

const HOISTABLE_GLOBAL_IDENTS = new Set(['t', 'time', 'frame', 'sr', 'dur']);

/**
 * Finds all user helper functions that depend ONLY on their own parameters,
 * math constants, shader params (u_p*), read-only global uniforms (`t`, `time`, `frame`, `sr`, `dur`),
 * pure builtins, and other hoistable user functions.
 * Returns them in topological dependency order so they can be emitted once as native
 * GLSL functions instead of being copy-pasted at every call site!
 */
export function getHoistablePureFunctions(
  program: FbmslProgram,
  paramNames: Set<string>
): FbmslFunctionDecl[] {
  const fnMap = new Map<string, FbmslFunctionDecl>();
  for (const fn of program.process.functions) fnMap.set(fn.name, fn);
  if (fnMap.size === 0) return [];

  const depsByFn = new Map<string, Set<string>>();
  const isPureExpr = (expr: FbmslExpr, params: Set<string>, fnDeps: Set<string>): boolean => {
    switch (expr.type) {
      case 'number':
        return true;
      case 'string':
        return false;
      case 'ident':
        return (
          params.has(expr.name) ||
          expr.name in MATH_CONSTANTS ||
          paramNames.has(expr.name) ||
          HOISTABLE_GLOBAL_IDENTS.has(expr.name)
        );
      case 'unary':
        return isPureExpr(expr.operand, params, fnDeps);
      case 'binary':
        return isPureExpr(expr.left, params, fnDeps) && isPureExpr(expr.right, params, fnDeps);
      case 'ternary':
        return isPureExpr(expr.condition, params, fnDeps) &&
          isPureExpr(expr.consequent, params, fnDeps) &&
          isPureExpr(expr.alternate, params, fnDeps);
      case 'call': {
        if (PURE_GLSL_BUILTINS.has(expr.name)) {
          return expr.args.every((a) => isPureExpr(a, params, fnDeps));
        }
        if (fnMap.has(expr.name)) {
          fnDeps.add(expr.name);
          return expr.args.every((a) => isPureExpr(a, params, fnDeps));
        }
        return false;
      }
      default:
        // Arrays, vecs, member swizzles, compose, state, feedback are not hoisted as scalar fns
        return false;
    }
  };

  const candidates = new Set<string>();
  for (const fn of program.process.functions) {
    // Only hoist scalar functions large enough to benefit from outlining (skip tiny wrappers)
    const deps = new Set<string>();
    const pSet = new Set(fn.params);
    if (isPureExpr(fn.body, pSet, deps)) {
      candidates.add(fn.name);
      depsByFn.set(fn.name, deps);
    }
  }

  // Fixed-point prune any function that calls a non-candidate (or recursive) function
  let changed = true;
  while (changed) {
    changed = false;
    for (const name of Array.from(candidates)) {
      const deps = depsByFn.get(name)!;
      for (const d of deps) {
        if (d === name || !candidates.has(d)) {
          candidates.delete(name);
          changed = true;
          break;
        }
      }
    }
  }

  // Topological sort (cycle-safe)
  const ordered: FbmslFunctionDecl[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const visit = (name: string): boolean => {
    if (visited.has(name)) return true;
    if (visiting.has(name)) return false;
    if (!candidates.has(name)) return false;
    visiting.add(name);
    for (const d of depsByFn.get(name)!) {
      if (!visit(d)) {
        visiting.delete(name);
        return false;
      }
    }
    visiting.delete(name);
    visited.add(name);
    ordered.push(fnMap.get(name)!);
    return true;
  };
  for (const name of candidates) visit(name);
  return ordered;
}

const PIXEL_OR_SAMPLE_BUILTINS = new Set([
  'prev_frame', 'prev_frame_uv', 'history', 'history_uv', 'optical_flow', 'flow_warp',
  'sample_img', 'sample_buf', 'sample_buf_uv', 'audio_view', 'audio_env_max', 'audio_env_min',
  'audio_dry_max', 'audio_dry_min', 'audio_wave', 'audio_wave_dry', 'audio_fft', 'audio_fft_dry',
  'audio_stft', 'sonify', 'sonify_col', 'wavetable', 'prev', 'sample',
  'formant_bank', 'band_noise', 'fof',
]);

const NON_FRAME_IDENTS = new Set([
  'x', 'y', 'u', 'v', 'r', 'theta', 'i',
  'rms', 'bass', 'mid', 'high', 'has_img',
]);

/**
 * Checks whether a scalar expression is purely a function of frame-uniform inputs
 * (constants, `t`, `time`, `frame`, `sr`, `dur`, `params`, and already-known frame-invariant vars).
 */
export function isFrameInvariantExpr(
  expr: FbmslExpr,
  frameVars: Set<string>,
  paramNames: Set<string>,
  pureFnNames: Set<string>,
  stateNames: Set<string>
): boolean {
  switch (expr.type) {
    case 'number':
      return true;
    case 'string':
      return false;
    case 'ident':
      if (NON_FRAME_IDENTS.has(expr.name) || stateNames.has(expr.name)) return false;
      return (
        expr.name in MATH_CONSTANTS ||
        expr.name === 't' ||
        expr.name === 'time' ||
        expr.name === 'frame' ||
        expr.name === 'sr' ||
        expr.name === 'dur' ||
        paramNames.has(expr.name) ||
        frameVars.has(expr.name)
      );
    case 'unary':
      return isFrameInvariantExpr(expr.operand, frameVars, paramNames, pureFnNames, stateNames);
    case 'binary':
      return (
        isFrameInvariantExpr(expr.left, frameVars, paramNames, pureFnNames, stateNames) &&
        isFrameInvariantExpr(expr.right, frameVars, paramNames, pureFnNames, stateNames)
      );
    case 'ternary':
      return (
        isFrameInvariantExpr(expr.condition, frameVars, paramNames, pureFnNames, stateNames) &&
        isFrameInvariantExpr(expr.consequent, frameVars, paramNames, pureFnNames, stateNames) &&
        isFrameInvariantExpr(expr.alternate, frameVars, paramNames, pureFnNames, stateNames)
      );
    case 'call':
      if (PIXEL_OR_SAMPLE_BUILTINS.has(expr.name)) return false;
      if (PURE_GLSL_BUILTINS.has(expr.name) || pureFnNames.has(expr.name)) {
        return expr.args.every((a) => isFrameInvariantExpr(a, frameVars, paramNames, pureFnNames, stateNames));
      }
      return false;
    default:
      return false;
  }
}

export interface FrameUniformSpec {
  varName: string;
  uniformName: string;
  expr: FbmslExpr;
}

/**
 * Finds top-level init variables that are frame-invariant (depend only on t/frame/params/constants)
 * AND are only written once in init (never mutated in process).
 */
export function collectFrameInvariantInitVars(
  program: FbmslProgram,
  pureFnNames: Set<string>
): FrameUniformSpec[] {
  const paramNames = new Set(program.init.params.map((p) => p.name));
  const stateNames = new Set((program.init.states ?? []).map((s) => s.name));
  const channelNames = new Set(program.init.channels.map((c) => c.variableName));

  const mutated = new Set<string>();
  const scanWrites = (ops: FbmslOperation[]) => {
    for (const op of ops) {
      if (op.kind === 'for' && op.loop) {
        mutated.add(op.loop.varName);
        if (op.body) scanWrites(op.body);
      } else if (op.kind === 'if') {
        op.branches?.forEach((b) => scanWrites(b.body));
        if (op.elseBody) scanWrites(op.elseBody);
      } else if (op.kind !== 'break' && op.kind !== 'continue' && op.kind !== 'output' && op.kind !== 'kernel') {
        if (op.target) mutated.add(op.target);
      }
    }
  };
  scanWrites(program.process.operations);

  const frameVars = new Set<string>();
  const specs: FrameUniformSpec[] = [];
  for (const v of program.init.variables) {
    if (channelNames.has(v.name) || mutated.has(v.name)) continue;
    // Skip trivial literals/ident copies — hoisting them adds uniform upload overhead with 0 gain
    if (isFrameInvariantExpr(v.expr, frameVars, paramNames, pureFnNames, stateNames)) {
      frameVars.add(v.name);
      if (countExprNodes(v.expr) >= 3) {
        specs.push({
          varName: v.name,
          uniformName: `u_fu${specs.length}`,
          expr: v.expr,
        });
      }
    }
  }
  return specs;
}
