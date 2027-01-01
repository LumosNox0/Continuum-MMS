import { MATH_CONSTANTS, SCALAR_FUNCTIONS, safeMod, safePow } from './stdlib';
import { spectrumRgb, thinFilmRgb } from './optics';
import {
  getConstInt,
  getConstLoopBounds,
  inferExprRange,
  isNonNegativeExpr,
  isNonZeroExpr,
  isStrictlyPositiveExpr,
  type RangeInfo,
} from './rangeAnalyzer';
import type {
  FbmslExpr,
  FbmslFunctionDecl,
  FbmslOperation,
  FbmslPaletteStop,
  FbmslProgram,
} from './types';
import { samplePaletteStops } from './stdlib';

export interface JitRenderFieldFn {
  (
    width: number,
    height: number,
    effT: number,
    effFrame: number,
    baseRegs: Float64Array,
    pixels: Uint8ClampedArray
  ): void;
}

export interface JitRenderAudioFn {
  (
    sampleCount: number,
    sampleRate: number,
    dur: number,
    timeOffset: number,
    fps: number,
    frameOffset: number,
    baseRegs: Float64Array,
    outBuf: Float32Array
  ): void;
}

export interface JitCompileContext {
  program: FbmslProgram;
  hotOps: FbmslOperation[];
  frameUniformOps: FbmslOperation[];
  slotMap: Map<string, number>;
  channelSlotIds: number[];
  colorSpace: string;
  xOffset: number;
  yOffset: number;
  exposure: number;
  gamma: number;
  clampOutput: boolean;
  paletteMap: Map<string, FbmslPaletteStop[]>;
  processMaskDecls: ReadonlyArray<{ name: string }>;
  usesR: boolean;
  usesTheta: boolean;
  usesHistory: boolean;
  isAvMode: boolean;
  hasAudioReactive: boolean;
  hasSampleImg: boolean;
  hasSampleBuf: boolean;
  hasAudioScope: boolean;
  hasPersistentState: boolean;
  hasProcessVarsWithArrayOrVec: boolean;
}

const UNSUPPORTED_FUNCS = new Set([
  'sample',
  'neighbor',
  'gradx',
  'grady',
  'laplace',
  'prev',
  'history',
  'frame_prev',
  'prev_frame',
  'prev_frame_uv',
  'sample_img',
  'sample_buf',
  'sample_buf_uv',
  'sample_audio',
  'audio_env_max',
  'audio_env_min',
  'audio_dry_max',
  'audio_dry_min',
  'audio_wave',
  'audio_wave_dry',
  'audio_fft',
  'audio_fft_dry',
  'audio_stft',
  'audio_view',
  'stereo',
  'pan',
  'stroke',
  'vec2',
  'polar',
  'sonify',
  'sonify_col',
  'wavetable',
  'history_uv',
  'flow_warp',
  'optical_flow',
  'palette_r',
  'palette_g',
  'palette_b',
  'gradient_r',
  'gradient_g',
  'gradient_b',
  'spectrum',
  'thin_film',
  'palette',
  'gradient',
  'cmyk',
  'hex',
  'hsv',
  'hsl',
  'yuv',
]);

const COLOR_OUT_NAMES = new Set([
  'rgb',
  'rgba',
  'gray',
  'hsl',
  'hsv',
  'yuv',
  'cmyk',
  'hex',
  'spectrum',
  'thin_film',
  'vec3',
  'vec4',
]);

const COMP_INDEX: Record<string, number> = { x: 0, r: 0, y: 1, g: 1, z: 2, b: 2, w: 3, a: 3 };

function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (Object.is(n, -0)) return '0';
  return `${n}`;
}

function tryEvalConstNumber(expr: FbmslExpr): number | null {
  if (expr.type === 'number') return Number.isFinite(expr.value) ? expr.value : 0;
  if (expr.type === 'ident' && expr.name in MATH_CONSTANTS) return MATH_CONSTANTS[expr.name];
  if (expr.type === 'unary' && expr.op === '-') {
    const v = tryEvalConstNumber(expr.operand);
    return v !== null ? -v : null;
  }
  return null;
}

function getEarlyExitGuard(
  op: FbmslOperation
): { condition: FbmslExpr; body: FbmslOperation[] } | null {
  if (op.kind !== 'for' || !op.body || op.body.length !== 1) return null;
  const inner = op.body[0];
  if (
    inner.kind !== 'if' ||
    !inner.branches ||
    inner.branches.length !== 1 ||
    (inner.elseBody && inner.elseBody.length > 0)
  ) {
    return null;
  }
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
  return { condition: inner.branches[0].condition, body: inner.branches[0].body };
}

class JitEmitter {
  readonly fnMap = new Map<string, FbmslFunctionDecl>();
  readonly userFnId = new Map<string, string>();
  readonly extFns: Array<(...args: number[]) => number> = [];
  readonly extFnMap = new Map<string, string>();
  readonly arrays: number[][] = [];
  readonly arrayVars = new Map<string, { id: string; len: number }>();
  readonly vecVars = new Map<string, string[]>(); // varName -> [v0, v1, v2, v3]
  readonly varIdent = new Map<string, string>(); // varName -> js local name
  readonly localInitList: Array<{ id: string; sourceName: string | null }> = [];
  readonly readBaseSlots = new Set<number>();
  readonly preludeBuiltins = new Set<string>();
  readonly helperDefs: string[] = [];
  readonly extObjNames: string[] = [];
  readonly extObjVals: unknown[] = [];
  private idCounter = 0;
  private tmpCounter = 0;
  private loopCounter = 0;
  private supported = true;

  // Helpers emitted once if used
  private needsClamp = false;
  private needsSmoothstep = false;
  private needsSafeMod = false;
  private needsSafePow = false;
  private needsSmin = false;
  private needsSmax = false;
  private needsSsub = false;
  private needsRot2 = false;
  private needsSdRoundBox = false;
  private needsSdTorus = false;
  private needsHash = false;
  private needsVnoise = false;
  private needsFbm = false;
  private needsNorm3 = false;

  private readonly fastMath: boolean;
  private readonly rangeEnv = new Map<string, RangeInfo>();

  constructor(private readonly ctx: JitCompileContext) {
    this.fastMath = Boolean(ctx.program.render.fastMath);
    for (const fn of ctx.program.process.functions) {
      this.fnMap.set(fn.name, fn);
      this.userFnId.set(fn.name, `_uf${this.idCounter++}`);
    }
    this.extObjNames.push('_safeMod', '_safePow', '_thinFilm', '_spectrum', '_samplePal');
    this.extObjVals.push(safeMod, safePow, thinFilmRgb, spectrumRgb, samplePaletteStops);
  }

  get isSupported(): boolean {
    return this.supported;
  }

  private getExtFn(name: string): string | null {
    const existing = this.extFnMap.get(name);
    if (existing) return existing;
    const std = SCALAR_FUNCTIONS[name];
    if (!std) return null;
    const id = `_fn${this.extFns.length}`;
    this.extFns.push(std.fn);
    this.extFnMap.set(name, id);
    return id;
  }

  private getVar(name: string): string {
    const existing = this.varIdent.get(name);
    if (existing) return existing;
    const id = `_v${this.idCounter++}`;
    this.varIdent.set(name, id);
    this.localInitList.push({ id, sourceName: name });
    return id;
  }

  private freshLocal(): string {
    const id = `_v${this.idCounter++}`;
    this.localInitList.push({ id, sourceName: null });
    return id;
  }

  private freshTmp(): string {
    return `_t${this.tmpCounter++}`;
  }

  private freshLoop(): string {
    return `_l${this.loopCounter++}`;
  }

  emitUserFunctions(): boolean {
    for (const fn of this.ctx.program.process.functions) {
      const fId = this.userFnId.get(fn.name)!;
      const pScope = new Map<string, string>();
      const pArgs: string[] = [];
      for (let i = 0; i < fn.params.length; i++) {
        const pname = fn.params[i];
        const pid = `_p${i}`;
        pScope.set(pname, pid);
        pArgs.push(pid);
      }
      const bodyExpr = this.emitExpr(fn.body, pScope);
      if (!this.supported) return false;
      if (this.fastMath) {
        this.helperDefs.push(`function ${fId}(${pArgs.join(',')}) { return (${bodyExpr}); }`);
      } else {
        this.helperDefs.push(`function ${fId}(${pArgs.join(',')}) { const _r = (${bodyExpr}); return Number.isFinite(_r) ? _r : 0; }`);
      }
    }
    return true;
  }

  private emitBoolExpr(expr: FbmslExpr, paramScope: Map<string, string> | null, negate = false): string {
    if (!this.supported) return negate ? 'true' : 'false';
    if (expr.type === 'unary' && expr.op === '!') {
      return this.emitBoolExpr(expr.operand, paramScope, !negate);
    }
    if (expr.type === 'binary') {
      const negCmp: Record<string, string> = {
        '<': '>=', '<=': '>', '>': '<=', '>=': '<', '==': '!==', '!=': '===',
      };
      const posCmp: Record<string, string> = {
        '<': '<', '<=': '<=', '>': '>', '>=': '>=', '==': '===', '!=': '!==',
      };
      if (expr.op in posCmp) {
        const l = this.emitExpr(expr.left, paramScope);
        const r = this.emitExpr(expr.right, paramScope);
        return `((${l}) ${negate ? negCmp[expr.op] : posCmp[expr.op]} (${r}))`;
      }
      if (expr.op === '&&' || expr.op === '||') {
        const l = this.emitBoolExpr(expr.left, paramScope, negate);
        const r = this.emitBoolExpr(expr.right, paramScope, negate);
        const opStr = negate ? (expr.op === '&&' ? '||' : '&&') : expr.op;
        return `((${l}) ${opStr} (${r}))`;
      }
    }
    const v = this.emitExpr(expr, paramScope);
    return `((${v}) ${negate ? '===' : '!=='} 0)`;
  }

  private emitExpr(expr: FbmslExpr, paramScope: Map<string, string> | null): string {
    if (!this.supported) return '0';
    switch (expr.type) {
      case 'number':
        return fmtNum(expr.value);
      case 'string':
        this.supported = false;
        return '0';
      case 'ident': {
        const nm = expr.name;
        if (nm in MATH_CONSTANTS) return fmtNum(MATH_CONSTANTS[nm]);
        if (paramScope && paramScope.has(nm)) return paramScope.get(nm)!;
        if (paramScope !== null) {
          // Inside a user function (hoisted to prelude scope): allow read-only base slots and prelude builtins
          const mapped = this.varIdent.get(nm);
          if (mapped) {
            if (this.preludeBuiltins.has(mapped)) return mapped;
            this.supported = false;
            return '0';
          }
          if (this.ctx.slotMap.has(nm)) {
            const slot = this.ctx.slotMap.get(nm)!;
            this.readBaseSlots.add(slot);
            return `_b${slot}`;
          }
          return '0';
        }
        if (this.varIdent.has(nm)) return this.varIdent.get(nm)!;
        if (this.ctx.slotMap.has(nm)) {
          const slot = this.ctx.slotMap.get(nm)!;
          this.readBaseSlots.add(slot);
          return `_b${slot}`;
        }
        return '0';
      }
      case 'unary': {
        const inner = this.emitExpr(expr.operand, paramScope);
        return expr.op === '-' ? `(-(${inner}))` : `((${inner}) === 0 ? 1 : 0)`;
      }
      case 'binary': {
        const l = this.emitExpr(expr.left, paramScope);
        const r = this.emitExpr(expr.right, paramScope);
        switch (expr.op) {
          case '+': return `((${l}) + (${r}))`;
          case '-': return `((${l}) - (${r}))`;
          case '*': return `((${l}) * (${r}))`;
          case '/': {
            if (expr.right.type === 'number' && expr.right.value !== 0 && Number.isFinite(expr.right.value)) {
              return `((${l}) / ${fmtNum(expr.right.value)})`;
            }
            if (this.fastMath || isNonZeroExpr(expr.right, paramScope ? undefined : this.rangeEnv)) {
              return `((${l}) / (${r}))`;
            }
            const rt = `(${r})`;
            // Avoid double-evaluating complex divisor
            if (expr.right.type === 'ident' || expr.right.type === 'number') {
              return `(${rt} !== 0 ? (${l}) / ${rt} : 0)`;
            }
            return `(_div(${l}, ${r}))`;
          }
          case '%':
            if (
              this.fastMath ||
              (isNonNegativeExpr(expr.left, paramScope ? undefined : this.rangeEnv) &&
                isStrictlyPositiveExpr(expr.right, paramScope ? undefined : this.rangeEnv))
            ) {
              return `((${l}) % (${r}))`;
            }
            this.needsSafeMod = true;
            return `_safeMod(${l}, ${r})`;
          case '^': {
            const env = paramScope ? undefined : this.rangeEnv;
            if (expr.right.type === 'number') {
              const ev = expr.right.value;
              if (ev === 0) return '1';
              if (ev === 2 && (expr.left.type === 'ident' || expr.left.type === 'number')) {
                return `((${l}) * (${l}))`;
              }
              if (ev === 3 && (expr.left.type === 'ident' || expr.left.type === 'number')) {
                return `((${l}) * (${l}) * (${l}))`;
              }
              if (ev === 4 && (expr.left.type === 'ident' || expr.left.type === 'number')) {
                return `((${l}) * (${l}) * (${l}) * (${l}))`;
              }
              if (ev === 0.5) {
                return this.fastMath || isNonNegativeExpr(expr.left, env)
                  ? `Math.sqrt(${l})`
                  : `_sqrt(${l})`;
              }
            }
            if (this.fastMath || isNonNegativeExpr(expr.left, env)) {
              return `Math.pow(${l}, ${r})`;
            }
            this.needsSafePow = true;
            return `_safePow(${l}, ${r})`;
          }
          case '<': return `((${l}) < (${r}) ? 1 : 0)`;
          case '<=': return `((${l}) <= (${r}) ? 1 : 0)`;
          case '>': return `((${l}) > (${r}) ? 1 : 0)`;
          case '>=': return `((${l}) >= (${r}) ? 1 : 0)`;
          case '==': return `((${l}) === (${r}) ? 1 : 0)`;
          case '!=': return `((${l}) !== (${r}) ? 1 : 0)`;
          case '&&': return `((${this.emitBoolExpr(expr.left, paramScope)} && ${this.emitBoolExpr(expr.right, paramScope)}) ? 1 : 0)`;
          case '||': return `((${this.emitBoolExpr(expr.left, paramScope)} || ${this.emitBoolExpr(expr.right, paramScope)}) ? 1 : 0)`;
        }
        this.supported = false;
        return '0';
      }
      case 'ternary':
        return `(${this.emitBoolExpr(expr.condition, paramScope)} ? (${this.emitExpr(expr.consequent, paramScope)}) : (${this.emitExpr(expr.alternate, paramScope)}))`;
      case 'index': {
        if (expr.target.type === 'ident') {
          const av = this.arrayVars.get(expr.target.name);
          if (av) {
            const ci = getConstInt(expr.index);
            if (ci !== null && ci >= 0 && ci < av.len) {
              return `${av.id}[${ci}]`;
            }
            const idxRange = inferExprRange(expr.index, paramScope ? undefined : this.rangeEnv);
            const idxExpr = this.emitExpr(expr.index, paramScope);
            if (idxRange.isInt && idxRange.min >= 0 && idxRange.max <= av.len - 1) {
              return `${av.id}[${idxExpr}]`;
            }
            return `(_idx(${av.id}, ${idxExpr}, ${av.len}))`;
          }
        }
        this.supported = false;
        return '0';
      }
      case 'member': {
        const ci = COMP_INDEX[expr.property];
        if (ci !== undefined && expr.object.type === 'ident') {
          const vv = this.vecVars.get(expr.object.name);
          if (vv && vv[ci]) return vv[ci];
        }
        this.supported = false;
        return '0';
      }
      case 'array':
      case 'compose':
        this.supported = false;
        return '0';
      case 'call': {
        const name = expr.name;
        if (UNSUPPORTED_FUNCS.has(name)) {
          this.supported = false;
          return '0';
        }
        // User-defined function
        if (this.userFnId.has(name)) {
          const fId = this.userFnId.get(name)!;
          const fnDecl = this.fnMap.get(name)!;
          const args: string[] = [];
          for (let i = 0; i < fnDecl.params.length; i++) {
            args.push(expr.args[i] ? this.emitExpr(expr.args[i], paramScope) : '0');
          }
          return `${fId}(${args.join(',')})`;
        }
        // Fast inline stdlib calls
        const argc = expr.args.length;
        const a0 = argc >= 1 ? this.emitExpr(expr.args[0], paramScope) : '0';
        const a1 = argc >= 2 ? this.emitExpr(expr.args[1], paramScope) : '0';
        const a2 = argc >= 3 ? this.emitExpr(expr.args[2], paramScope) : '0';
        if (argc === 1) {
          switch (name) {
            case 'sin': return `Math.sin(${a0})`;
            case 'cos': return `Math.cos(${a0})`;
            case 'tan': return `Math.tan(${a0})`;
            case 'abs': return `Math.abs(${a0})`;
            case 'floor': return `Math.floor(${a0})`;
            case 'ceil': return `Math.ceil(${a0})`;
            case 'round': return `Math.round(${a0})`;
            case 'tanh': return `Math.tanh(${a0})`;
            case 'sinh': return `Math.sinh(${a0})`;
            case 'cosh': return `Math.cosh(${a0})`;
            case 'sign': return `Math.sign(${a0})`;
            case 'atan': return `Math.atan(${a0})`;
            case 'fract': return `_fract(${a0})`;
            case 'sqrt':
              return this.fastMath || isNonNegativeExpr(expr.args[0], paramScope ? undefined : this.rangeEnv)
                ? `Math.sqrt(${a0})`
                : `_sqrt(${a0})`;
            case 'exp':
              if (this.fastMath) return `Math.exp(${a0})`;
              this.needsClamp = true;
              return `Math.exp(_clamp(${a0}, -40, 40))`;
            case 'log':
              return this.fastMath || isStrictlyPositiveExpr(expr.args[0], paramScope ? undefined : this.rangeEnv)
                ? `Math.log(${a0})`
                : `_log(${a0})`;
            case 'saw': return `_saw(${a0})`;
            case 'tri': return `_tri(${a0})`;
            case 'square': return `(Math.sin(${a0}) >= 0 ? 1 : -1)`;
            case 'hash1':
              this.needsHash = true;
              return `_hash1(${a0})`;
          }
        } else if (argc === 2) {
          switch (name) {
            case 'min': return `Math.min(${a0}, ${a1})`;
            case 'max': return `Math.max(${a0}, ${a1})`;
            case 'atan2': return `Math.atan2(${a0}, ${a1})`;
            case 'hypot':
            case 'len2': return `_hypot(${a0}, ${a1})`;
            case 'step': return `((${a1}) < (${a0}) ? 0 : 1)`;
            case 'hash2':
              this.needsHash = true;
              return `_hash2(${a0}, ${a1})`;
            case 'noise':
            case 'value_noise':
              this.needsVnoise = true;
              return `_vnoise(${a0}, ${a1})`;
            case 'fbm':
              this.needsVnoise = true;
              this.needsFbm = true;
              return `_fbm(${a0}, ${a1}, 4)`;
            case 'pow': {
              const env = paramScope ? undefined : this.rangeEnv;
              if (expr.args[1].type === 'number') {
                const ev = expr.args[1].value;
                if (ev === 0) return '1';
                if (ev === 2 && (expr.args[0].type === 'ident' || expr.args[0].type === 'number')) {
                  return `((${a0}) * (${a0}))`;
                }
                if (ev === 3 && (expr.args[0].type === 'ident' || expr.args[0].type === 'number')) {
                  return `((${a0}) * (${a0}) * (${a0}))`;
                }
                if (ev === 4 && (expr.args[0].type === 'ident' || expr.args[0].type === 'number')) {
                  return `((${a0}) * (${a0}) * (${a0}) * (${a0}))`;
                }
                if (ev === 0.5) {
                  return this.fastMath || isNonNegativeExpr(expr.args[0], env)
                    ? `Math.sqrt(${a0})`
                    : `_sqrt(${a0})`;
                }
              }
              if (this.fastMath || isNonNegativeExpr(expr.args[0], env)) {
                return `Math.pow(${a0}, ${a1})`;
              }
              this.needsSafePow = true;
              return `_safePow(${a0}, ${a1})`;
            }
            case 'mod':
              if (
                this.fastMath ||
                (isNonNegativeExpr(expr.args[0], paramScope ? undefined : this.rangeEnv) &&
                  isStrictlyPositiveExpr(expr.args[1], paramScope ? undefined : this.rangeEnv))
              ) {
                return `((${a0}) % (${a1}))`;
              }
              this.needsSafeMod = true;
              return `_safeMod(${a0}, ${a1})`;
          }
        } else if (argc === 3) {
          switch (name) {
            case 'clamp':
              this.needsClamp = true;
              return `_clamp(${a0}, ${a1}, ${a2})`;
            case 'mix':
            case 'lerp':
              return `_mix(${a0}, ${a1}, ${a2})`;
            case 'smoothstep':
              this.needsSmoothstep = true;
              return `_smoothstep(${a0}, ${a1}, ${a2})`;
            case 'smin':
              this.needsSmin = true;
              return `_smin(${a0}, ${a1}, ${a2})`;
            case 'smax':
              this.needsSmax = true;
              return `_smax(${a0}, ${a1}, ${a2})`;
            case 's_sub':
              this.needsSsub = true;
              return `_ssub(${a0}, ${a1}, ${a2})`;
            case 'rot2x':
              this.needsRot2 = true;
              return `_rot2x(${a0}, ${a1}, ${a2})`;
            case 'rot2y':
              this.needsRot2 = true;
              return `_rot2y(${a0}, ${a1}, ${a2})`;
            case 'len3':
              return `Math.sqrt((${a0})*(${a0})+(${a1})*(${a1})+(${a2})*(${a2}))`;
            case 'norm3x':
              this.needsNorm3 = true;
              return `_norm3x(${a0}, ${a1}, ${a2})`;
            case 'norm3y':
              this.needsNorm3 = true;
              return `_norm3y(${a0}, ${a1}, ${a2})`;
            case 'norm3z':
              this.needsNorm3 = true;
              return `_norm3z(${a0}, ${a1}, ${a2})`;
            case 'fbm':
              this.needsVnoise = true;
              this.needsFbm = true;
              return `_fbm(${a0}, ${a1}, ${a2})`;
          }
        } else if (argc === 4) {
          const a3 = this.emitExpr(expr.args[3], paramScope);
          switch (name) {
            case 'dot2':
              return `((${a0})*(${a2})+(${a1})*(${a3}))`;
            case 'dist2':
              return `Math.sqrt(((${a2})-(${a0}))*((${a2})-(${a0}))+((${a3})-(${a1}))*((${a3})-(${a1})))`;
            case 'sd_sphere':
              return `(Math.sqrt((${a0})*(${a0})+(${a1})*(${a1})+(${a2})*(${a2}))-(${a3}))`;
          }
        } else if (argc === 5 && name === 'sd_torus') {
          const a3 = this.emitExpr(expr.args[3], paramScope);
          const a4 = this.emitExpr(expr.args[4], paramScope);
          this.needsSdTorus = true;
          return `_sdTorus(${a0}, ${a1}, ${a2}, ${a3}, ${a4})`;
        } else if (argc === 6) {
          const a3 = this.emitExpr(expr.args[3], paramScope);
          const a4 = this.emitExpr(expr.args[4], paramScope);
          const a5 = this.emitExpr(expr.args[5], paramScope);
          if (name === 'dot3') {
            return `((${a0})*(${a3})+(${a1})*(${a4})+(${a2})*(${a5}))`;
          }
          if (name === 'dist3') {
            return `Math.sqrt(((${a3})-(${a0}))*((${a3})-(${a0}))+((${a4})-(${a1}))*((${a4})-(${a1}))+((${a5})-(${a2}))*((${a5})-(${a2})))`;
          }
        } else if (argc === 7 && name === 'sd_round_box') {
          const a3 = this.emitExpr(expr.args[3], paramScope);
          const a4 = this.emitExpr(expr.args[4], paramScope);
          const a5 = this.emitExpr(expr.args[5], paramScope);
          const a6 = this.emitExpr(expr.args[6], paramScope);
          this.needsSdRoundBox = true;
          return `_sdRoundBox(${a0}, ${a1}, ${a2}, ${a3}, ${a4}, ${a5}, ${a6})`;
        }
        // Fallback to direct closed-over stdlib function reference
        const extId = this.getExtFn(name);
        if (!extId) {
          this.supported = false;
          return '0';
        }
        const allArgs = expr.args.map((a) => this.emitExpr(a, paramScope));
        return `_fin(${extId}(${allArgs.join(',')}))`;
      }
    }
  }

  emitOps(
    ops: FbmslOperation[],
    outLines: string[],
    isVisual: boolean,
    isAudio: boolean,
    isTopLevel = true
  ): boolean {
    if (isTopLevel) {
      const counts = new Map<string, number>();
      const scan = (list: FbmslOperation[]) => {
        for (const o of list) {
          if (o.kind === 'for' && o.loop) {
            counts.set(o.loop.varName, (counts.get(o.loop.varName) ?? 0) + 2);
            if (o.body) scan(o.body);
          } else if (o.kind === 'if') {
            o.branches?.forEach((br) => scan(br.body));
            if (o.elseBody) scan(o.elseBody);
          } else if (o.kind === 'variable' || o.kind === 'channel') {
            counts.set(o.target, (counts.get(o.target) ?? 0) + 1);
          }
        }
      };
      scan(ops);
      for (const o of ops) {
        if (o.kind === 'variable' && (counts.get(o.target) ?? 0) === 1) {
          this.rangeEnv.set(o.target, inferExprRange(o.expr, this.rangeEnv));
        }
      }
    }
    for (const op of ops) {
      if (!this.supported) return false;
      if (op.kind === 'break') {
        outLines.push('break;');
        continue;
      }
      if (op.kind === 'continue') {
        outLines.push('continue;');
        continue;
      }
      if (op.kind === 'if' && op.branches) {
        for (let b = 0; b < op.branches.length; b++) {
          const cond = this.emitBoolExpr(op.branches[b].condition, null);
          outLines.push(`${b === 0 ? 'if' : 'else if'} (${cond}) {`);
          if (!this.emitOps(op.branches[b].body, outLines, isVisual, isAudio, false)) return false;
          outLines.push('}');
        }
        if (op.elseBody && op.elseBody.length > 0) {
          outLines.push('else {');
          if (!this.emitOps(op.elseBody, outLines, isVisual, isAudio, false)) return false;
          outLines.push('}');
        }
        continue;
      }
      if (op.kind === 'for' && op.loop) {
        const lvId = this.getVar(op.loop.varName);
        const constBounds = getConstLoopBounds(op.loop);
        if (constBounds) {
          if (constBounds.iterations === 0) continue;
          const cmpOp = constBounds.step > 0
            ? (constBounds.isCountLoop ? '<' : '<=')
            : (constBounds.isCountLoop ? '>' : '>=');
          const incExpr = constBounds.step === 1
            ? `${lvId}++`
            : constBounds.step === -1
              ? `${lvId}--`
              : constBounds.step > 0
                ? `${lvId} += ${constBounds.step}`
                : `${lvId} -= ${-constBounds.step}`;
          outLines.push(`for (${lvId} = ${constBounds.start}; ${lvId} ${cmpOp} ${constBounds.end}; ${incExpr}) {`);
          const early = getEarlyExitGuard(op);
          if (early) {
            const gCond = this.emitBoolExpr(early.condition, null, true);
            outLines.push(`if (${gCond}) break;`);
            if (!this.emitOps(early.body, outLines, isVisual, isAudio, false)) return false;
          } else {
            if (!this.emitOps(op.body ?? [], outLines, isVisual, isAudio, false)) return false;
          }
          outLines.push('}');
          continue;
        }
        const sExpr = this.emitExpr(op.loop.start, null);
        const eExpr = this.emitExpr(op.loop.end, null);
        const stExpr = op.loop.step ? this.emitExpr(op.loop.step, null) : '1';
        const li = this.freshLoop();
        const sVar = this.freshTmp();
        const eVar = this.freshTmp();
        const stVar = this.freshTmp();
        const isCount = Boolean(op.loop.isCountLoop);
        outLines.push(`const ${sVar} = ${sExpr}, ${eVar} = ${eExpr}, ${stVar} = ${stExpr};`);
        outLines.push(`if (Math.abs(${stVar}) >= 1e-9 && Number.isFinite(${sVar}) && Number.isFinite(${eVar}) && Number.isFinite(${stVar})) {`);
        outLines.push(`${lvId} = ${sVar};`);
        outLines.push(`for (let ${li} = 0; ${li} < 256; ${li}++) {`);
        if (isCount) {
          outLines.push(`if (${lvId} >= ${eVar}) break;`);
        } else {
          outLines.push(`if (${stVar} > 0 ? ${lvId} > ${eVar} : ${lvId} < ${eVar}) break;`);
        }
        const early = getEarlyExitGuard(op);
        if (early) {
          const gCond = this.emitBoolExpr(early.condition, null, true);
          outLines.push(`if (${gCond}) break;`);
          if (!this.emitOps(early.body, outLines, isVisual, isAudio, false)) return false;
        } else {
          if (!this.emitOps(op.body ?? [], outLines, isVisual, isAudio, false)) return false;
        }
        outLines.push(`${lvId} += ${stVar};`);
        outLines.push('}');
        outLines.push('}');
        continue;
      }
      if (op.kind === 'variable') {
        // Constant 1D numeric array literal
        if (op.expr.type === 'array' && op.expr.elements.length > 0) {
          const vals: number[] = [];
          let ok = true;
          for (const el of op.expr.elements) {
            const cv = tryEvalConstNumber(el);
            if (cv === null) { ok = false; break; }
            vals.push(cv);
          }
          if (!ok) { this.supported = false; return false; }
          const aId = `_arr${this.arrays.length}`;
          this.arrays.push(vals);
          this.arrayVars.set(op.target, { id: aId, len: vals.length });
          continue;
        }
        // Vector-returning variable binding (e.g., thin_film, spectrum, rgb, rgba, vec3, vec4, palette)
        if (op.expr.type === 'call' && ['thin_film', 'spectrum', 'rgb', 'rgba', 'vec3', 'vec4', 'palette', 'gradient'].includes(op.expr.name)) {
          const n = op.expr.name;
          const v0 = this.freshLocal();
          const v1 = this.freshLocal();
          const v2 = this.freshLocal();
          const v3 = this.freshLocal();
          this.vecVars.set(op.target, [v0, v1, v2, v3]);
          if (n === 'thin_film') {
            const d0 = op.expr.args[0] ? this.emitExpr(op.expr.args[0], null) : '300';
            const d1 = op.expr.args[1] ? this.emitExpr(op.expr.args[1], null) : '1';
            const d2 = op.expr.args[2] ? this.emitExpr(op.expr.args[2], null) : '1.38';
            const tmp = this.freshTmp();
            outLines.push(`const ${tmp} = _thinFilm(${d0}, ${d1}, ${d2}); ${v0} = ${tmp}[0]; ${v1} = ${tmp}[1]; ${v2} = ${tmp}[2]; ${v3} = 1;`);
            continue;
          }
          if (n === 'spectrum') {
            const d0 = op.expr.args[0] ? this.emitExpr(op.expr.args[0], null) : '550';
            const tmp = this.freshTmp();
            outLines.push(`const ${tmp} = _spectrum(${d0}); ${v0} = ${tmp}[0]; ${v1} = ${tmp}[1]; ${v2} = ${tmp}[2]; ${v3} = 1;`);
            continue;
          }
          if ((n === 'palette' || n === 'gradient') && op.expr.args.length >= 2 && op.expr.args[0].type === 'ident') {
            const stops = this.ctx.paletteMap.get(op.expr.args[0].name);
            if (!stops) { this.supported = false; return false; }
            const pIdx = this.extObjNames.length;
            this.extObjNames.push(`_pal${pIdx}`);
            this.extObjVals.push(stops);
            const tExpr = this.emitExpr(op.expr.args[1], null);
            const tmp = this.freshTmp();
            outLines.push(`const ${tmp} = _samplePal(_pal${pIdx}, ${tExpr}); ${v0} = ${tmp}[0]; ${v1} = ${tmp}[1]; ${v2} = ${tmp}[2]; ${v3} = 1;`);
            continue;
          }
          if (n === 'rgb' || n === 'vec3') {
            const e0 = op.expr.args[0] ? this.emitExpr(op.expr.args[0], null) : '0';
            const e1 = op.expr.args[1] ? this.emitExpr(op.expr.args[1], null) : '0';
            const e2 = op.expr.args[2] ? this.emitExpr(op.expr.args[2], null) : '0';
            outLines.push(`${v0} = ${e0}; ${v1} = ${e1}; ${v2} = ${e2}; ${v3} = 1;`);
            continue;
          }
          if (n === 'rgba' || n === 'vec4') {
            const e0 = op.expr.args[0] ? this.emitExpr(op.expr.args[0], null) : '0';
            const e1 = op.expr.args[1] ? this.emitExpr(op.expr.args[1], null) : '0';
            const e2 = op.expr.args[2] ? this.emitExpr(op.expr.args[2], null) : '0';
            const e3 = op.expr.args[3] ? this.emitExpr(op.expr.args[3], null) : '1';
            outLines.push(`${v0} = ${e0}; ${v1} = ${e1}; ${v2} = ${e2}; ${v3} = ${e3};`);
            continue;
          }
        }
        const lhs = this.getVar(op.target);
        const rhs = this.emitExpr(op.expr, null);
        outLines.push(`${lhs} = ${rhs};`);
        if (isAudio) {
          outLines.push(`_lastVal = ${lhs};`);
        }
        continue;
      }
      if (op.kind === 'channel') {
        const lhs = this.getVar(op.target);
        const rhs = this.emitExpr(op.expr, null);
        outLines.push(`${lhs} = ${rhs};`);
        if (isAudio) {
          outLines.push(`_lastVal = ${lhs};`);
        }
        continue;
      }
      if (op.kind === 'output') {
        if (isVisual && op.expr.type === 'call' && COLOR_OUT_NAMES.has(op.expr.name)) {
          const n = op.expr.name;
          if (n === 'rgb' && op.expr.args.length === 3) {
            const r = this.emitExpr(op.expr.args[0], null);
            const g = this.emitExpr(op.expr.args[1], null);
            const b = this.emitExpr(op.expr.args[2], null);
            outLines.push(`_hasVis = true; _visR = _tone(${r}); _visG = _tone(${g}); _visB = _tone(${b}); _visA = 1;`);
            continue;
          }
          if (n === 'rgba' && op.expr.args.length === 4) {
            const r = this.emitExpr(op.expr.args[0], null);
            const g = this.emitExpr(op.expr.args[1], null);
            const b = this.emitExpr(op.expr.args[2], null);
            const a = this.emitExpr(op.expr.args[3], null);
            outLines.push(`_hasVis = true; _visR = _tone(${r}); _visG = _tone(${g}); _visB = _tone(${b}); _visA = _c01(${a});`);
            continue;
          }
          if (n === 'gray' && op.expr.args.length >= 1) {
            const v = this.emitExpr(op.expr.args[0], null);
            outLines.push(`{ const _g = _tone(${v}); _hasVis = true; _visR = _g; _visG = _g; _visB = _g; _visA = 1; }`);
            continue;
          }
          if ((n === 'palette' || n === 'gradient') && op.expr.args.length >= 2 && op.expr.args[0].type === 'ident') {
            const stops = this.ctx.paletteMap.get(op.expr.args[0].name);
            if (!stops) { this.supported = false; return false; }
            const pIdx = this.extObjNames.length;
            this.extObjNames.push(`_pal${pIdx}`);
            this.extObjVals.push(stops);
            const tExpr = this.emitExpr(op.expr.args[1], null);
            outLines.push(`{ const _p = _samplePal(_pal${pIdx}, ${tExpr}); _hasVis = true; _visR = _tone(_p[0]); _visG = _tone(_p[1]); _visB = _tone(_p[2]); _visA = 1; }`);
            continue;
          }
          this.supported = false;
          return false;
        }
        if (isAudio) {
          const rhs = this.emitExpr(op.expr, null);
          outLines.push(`_lastVal = ${rhs};`);
          continue;
        }
        // In AV mode, ignore non-color scalar outputs during visual pass
        if (isVisual && this.ctx.isAvMode) {
          continue;
        }
        this.supported = false;
        return false;
      }
      this.supported = false;
      return false;
    }
    return this.supported;
  }

  buildPrelude(): string[] {
    const lines: string[] = [
      'const _c01 = (v) => (!(v > 0) ? 0 : v >= 1 ? 1 : v);',
      'const _fract = (v) => v - Math.floor(v);',
      'const _sqrt = (v) => (v > 0 ? Math.sqrt(v) : 0);',
      'const _log = (v) => Math.log(v > 1e-9 ? v : 1e-9);',
      'const _hypot = (a, b) => Math.sqrt(a * a + b * b);',
      'const _div = (a, b) => (b !== 0 ? a / b : 0);',
      'const _mix = (a, b, t) => a + (b - a) * t;',
      'const _fin = (v) => (Number.isFinite(v) ? v : 0);',
      'const _saw = (x) => { const p = x / 6.283185307179586; return 2 * (p - Math.floor(p)) - 1; };',
      'const _tri = (x) => { const p = x / 6.283185307179586; const f = p - Math.floor(p); return 1 - 4 * Math.abs(Math.round(f - 0.25) - (f - 0.25)); };',
      'const _idx = (arr, i, len) => { const k = Math.floor(i); return arr[k < 0 ? 0 : k >= len ? len - 1 : k]; };',
    ];
    if (this.needsClamp || this.needsSmoothstep) {
      lines.push('const _clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);');
    }
    if (this.needsSmoothstep) {
      lines.push('const _smoothstep = (e0, e1, x) => { if (e0 === e1) return x < e0 ? 0 : 1; const u = _clamp((x - e0) / (e1 - e0), 0, 1); return u * u * (3 - 2 * u); };');
    }
    if (this.needsSmin) {
      lines.push('const _smin = (a, b, k) => { const kk = k > 1e-5 ? k : 1e-5; const h = _c01(0.5 + (0.5 * (b - a)) / kk); return b * (1 - h) + a * h - kk * h * (1 - h); };');
    }
    if (this.needsSmax) {
      lines.push('const _smax = (a, b, k) => { const kk = k > 1e-5 ? k : 1e-5; const h = _c01(0.5 - (0.5 * (b - a)) / kk); return b * (1 - h) + a * h + kk * h * (1 - h); };');
    }
    if (this.needsSsub) {
      lines.push('const _ssub = (d1, d2, k) => { const kk = k > 1e-5 ? k : 1e-5; const h = _c01(0.5 - (0.5 * (d1 + d2)) / kk); return d1 * (1 - h) - d2 * h + kk * h * (1 - h); };');
    }
    if (this.needsRot2) {
      lines.push('const _rot2x = (x, y, a) => x * Math.cos(a) - y * Math.sin(a);');
      lines.push('const _rot2y = (x, y, a) => x * Math.sin(a) + y * Math.cos(a);');
    }
    if (this.needsNorm3) {
      lines.push('const _norm3x = (x, y, z) => { const l = Math.sqrt(x*x+y*y+z*z); return l > 1e-12 ? x / l : 0; };');
      lines.push('const _norm3y = (x, y, z) => { const l = Math.sqrt(x*x+y*y+z*z); return l > 1e-12 ? y / l : 0; };');
      lines.push('const _norm3z = (x, y, z) => { const l = Math.sqrt(x*x+y*y+z*z); return l > 1e-12 ? z / l : 0; };');
    }
    if (this.needsSdTorus) {
      lines.push('const _sdTorus = (x, y, z, maj, min) => { const qx = Math.sqrt(x*x + z*z) - maj; return Math.sqrt(qx*qx + y*y) - min; };');
    }
    if (this.needsSdRoundBox) {
      lines.push('const _sdRoundBox = (x, y, z, bx, by, bz, r) => { const qx = Math.abs(x)-bx, qy = Math.abs(y)-by, qz = Math.abs(z)-bz; const ox = qx>0?qx:0, oy = qy>0?qy:0, oz = qz>0?qz:0; return Math.sqrt(ox*ox+oy*oy+oz*oz) + Math.min(Math.max(qx,qy,qz),0) - r; };');
    }
    if (this.needsHash) {
      lines.push('const _hash1 = (x) => { const s = Math.sin(x * 127.1 + 311.7) * 43758.5453123; return s - Math.floor(s); };');
      lines.push('const _hash2 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123; return s - Math.floor(s); };');
    }
    if (this.needsVnoise) {
      lines.push('const _vnoise = (x, y) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy; const ux = fx*fx*(3-2*fx), uy = fy*fy*(3-2*fy); const bx = ix*127.1, by = iy*311.7; let s = Math.sin(bx+by)*43758.5453123; const a = s-Math.floor(s); s = Math.sin(bx+127.1+by)*43758.5453123; const b = s-Math.floor(s); s = Math.sin(bx+by+311.7)*43758.5453123; const c = s-Math.floor(s); s = Math.sin(bx+127.1+by+311.7)*43758.5453123; const d = s-Math.floor(s); return a+(b-a)*ux+(c-a)*uy+(a-b-c+d)*ux*uy; };');
    }
    if (this.needsFbm) {
      lines.push('const _fbm = (x, y, oct) => { const cnt = oct < 1 ? 1 : oct > 8 ? 8 : Math.round(oct); let val = 0, amp = 0.5, freq = 1, norm = 0; for (let i = 0; i < cnt; i++) { val += amp * _vnoise(x*freq, y*freq); norm += amp; freq *= 2.02; amp *= 0.5; } return norm > 0 ? val / norm : 0; };');
    }
    // Inline exact render tone transform
    const exp = this.ctx.exposure;
    const invGamma = this.ctx.gamma !== 1.0 ? 1 / this.ctx.gamma : 1.0;
    let tv = 'v';
    if (exp !== 1.0) tv = `(${tv} * ${fmtNum(exp)})`;
    if (this.ctx.clampOutput) tv = `_c01(${tv})`;
    if (invGamma !== 1.0) tv = `(${tv} > 0 ? Math.pow(${tv}, ${fmtNum(invGamma)}) : 0)`;
    if (this.ctx.clampOutput) tv = `_c01(${tv})`;
    lines.push(`const _tone = (v) => (Number.isFinite(v) ? ${tv} : 0);`);

    // Array constants
    for (let i = 0; i < this.arrays.length; i++) {
      lines.push(`const _arr${i} = [${this.arrays[i].map(fmtNum).join(',')}];`);
    }
    // User helper functions
    for (const h of this.helperDefs) lines.push(h);
    return lines;
  }

  getAllArgNames(): string[] {
    const names = [...this.extObjNames];
    for (let i = 0; i < this.extFns.length; i++) names.push(`_fn${i}`);
    return names;
  }

  getAllArgVals(): unknown[] {
    return [...this.extObjVals, ...this.extFns];
  }

  buildLocalInits(preloadedNames: Set<string>): string[] {
    const inits: string[] = [];
    for (const entry of this.localInitList) {
      if (entry.sourceName && preloadedNames.has(entry.sourceName)) continue;
      if (entry.sourceName && this.ctx.slotMap.has(entry.sourceName)) {
        const slot = this.ctx.slotMap.get(entry.sourceName)!;
        this.readBaseSlots.add(slot);
        inits.push(`${entry.id} = _b${slot}`);
      } else {
        inits.push(`${entry.id} = 0`);
      }
    }
    return inits;
  }
}

function canUseJitForField(ctx: JitCompileContext): boolean {
  if (ctx.usesHistory || ctx.hasSampleImg || ctx.hasSampleBuf || ctx.hasAudioScope) return false;
  if (ctx.hasPersistentState || ctx.hasProcessVarsWithArrayOrVec) return false;
  if (ctx.processMaskDecls.length > 0) return false;
  if (ctx.colorSpace !== 'RGB' && ctx.colorSpace !== 'RGBA' && ctx.colorSpace !== 'GRAY') return false;
  return ctx.program.render.mode === 'visual' || ctx.program.render.mode === 'av';
}

function canUseJitForAudio(ctx: JitCompileContext): boolean {
  if (ctx.usesHistory || ctx.hasSampleImg || ctx.hasSampleBuf || ctx.hasAudioScope) return false;
  if (ctx.hasPersistentState || ctx.hasProcessVarsWithArrayOrVec) return false;
  return ctx.program.render.mode === 'audio';
}

export function compileJitFieldRenderer(ctx: JitCompileContext): JitRenderFieldFn | null {
  if (!canUseJitForField(ctx)) return null;
  const em = new JitEmitter(ctx);

  // Map builtins directly to fast local variables
  em.varIdent.set('x', '_x');
  em.varIdent.set('y', '_y');
  em.varIdent.set('u', '_u');
  em.varIdent.set('v', '_v');
  em.varIdent.set('t', '_effT');
  em.varIdent.set('time', '_effT');
  em.varIdent.set('frame', '_effFrame');
  em.varIdent.set('r', '_r');
  em.varIdent.set('theta', '_theta');
  em.preludeBuiltins.add('_effT');
  em.preludeBuiltins.add('_effFrame');

  if (!em.emitUserFunctions()) return null;

  const bodyLines: string[] = [];
  if (!em.emitOps(ctx.hotOps, bodyLines, true, false)) return null;

  // Ensure channel variables resolve to local var or their initial base register slot
  const chNames = ctx.program.init.channels.map((c) => c.variableName);
  const chVars: string[] = [];
  for (let i = 0; i < chNames.length; i++) {
    const ch = chNames[i];
    const v = em.varIdent.get(ch);
    if (v) {
      chVars.push(v);
    } else if (i < ctx.channelSlotIds.length) {
      const slot = ctx.channelSlotIds[i];
      em.readBaseSlots.add(slot);
      chVars.push(`_b${slot}`);
    } else {
      chVars.push(ch === 'A' ? '1' : '0');
    }
  }

  // Build per-pixel local declarations & initializers (ensures no stale state leaks across pixels)
  const localInits = em.buildLocalInits(new Set(['x', 'y', 'u', 'v', 't', 'time', 'frame', 'r', 'theta']));

  // Hoist read-only base register slots (params, init vars, frame-uniform ops)
  // declared at prelude scope so hoisted user helper functions can read them directly.
  const baseDecls: string[] = [];
  const baseLoads: string[] = [];
  for (const slot of em.readBaseSlots) {
    baseDecls.push(`_b${slot} = 0`);
    baseLoads.push(`  _b${slot} = _base[${slot}];`);
  }

  const prelude = em.buildPrelude();
  const cs = ctx.colorSpace;
  const xOff = fmtNum(ctx.xOffset);
  const yOff = fmtNum(ctx.yOffset);
  const outBlock =
    cs === 'GRAY'
      ? `const _gv = _tone(${chVars[0] ?? '0'}); _or = _gv; _og = _gv; _ob = _gv; _oa = 1;`
      : cs === 'RGBA'
      ? `_or = _tone(${chVars[0] ?? '0'}); _og = _tone(${chVars[1] ?? '0'}); _ob = _tone(${chVars[2] ?? '0'}); _oa = _c01(${chVars[3] ?? '1'});`
      : `_or = _tone(${chVars[0] ?? '0'}); _og = _tone(${chVars[1] ?? '0'}); _ob = _tone(${chVars[2] ?? '0'}); _oa = 1;`;

  const code = [
    `let _effT = 0, _effFrame = 0;`,
    baseDecls.length > 0 ? `let ${baseDecls.join(', ')};` : '',
    ...prelude,
    `return function(_w, _h, _tArg, _fArg, _base, _px) {`,
    `  _effT = _tArg; _effFrame = _fArg;`,
    ...baseLoads,
    `  const _invW = _w > 1 ? 1 / (_w - 1) : 1;`,
    `  const _invH = _h > 1 ? 1 / (_h - 1) : 1;`,
    `  const _scaleX = _w >= _h ? _w / (_h > 1 ? _h : 1) : 1;`,
    `  const _scaleY = _h > _w ? _h / (_w > 1 ? _w : 1) : 1;`,
    `  let _off = 0;`,
    `  let _hasVis = false, _visR = 0, _visG = 0, _visB = 0, _visA = 1;`,
    `  let _or = 0, _og = 0, _ob = 0, _oa = 1;`,
    `  for (let _py = 0; _py < _h; _py++) {`,
    `    const _v = _py * _invH;`,
    `    const _y = (1 - 2 * _v) * _scaleY + ${yOff};`,
    `    for (let _pxi = 0; _pxi < _w; _pxi++) {`,
    `      const _u = _pxi * _invW;`,
    `      const _x = (2 * _u - 1) * _scaleX + ${xOff};`,
    ctx.usesR ? `      const _r = Math.sqrt(_x * _x + _y * _y);` : '',
    ctx.usesTheta ? `      const _theta = Math.atan2(_y, _x);` : '',
    localInits.length > 0 ? `      let ${localInits.join(', ')};` : '',
    `      _hasVis = false;`,
    ...bodyLines.map((l) => `      ${l}`),
    `      if (_hasVis) {`,
    `        _px[_off++] = (_c01(_visR) * 255) | 0;`,
    `        _px[_off++] = (_c01(_visG) * 255) | 0;`,
    `        _px[_off++] = (_c01(_visB) * 255) | 0;`,
    `        _px[_off++] = (_c01(_visA) * 255) | 0;`,
    `      } else {`,
    `        ${outBlock}`,
    `        _px[_off++] = (_c01(_or) * 255) | 0;`,
    `        _px[_off++] = (_c01(_og) * 255) | 0;`,
    `        _px[_off++] = (_c01(_ob) * 255) | 0;`,
    `        _px[_off++] = (_c01(_oa) * 255) | 0;`,
    `      }`,
    `    }`,
    `  }`,
    `};`,
  ].join('\n');

  try {
    const factory = new Function(...em.getAllArgNames(), code);
    return factory(...em.getAllArgVals()) as JitRenderFieldFn;
  } catch {
    return null;
  }
}

export function compileJitAudioRenderer(ctx: JitCompileContext): JitRenderAudioFn | null {
  if (!canUseJitForAudio(ctx)) return null;
  const em = new JitEmitter(ctx);
  em.varIdent.set('t', '_effT');
  em.varIdent.set('time', '_effT');
  em.varIdent.set('frame', '_effFrame');
  em.varIdent.set('i', '_i');
  em.varIdent.set('sr', '_sr');
  em.varIdent.set('dur', '_dur');
  em.preludeBuiltins.add('_effT');
  em.preludeBuiltins.add('_effFrame');
  em.preludeBuiltins.add('_i');
  em.preludeBuiltins.add('_sr');
  em.preludeBuiltins.add('_dur');

  if (!em.emitUserFunctions()) return null;

  const bodyLines: string[] = [];
  if (ctx.frameUniformOps.length > 0) {
    if (!em.emitOps(ctx.frameUniformOps, bodyLines, false, true)) return null;
  }
  if (!em.emitOps(ctx.hotOps, bodyLines, false, true)) return null;

  const localInits = em.buildLocalInits(new Set(['t', 'time', 'frame', 'i', 'sr', 'dur']));

  const baseDecls: string[] = [];
  const baseLoads: string[] = [];
  for (const slot of em.readBaseSlots) {
    baseDecls.push(`_b${slot} = 0`);
    baseLoads.push(`  _b${slot} = _base[${slot}];`);
  }

  const prelude = em.buildPrelude();
  const clampExpr = ctx.clampOutput
    ? `Number.isFinite(_lastVal) ? (_lastVal < -1 ? -1 : _lastVal > 1 ? 1 : _lastVal) : 0`
    : `Number.isFinite(_lastVal) ? _lastVal : 0`;

  const code = [
    `let _effT = 0, _effFrame = 0, _i = 0, _sr = 44100, _dur = 1;`,
    baseDecls.length > 0 ? `let ${baseDecls.join(', ')};` : '',
    ...prelude,
    `return function(_count, _srArg, _durArg, _tOff, _fps, _fOff, _base, _out) {`,
    `  _sr = _srArg; _dur = _durArg;`,
    ...baseLoads,
    `  const _invSr = 1 / _sr;`,
    `  let _lastVal = 0;`,
    `  for (_i = 0; _i < _count; _i++) {`,
    `    _effT = _i * _invSr + _tOff;`,
    `    _effFrame = Math.floor(_effT * _fps) + _fOff;`,
    localInits.length > 0 ? `    let ${localInits.join(', ')};` : '',
    `    _lastVal = 0;`,
    ...bodyLines.map((l) => `    ${l}`),
    `    _out[_i] = ${clampExpr};`,
    `  }`,
    `};`,
  ].join('\n');

  try {
    const factory = new Function(...em.getAllArgNames(), code);
    return factory(...em.getAllArgVals()) as JitRenderAudioFn;
  } catch {
    return null;
  }
}
