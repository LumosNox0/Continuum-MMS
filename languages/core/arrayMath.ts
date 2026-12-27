import { MATH_CONSTANTS, SCALAR_FUNCTIONS, safeMod, safePow } from './stdlib';
import type { FbmslExpr } from './types';

export interface FbmslArrayValue {
  /** Either [len] for 1D arrays or [rows, cols] for 2D kernels/matrices */
  dims: [number] | [number, number];
  data: number[];
}

export function isArrayValue(v: unknown): v is FbmslArrayValue {
  return typeof v === 'object' && v !== null && 'dims' in v && 'data' in v && Array.isArray((v as FbmslArrayValue).data);
}

export function arrayLen(a: FbmslArrayValue): number {
  return a.data.length;
}

export function arrayRows(a: FbmslArrayValue): number {
  return a.dims.length === 2 ? a.dims[0] : 1;
}

export function arrayCols(a: FbmslArrayValue): number {
  return a.dims.length === 2 ? a.dims[1] : a.dims[0];
}

export function sameArrayShape(a: FbmslArrayValue, b: FbmslArrayValue): boolean {
  if (a.dims.length !== b.dims.length) return false;
  return a.dims[0] === b.dims[0] && (a.dims.length === 1 || a.dims[1] === b.dims[1]);
}

export function makeArray1D(values: number[]): FbmslArrayValue {
  return { dims: [values.length], data: values.map((v) => (Number.isFinite(v) ? v : 0)) };
}

export function makeArray2D(rows: number, cols: number, values: number[]): FbmslArrayValue {
  return { dims: [rows, cols], data: values.map((v) => (Number.isFinite(v) ? v : 0)) };
}

export function normalizeArray(a: FbmslArrayValue): FbmslArrayValue {
  let sum = 0;
  let absSum = 0;
  for (let i = 0; i < a.data.length; i++) {
    sum += a.data[i];
    absSum += Math.abs(a.data[i]);
  }
  const denom = Math.abs(sum) > 1e-7 ? sum : absSum > 1e-7 ? absSum : 1;
  return {
    dims: [...a.dims] as FbmslArrayValue['dims'],
    data: a.data.map((v) => v / denom),
  };
}

export function transposeArray(a: FbmslArrayValue): FbmslArrayValue {
  if (a.dims.length === 1) {
    return makeArray2D(a.dims[0], 1, [...a.data]);
  }
  const [r, c] = a.dims;
  const out = new Array<number>(r * c);
  for (let y = 0; y < r; y++) {
    for (let x = 0; x < c; x++) {
      out[x * r + y] = a.data[y * c + x];
    }
  }
  return makeArray2D(c, r, out);
}

export function outerArray(a: FbmslArrayValue, b: FbmslArrayValue): FbmslArrayValue {
  const r = a.data.length;
  const c = b.data.length;
  const out = new Array<number>(r * c);
  for (let y = 0; y < r; y++) {
    for (let x = 0; x < c; x++) {
      out[y * c + x] = a.data[y] * b.data[x];
    }
  }
  return makeArray2D(r, c, out);
}

export function sumArray(a: FbmslArrayValue): number {
  let s = 0;
  for (let i = 0; i < a.data.length; i++) s += a.data[i];
  return s;
}

export function meanArray(a: FbmslArrayValue): number {
  return a.data.length > 0 ? sumArray(a) / a.data.length : 0;
}

export function minArray(a: FbmslArrayValue): number {
  if (a.data.length === 0) return 0;
  let m = a.data[0];
  for (let i = 1; i < a.data.length; i++) if (a.data[i] < m) m = a.data[i];
  return m;
}

export function maxArray(a: FbmslArrayValue): number {
  if (a.data.length === 0) return 0;
  let m = a.data[0];
  for (let i = 1; i < a.data.length; i++) if (a.data[i] > m) m = a.data[i];
  return m;
}

export function dotArrays(a: FbmslArrayValue, b: FbmslArrayValue): number {
  const n = Math.min(a.data.length, b.data.length);
  let s = 0;
  for (let i = 0; i < n; i++) s += a.data[i] * b.data[i];
  return s;
}

export function absArray(a: FbmslArrayValue): FbmslArrayValue {
  return { dims: [...a.dims] as FbmslArrayValue['dims'], data: a.data.map((v) => Math.abs(v)) };
}

export function flattenArray(a: FbmslArrayValue): FbmslArrayValue {
  return makeArray1D([...a.data]);
}

// ---------------------------------------------------------------------------
// Built-in Convolution Kernel Generators (deterministic across CPU & WebGL2)
// ---------------------------------------------------------------------------

export function kBox(sizeRaw = 3): FbmslArrayValue {
  const size = Math.max(1, Math.min(21, Math.round(sizeRaw) | 0));
  const odd = size % 2 === 0 ? Math.min(21, size + 1) : size;
  const n = odd * odd;
  const w = 1 / n;
  return makeArray2D(odd, odd, new Array<number>(n).fill(w));
}

export function kGauss(radiusRaw = 2, sigmaRaw?: number): FbmslArrayValue {
  const r = Math.max(1, Math.min(12, Math.round(radiusRaw)));
  const sigma = Math.max(0.25, sigmaRaw !== undefined && Number.isFinite(sigmaRaw) ? sigmaRaw : Math.max(0.6, r * 0.55));
  const len = r * 2 + 1;
  const vals: number[] = [];
  for (let i = -r; i <= r; i++) {
    vals.push(Math.exp(-(i * i) / (2 * sigma * sigma)));
  }
  return normalizeArray(makeArray1D(vals));
}

export function kGauss2D(radiusRaw = 1, sigmaRaw?: number): FbmslArrayValue {
  const g1 = kGauss(Math.min(8, Math.max(1, Math.round(radiusRaw))), sigmaRaw);
  return outerArray(g1, g1);
}

export function kMotion(lenRaw = 5, angleRad = 0): FbmslArrayValue {
  const rawLen = Math.max(3, Math.min(21, Math.round(lenRaw)));
  const size = rawLen % 2 === 0 ? Math.min(21, rawLen + 1) : rawLen;
  const half = (size - 1) / 2;
  const dx = Math.cos(angleRad);
  const dy = Math.sin(angleRad);
  const vals = new Array<number>(size * size).fill(0);
  const steps = size * 3;
  for (let s = -steps; s <= steps; s++) {
    const t = (s / steps) * half;
    const fx = half + dx * t;
    const fy = half + dy * t;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const add = (ix: number, iy: number, w: number) => {
      if (ix >= 0 && ix < size && iy >= 0 && iy < size) {
        vals[iy * size + ix] += w;
      }
    };
    add(x0, y0, (1 - tx) * (1 - ty));
    add(x0 + 1, y0, tx * (1 - ty));
    add(x0, y0 + 1, (1 - tx) * ty);
    add(x0 + 1, y0 + 1, tx * ty);
  }
  return normalizeArray(makeArray2D(size, size, vals));
}

export function kSobelX(): FbmslArrayValue {
  return makeArray2D(3, 3, [-1, 0, 1, -2, 0, 2, -1, 0, 1]);
}

export function kSobelY(): FbmslArrayValue {
  return makeArray2D(3, 3, [-1, -2, -1, 0, 0, 0, 1, 2, 1]);
}

export function kLaplacian(): FbmslArrayValue {
  return makeArray2D(3, 3, [0, -1, 0, -1, 4, -1, 0, -1, 0]);
}

export function kSharpen(amount = 1.0): FbmslArrayValue {
  const a = Number.isFinite(amount) ? amount : 1.0;
  return makeArray2D(3, 3, [0, -a, 0, -a, 1 + 4 * a, -a, 0, -a, 0]);
}

export function kEmboss(): FbmslArrayValue {
  return makeArray2D(3, 3, [-2, -1, 0, -1, 1, 1, 0, 1, 2]);
}

export const KERNEL_GENERATORS = new Set([
  'k_box',
  'k_gauss',
  'k_gauss2d',
  'k_motion',
  'k_sobel_x',
  'k_sobel_y',
  'k_laplacian',
  'k_sharpen',
  'k_emboss',
]);

export const ARRAY_MATH_FUNCS = new Set([
  'norm',
  'sum',
  'mean',
  'dot',
  'min_val',
  'max_val',
  'transpose',
  'outer',
  'flatten',
  'rows',
  'cols',
  'len',
]);

export const POST_VISUAL_FUNCS = new Set([
  'convolve',
  'convolve_x',
  'convolve_y',
  'convolve_luma',
  'blur',
  'motion_blur',
  'dilate',
  'erode',
  'median',
  'bilateral',
  'chroma_ab',
  'dither',
  'blue_dither',
  'grad_map',
  'lut',
  'ascii_mask',
  'ascii_mask_at',
  'luma',
  'edge_mag',
  'dispersion',
  'refract_post',
  'bokeh',
  'halftone_cmyk',
]);

export const POST_AUDIO_FUNCS = new Set([
  'convolve_audio',
  'lowpass',
  'highpass',
  'bandpass',
  'delay_echo',
  'delay_wrap',
  'delay_sync',
  'reverb',
  'chorus',
  'flanger',
  'phaser',
  'sidechain',
  'ping_pong',
  'stereo_width',
  'ladder_lp',
  'svf_lp',
  'seam_crossfade',
  'saturate',
  'limiter',
]);

export function applyArrayBinaryOp(
  op: string,
  left: number | FbmslArrayValue,
  right: number | FbmslArrayValue
): number | FbmslArrayValue | null {
  const lArr = isArrayValue(left);
  const rArr = isArrayValue(right);
  if (!lArr && !rArr) return null;

  const evalScalar = (a: number, b: number): number => {
    switch (op) {
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/': return b !== 0 ? a / b : 0;
      case '%': return safeMod(a, b);
      case '^': return safePow(a, b);
      default: return a;
    }
  };

  if (lArr && rArr) {
    if (!sameArrayShape(left, right)) return null;
    return {
      dims: [...left.dims] as FbmslArrayValue['dims'],
      data: left.data.map((v, i) => evalScalar(v, right.data[i])),
    };
  }
  if (lArr && !rArr) {
    return {
      dims: [...left.dims] as FbmslArrayValue['dims'],
      data: left.data.map((v) => evalScalar(v, right)),
    };
  }
  if (!lArr && rArr) {
    return {
      dims: [...right.dims] as FbmslArrayValue['dims'],
      data: right.data.map((v) => evalScalar(left, v)),
    };
  }
  return null;
}

/**
 * Evaluates a compile-time constant scalar OR fixed 1D/2D array/kernel expression.
 * Returns null if the expression depends on runtime per-pixel/per-sample coordinates.
 */
export function evalConstArrayOrScalar(
  expr: FbmslExpr,
  env: Map<string, number | FbmslArrayValue>
): number | FbmslArrayValue | null {
  switch (expr.type) {
    case 'number':
      return expr.value;
    case 'string':
      return null;
    case 'ident': {
      if (expr.name in MATH_CONSTANTS) return MATH_CONSTANTS[expr.name];
      if (env.has(expr.name)) return env.get(expr.name)!;
      return null;
    }
    case 'unary': {
      const val = evalConstArrayOrScalar(expr.operand, env);
      if (val === null) return null;
      if (isArrayValue(val)) {
        if (expr.op === '-') {
          return { dims: [...val.dims] as FbmslArrayValue['dims'], data: val.data.map((v) => -v) };
        }
        return { dims: [...val.dims] as FbmslArrayValue['dims'], data: val.data.map((v) => (v === 0 ? 1 : 0)) };
      }
      return expr.op === '-' ? -val : val === 0 ? 1 : 0;
    }
    case 'binary': {
      const l = evalConstArrayOrScalar(expr.left, env);
      const r = evalConstArrayOrScalar(expr.right, env);
      if (l === null || r === null) return null;
      if (isArrayValue(l) || isArrayValue(r)) {
        return applyArrayBinaryOp(expr.op, l, r);
      }
      switch (expr.op) {
        case '+': return l + r;
        case '-': return l - r;
        case '*': return l * r;
        case '/': return r !== 0 ? l / r : 0;
        case '%': return safeMod(l, r);
        case '^': return safePow(l, r);
        case '<': return l < r ? 1 : 0;
        case '<=': return l <= r ? 1 : 0;
        case '>': return l > r ? 1 : 0;
        case '>=': return l >= r ? 1 : 0;
        case '==': return l === r ? 1 : 0;
        case '!=': return l !== r ? 1 : 0;
        case '&&': return l !== 0 && r !== 0 ? 1 : 0;
        case '||': return l !== 0 || r !== 0 ? 1 : 0;
      }
      return null;
    }
    case 'array': {
      if (expr.elements.length === 0) return null;
      const evaluated = expr.elements.map((el) => evalConstArrayOrScalar(el, env));
      if (evaluated.some((v) => v === null)) return null;
      if (isArrayValue(evaluated[0])) {
        const rows = evaluated.length;
        const firstRow = evaluated[0] as FbmslArrayValue;
        if (firstRow.dims.length !== 1) return null;
        const cols = firstRow.dims[0];
        const flat: number[] = [];
        for (const item of evaluated) {
          if (!isArrayValue(item) || item.dims.length !== 1 || item.dims[0] !== cols) return null;
          flat.push(...item.data);
        }
        return makeArray2D(rows, cols, flat);
      }
      const nums: number[] = [];
      for (const item of evaluated) {
        if (typeof item !== 'number') return null;
        nums.push(item);
      }
      return makeArray1D(nums);
    }
    case 'index': {
      const target = evalConstArrayOrScalar(expr.target, env);
      const idx = evalConstArrayOrScalar(expr.index, env);
      if (!isArrayValue(target) || typeof idx !== 'number') return null;
      const i = Math.floor(idx);
      if (target.dims.length === 1) {
        const clamped = Math.max(0, Math.min(target.dims[0] - 1, i));
        return target.data[clamped] ?? 0;
      }
      const [rows, cols] = target.dims;
      const ri = Math.max(0, Math.min(rows - 1, i));
      return makeArray1D(target.data.slice(ri * cols, (ri + 1) * cols));
    }
    case 'member': {
      const obj = evalConstArrayOrScalar(expr.object, env);
      if (!isArrayValue(obj)) return null;
      if (expr.property === 'len' || expr.property === 'length') return obj.data.length;
      return null;
    }
    case 'call': {
      const args = expr.args.map((a) => evalConstArrayOrScalar(a, env));
      if (args.some((a) => a === null)) return null;
      const num = (i: number) => (typeof args[i] === 'number' ? (args[i] as number) : 0);
      switch (expr.name) {
        case 'k_box': return kBox(args.length > 0 ? num(0) : 3);
        case 'k_gauss': return kGauss(args.length > 0 ? num(0) : 2, args.length > 1 ? num(1) : undefined);
        case 'k_gauss2d': return kGauss2D(args.length > 0 ? num(0) : 1, args.length > 1 ? num(1) : undefined);
        case 'k_motion': return kMotion(args.length > 0 ? num(0) : 5, args.length > 1 ? num(1) : 0);
        case 'k_sobel_x': return kSobelX();
        case 'k_sobel_y': return kSobelY();
        case 'k_laplacian': return kLaplacian();
        case 'k_sharpen': return kSharpen(args.length > 0 ? num(0) : 1);
        case 'k_emboss': return kEmboss();
        case 'norm': return isArrayValue(args[0]) ? normalizeArray(args[0]) : args[0];
        case 'sum': return isArrayValue(args[0]) ? sumArray(args[0]) : num(0);
        case 'mean': return isArrayValue(args[0]) ? meanArray(args[0]) : num(0);
        case 'min_val': return isArrayValue(args[0]) ? minArray(args[0]) : num(0);
        case 'max_val': return isArrayValue(args[0]) ? maxArray(args[0]) : num(0);
        case 'dot': return isArrayValue(args[0]) && isArrayValue(args[1]) ? dotArrays(args[0], args[1]) : 0;
        case 'abs': return isArrayValue(args[0]) ? absArray(args[0]) : Math.abs(num(0));
        case 'transpose': return isArrayValue(args[0]) ? transposeArray(args[0]) : null;
        case 'outer': return isArrayValue(args[0]) && isArrayValue(args[1]) ? outerArray(args[0], args[1]) : null;
        case 'flatten': return isArrayValue(args[0]) ? flattenArray(args[0]) : null;
        case 'rows': return isArrayValue(args[0]) ? arrayRows(args[0]) : 0;
        case 'cols': return isArrayValue(args[0]) ? arrayCols(args[0]) : 0;
        case 'len': return isArrayValue(args[0]) ? arrayLen(args[0]) : 0;
      }
      const std = SCALAR_FUNCTIONS[expr.name];
      if (std && args.every((a) => typeof a === 'number')) {
        return std.fn(...(args as number[]));
      }
      return null;
    }
    default:
      return null;
  }
}

export function inferArrayShape(
  expr: FbmslExpr,
  shapes: Map<string, [number] | [number, number]>
): [number] | [number, number] | null {
  switch (expr.type) {
    case 'ident':
      return shapes.get(expr.name) ?? null;
    case 'array': {
      if (expr.elements.length === 0) return null;
      const firstShape = inferArrayShape(expr.elements[0], shapes);
      if (firstShape && firstShape.length === 1) {
        return [expr.elements.length, firstShape[0]];
      }
      return [expr.elements.length];
    }
    case 'unary':
      return inferArrayShape(expr.operand, shapes);
    case 'binary': {
      const ls = inferArrayShape(expr.left, shapes);
      const rs = inferArrayShape(expr.right, shapes);
      return ls ?? rs;
    }
    case 'index': {
      const ts = inferArrayShape(expr.target, shapes);
      if (ts && ts.length === 2) return [ts[1]];
      return null;
    }
    case 'call': {
      const val = evalConstArrayOrScalar(expr, new Map());
      if (isArrayValue(val)) return val.dims;
      if (expr.name === 'norm' || expr.name === 'abs') {
        return expr.args[0] ? inferArrayShape(expr.args[0], shapes) : null;
      }
      if (expr.name === 'transpose' && expr.args[0]) {
        const s = inferArrayShape(expr.args[0], shapes);
        if (!s) return null;
        return s.length === 1 ? [s[0], 1] : [s[1], s[0]];
      }
      if (expr.name === 'outer' && expr.args.length === 2) {
        const a = inferArrayShape(expr.args[0], shapes);
        const b = inferArrayShape(expr.args[1], shapes);
        if (a && b) return [a.length === 1 ? a[0] : a[0] * a[1], b.length === 1 ? b[0] : b[0] * b[1]];
      }
      if (expr.name === 'flatten' && expr.args[0]) {
        const s = inferArrayShape(expr.args[0], shapes);
        if (!s) return null;
        return [s.length === 1 ? s[0] : s[0] * s[1]];
      }
      if (expr.name === 'k_box') return [3, 3];
      if (expr.name === 'k_gauss') return [5];
      if (expr.name === 'k_gauss2d') return [3, 3];
      if (expr.name === 'k_motion') return [5, 5];
      if (
        expr.name === 'k_sobel_x' ||
        expr.name === 'k_sobel_y' ||
        expr.name === 'k_laplacian' ||
        expr.name === 'k_sharpen' ||
        expr.name === 'k_emboss'
      ) {
        return [3, 3];
      }
      return null;
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Audio Post-Processing DSP Helpers (FIR Convolution, Filters, Echo, Dynamics)
// ---------------------------------------------------------------------------

export function convolveAudioBuffer(input: Float32Array, kernel: number[]): Float32Array {
  const n = input.length;
  const kLen = kernel.length;
  if (n === 0 || kLen === 0) return input.slice();
  const out = new Float32Array(n);
  const half = Math.floor(kLen / 2);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let j = 0; j < kLen; j++) {
      const idx = i + j - half;
      if (idx >= 0 && idx < n) {
        acc += input[idx] * kernel[j];
      }
    }
    out[i] = acc;
  }
  return out;
}

export function lowpassBuffer(input: Float32Array, sampleRate: number, cutoffHz: number): Float32Array {
  const out = new Float32Array(input.length);
  const fc = Math.max(20, Math.min(sampleRate * 0.45, cutoffHz));
  const rc = 1 / (2 * Math.PI * fc);
  const dt = 1 / Math.max(1, sampleRate);
  const alpha = dt / (rc + dt);
  let y = 0;
  for (let i = 0; i < input.length; i++) {
    y += alpha * (input[i] - y);
    out[i] = y;
  }
  return out;
}

export function highpassBuffer(input: Float32Array, sampleRate: number, cutoffHz: number): Float32Array {
  const out = new Float32Array(input.length);
  const fc = Math.max(20, Math.min(sampleRate * 0.45, cutoffHz));
  const rc = 1 / (2 * Math.PI * fc);
  const dt = 1 / Math.max(1, sampleRate);
  const alpha = rc / (rc + dt);
  let y = 0;
  let prevX = 0;
  for (let i = 0; i < input.length; i++) {
    y = alpha * (y + input[i] - prevX);
    prevX = input[i];
    out[i] = y;
  }
  return out;
}

export function bandpassBuffer(input: Float32Array, sampleRate: number, centerHz: number, q = 1.4): Float32Array {
  const out = new Float32Array(input.length);
  const w0 = (2 * Math.PI * Math.max(20, Math.min(sampleRate * 0.45, centerHz))) / Math.max(1, sampleRate);
  const alpha = Math.sin(w0) / (2 * Math.max(0.25, q));
  const b0 = alpha;
  const b1 = 0;
  const b2 = -alpha;
  const a0 = 1 + alpha;
  const a1 = -2 * Math.cos(w0);
  const a2 = 1 - alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x0;
    y2 = y1; y1 = y0;
    out[i] = y0;
  }
  return out;
}

export function delayEchoBuffer(
  input: Float32Array,
  sampleRate: number,
  delaySec: number,
  feedback: number,
  mix = 0.35
): Float32Array {
  const out = new Float32Array(input.length);
  const delaySamples = Math.max(1, Math.min(input.length - 1, Math.round(Math.max(0.005, delaySec) * sampleRate)));
  const fb = Math.max(0, Math.min(0.88, feedback));
  const wet = Math.max(0, Math.min(1, mix));
  const delayBuf = new Float32Array(delaySamples);
  let ptr = 0;
  for (let i = 0; i < input.length; i++) {
    const delayed = delayBuf[ptr];
    delayBuf[ptr] = input[i] + delayed * fb;
    ptr = (ptr + 1) % delaySamples;
    out[i] = input[i] * (1 - wet) + delayed * wet;
  }
  return out;
}

export function saturateSample(x: number, drive = 1.5): number {
  const d = Math.max(0.1, drive);
  const norm = Math.tanh(d);
  return norm > 1e-6 ? Math.tanh(x * d) / norm : x;
}

export function limiterSample(x: number, ceiling = 0.92): number {
  const c = Math.max(0.05, Math.min(1, ceiling));
  if (Math.abs(x) <= c) return x;
  return Math.sign(x) * (c + (1 - c) * Math.tanh((Math.abs(x) - c) / Math.max(0.05, 1 - c)));
}

export interface StereoAudioBuffer {
  left: Float32Array;
  right: Float32Array;
}

/** Parse tempo-synced delay division strings (e.g. "1/4", "1/8d", "1/8t", "1/16") into beats. */
export function parseSyncDivisionBeats(division: string): number {
  const d = String(division || '1/8d').trim().toLowerCase();
  const table: Record<string, number> = {
    '1/1': 4,
    '1/2': 2,
    '1/2d': 3,
    '1/2t': 4 / 3,
    '1/4': 1,
    '1/4d': 1.5,
    '1/4t': 2 / 3,
    '1/8': 0.5,
    '1/8d': 0.75,
    '1/8t': 1 / 3,
    '1/16': 0.25,
    '1/16d': 0.375,
    '1/16t': 1 / 6,
    '1/32': 0.125,
  };
  return table[d] ?? 0.75;
}

/** Loop-wrapped circular feedback delay so wet tails cross the seam cleanly with zero click. */
export function delayWrapBuffer(
  input: Float32Array,
  sampleRate: number,
  delaySec: number,
  feedback = 0.42,
  mix = 0.35
): Float32Array {
  const n = input.length;
  if (n <= 1) return input.slice();
  const out = new Float32Array(n);
  const d = Math.max(1, Math.min(n - 1, Math.round(Math.max(0.005, delaySec) * sampleRate)));
  const fb = Math.max(0, Math.min(0.88, feedback));
  const wet = Math.max(0, Math.min(1, mix));
  const acc = new Float32Array(n);
  // Pre-warm one circular pass so feedback tails wrap seamlessly into t = 0
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      const prevIdx = (i - d + n) % n;
      const delayed = pass === 0 ? 0 : acc[prevIdx];
      acc[i] = input[i] + delayed * fb;
    }
  }
  for (let i = 0; i < n; i++) {
    const delayed = acc[(i - d + n) % n];
    out[i] = input[i] * (1 - wet) + delayed * wet;
  }
  return out;
}

/** Tempo-synced feedback delay (optionally loop-wrapped). */
export function delaySyncBuffer(
  input: Float32Array,
  sampleRate: number,
  division: string,
  bpm = 120,
  feedback = 0.42,
  mix = 0.35,
  wrap = true
): Float32Array {
  const safeBpm = Math.max(30, Math.min(300, bpm));
  const delaySec = (60 / safeBpm) * parseSyncDivisionBeats(division);
  return wrap
    ? delayWrapBuffer(input, sampleRate, delaySec, feedback, mix)
    : delayEchoBuffer(input, sampleRate, delaySec, feedback, mix);
}

/** True stereo ping-pong feedback delay bouncing between L and R channels. */
export function pingPongStereo(
  leftIn: Float32Array,
  rightIn: Float32Array,
  sampleRate: number,
  delaySec = 0.25,
  feedback = 0.48,
  mix = 0.36,
  wrap = true
): StereoAudioBuffer {
  const n = Math.min(leftIn.length, rightIn.length);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  if (n <= 1) {
    left.set(leftIn.subarray(0, n));
    right.set(rightIn.subarray(0, n));
    return { left, right };
  }
  const d = Math.max(1, Math.min(n - 1, Math.round(Math.max(0.005, delaySec) * sampleRate)));
  const fb = Math.max(0, Math.min(0.88, feedback));
  const wet = Math.max(0, Math.min(1, mix));
  const tapL = new Float32Array(n);
  const tapR = new Float32Array(n);
  if (wrap) {
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) {
        const pi = (i - d + n) % n;
        const dL = pass === 0 ? 0 : tapL[pi];
        const dR = pass === 0 ? 0 : tapR[pi];
        tapL[i] = leftIn[i] + dR * fb;
        tapR[i] = rightIn[i] + dL * fb;
      }
    }
    for (let i = 0; i < n; i++) {
      const pi = (i - d + n) % n;
      left[i] = leftIn[i] * (1 - wet) + tapL[pi] * wet;
      right[i] = rightIn[i] * (1 - wet) + tapR[pi] * wet;
    }
  } else {
    const bufL = new Float32Array(d);
    const bufR = new Float32Array(d);
    let ptr = 0;
    for (let i = 0; i < n; i++) {
      const dL = bufL[ptr];
      const dR = bufR[ptr];
      bufL[ptr] = leftIn[i] + dR * fb;
      bufR[ptr] = rightIn[i] + dL * fb;
      ptr = (ptr + 1) % d;
      left[i] = leftIn[i] * (1 - wet) + dL * wet;
      right[i] = rightIn[i] * (1 - wet) + dR * wet;
    }
  }
  return { left, right };
}

/** Schroeder/Freeverb-inspired algorithmic stereo reverb (4 damped combs + 2 allpasses, optional wrap). */
export function reverbStereo(
  leftIn: Float32Array,
  rightIn: Float32Array,
  sampleRate: number,
  roomSize = 0.72,
  damping = 0.35,
  mix = 0.28,
  wrap = true
): StereoAudioBuffer {
  const n = Math.min(leftIn.length, rightIn.length);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  if (n <= 1) {
    left.set(leftIn.subarray(0, n));
    right.set(rightIn.subarray(0, n));
    return { left, right };
  }
  const scale = sampleRate / 44100;
  const combBase = [1116, 1188, 1277, 1356];
  const apBase = [556, 441];
  const fb = Math.max(0.2, Math.min(0.92, 0.45 + Math.max(0, Math.min(1, roomSize)) * 0.44));
  const damp = Math.max(0.05, Math.min(0.9, damping));
  const wet = Math.max(0, Math.min(1, mix));

  const processChannel = (src: Float32Array, spread: number): Float32Array => {
    const combLen = combBase.map((c) => Math.max(8, Math.round((c + spread) * scale)));
    const combs = combLen.map((len) => new Float32Array(len));
    const combIdx = combLen.map(() => 0);
    const combLp = combLen.map(() => 0);
    const apLen = apBase.map((a) => Math.max(8, Math.round((a + spread) * scale)));
    const aps = apLen.map((len) => new Float32Array(len));
    const apIdx = apLen.map(() => 0);
    const out = new Float32Array(n);

    // Optional warm-up pass using tail of buffer so reverb wraps seamlessly across the loop boundary
    const warmSamples = wrap ? Math.min(n, Math.round(sampleRate * 0.45)) : 0;
    const total = n + warmSamples;
    for (let k = 0; k < total; k++) {
      const idx = wrap ? (n - warmSamples + k + n) % n : k;
      const x = src[idx] * 0.25;
      let y = 0;
      for (let c = 0; c < combs.length; c++) {
        const buf = combs[c];
        const p = combIdx[c];
        const dOut = buf[p];
        combLp[c] = dOut * (1 - damp) + combLp[c] * damp;
        buf[p] = x + combLp[c] * fb;
        combIdx[c] = (p + 1) % buf.length;
        y += dOut;
      }
      for (let a = 0; a < aps.length; a++) {
        const buf = aps[a];
        const p = apIdx[a];
        const dOut = buf[p];
        const v = y + dOut * 0.5;
        buf[p] = v;
        y = dOut - v * 0.5;
        apIdx[a] = (p + 1) % buf.length;
      }
      if (k >= warmSamples) {
        const outIdx = k - warmSamples;
        out[outIdx] = src[outIdx] * (1 - wet) + y * wet * 1.45;
      }
    }
    return out;
  };

  left.set(processChannel(leftIn, 0));
  right.set(processChannel(rightIn, 23));
  return { left, right };
}

/** Lush stereo chorus via modulated fractional-delay lines. */
export function chorusStereo(
  leftIn: Float32Array,
  rightIn: Float32Array,
  sampleRate: number,
  rateHz = 0.85,
  depthMs = 4.5,
  mix = 0.42
): StereoAudioBuffer {
  const n = Math.min(leftIn.length, rightIn.length);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const maxDelay = Math.max(8, Math.ceil(((20 + Math.max(0.5, depthMs)) / 1000) * sampleRate));
  const bufL = new Float32Array(maxDelay);
  const bufR = new Float32Array(maxDelay);
  const baseSamples = (14 / 1000) * sampleRate;
  const depthSamples = (Math.max(0.2, Math.min(12, depthMs)) / 1000) * sampleRate;
  const w = (2 * Math.PI * Math.max(0.05, Math.min(8, rateHz))) / Math.max(1, sampleRate);
  const wet = Math.max(0, Math.min(1, mix));
  let ptr = 0;

  const sampleFrac = (buf: Float32Array, p: number, delay: number): number => {
    const readPos = p - delay + buf.length;
    const i0 = Math.floor(readPos) % buf.length;
    const i1 = (i0 + 1) % buf.length;
    const f = readPos - Math.floor(readPos);
    return buf[i0] + (buf[i1] - buf[i0]) * f;
  };

  for (let i = 0; i < n; i++) {
    bufL[ptr] = leftIn[i];
    bufR[ptr] = rightIn[i];
    const lfoL = 0.5 + 0.5 * Math.sin(w * i);
    const lfoR = 0.5 + 0.5 * Math.sin(w * i + Math.PI * 0.5);
    const dL = sampleFrac(bufL, ptr, Math.min(maxDelay - 2, baseSamples + depthSamples * lfoL));
    const dR = sampleFrac(bufR, ptr, Math.min(maxDelay - 2, baseSamples + depthSamples * lfoR));
    left[i] = leftIn[i] * (1 - wet) + dL * wet;
    right[i] = rightIn[i] * (1 - wet) + dR * wet;
    ptr = (ptr + 1) % maxDelay;
  }
  return { left, right };
}

/** Modulated short comb flanger with feedback. */
export function flangerBuffer(
  input: Float32Array,
  sampleRate: number,
  rateHz = 0.35,
  depthMs = 2.8,
  feedback = 0.45,
  mix = 0.45
): Float32Array {
  const n = input.length;
  const out = new Float32Array(n);
  const maxDelay = Math.max(8, Math.ceil(((depthMs + 4) / 1000) * sampleRate));
  const buf = new Float32Array(maxDelay);
  const w = (2 * Math.PI * Math.max(0.05, Math.min(6, rateHz))) / Math.max(1, sampleRate);
  const fb = Math.max(-0.85, Math.min(0.85, feedback));
  const wet = Math.max(0, Math.min(1, mix));
  const minS = (0.5 / 1000) * sampleRate;
  const depS = (Math.max(0.2, Math.min(8, depthMs)) / 1000) * sampleRate;
  let ptr = 0;

  for (let i = 0; i < n; i++) {
    const delay = Math.min(maxDelay - 2, minS + depS * (0.5 + 0.5 * Math.sin(w * i)));
    const readPos = ptr - delay + maxDelay;
    const i0 = Math.floor(readPos) % maxDelay;
    const i1 = (i0 + 1) % maxDelay;
    const frac = readPos - Math.floor(readPos);
    const delayed = buf[i0] + (buf[i1] - buf[i0]) * frac;
    buf[ptr] = input[i] + delayed * fb;
    out[i] = input[i] * (1 - wet) + delayed * wet;
    ptr = (ptr + 1) % maxDelay;
  }
  return out;
}

/** 4-stage cascaded allpass phaser with LFO frequency sweep. */
export function phaserBuffer(
  input: Float32Array,
  sampleRate: number,
  rateHz = 0.45,
  feedback = 0.5,
  mix = 0.48
): Float32Array {
  const n = input.length;
  const out = new Float32Array(n);
  const w = (2 * Math.PI * Math.max(0.05, Math.min(8, rateHz))) / Math.max(1, sampleRate);
  const fb = Math.max(-0.85, Math.min(0.85, feedback));
  const wet = Math.max(0, Math.min(1, mix));
  const s = [0, 0, 0, 0];
  let prev = 0;

  for (let i = 0; i < n; i++) {
    const lfo = 0.5 + 0.5 * Math.sin(w * i);
    const fc = 280 + lfo * 2400;
    const tanW = Math.tan((Math.PI * Math.min(sampleRate * 0.4, fc)) / Math.max(1, sampleRate));
    const a = (tanW - 1) / (tanW + 1);
    let x = input[i] + prev * fb;
    for (let st = 0; st < 4; st++) {
      const y = a * x + s[st];
      s[st] = x - a * y;
      x = y;
    }
    prev = x;
    out[i] = input[i] * (1 - wet) + x * wet;
  }
  return out;
}

/** Tempo-synced rhythmic sidechain ducking compressor. */
export function sidechainBuffer(
  input: Float32Array,
  sampleRate: number,
  bpm = 128,
  depth = 0.65,
  releaseMs = 220
): Float32Array {
  const n = input.length;
  const out = new Float32Array(n);
  const beatSec = 60 / Math.max(30, Math.min(300, bpm));
  const relSec = Math.max(0.02, Math.min(1.5, releaseMs / 1000));
  const d = Math.max(0, Math.min(0.95, depth));
  const invSr = 1 / Math.max(1, sampleRate);
  for (let i = 0; i < n; i++) {
    const bt = (i * invSr) % beatSec;
    const atk = bt < 0.008 ? bt / 0.008 : 1;
    const duck = Math.exp(-bt / relSec) * atk;
    out[i] = input[i] * (1 - d * duck);
  }
  return out;
}

/** Mid/Side stereo width processor (0 = mono, 1 = unchanged, >1 = wider). */
export function stereoWidthPair(
  leftIn: Float32Array,
  rightIn: Float32Array,
  width = 1.35
): StereoAudioBuffer {
  const n = Math.min(leftIn.length, rightIn.length);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const w = Math.max(0, Math.min(2.5, width));
  for (let i = 0; i < n; i++) {
    const mid = 0.5 * (leftIn[i] + rightIn[i]);
    const side = 0.5 * (leftIn[i] - rightIn[i]) * w;
    left[i] = mid + side;
    right[i] = mid - side;
  }
  return { left, right };
}

/** 4-pole resonant Moog/303-inspired ladder lowpass filter with optional LFO cutoff modulation. */
export function ladderLpBuffer(
  input: Float32Array,
  sampleRate: number,
  cutoffHz = 900,
  resonance = 0.55,
  modHz = 0,
  modDepth = 0
): Float32Array {
  const n = input.length;
  const out = new Float32Array(n);
  const res = Math.max(0, Math.min(0.98, resonance)) * 3.85;
  const wMod = (2 * Math.PI * Math.max(0, modHz)) / Math.max(1, sampleRate);
  const maxFc = sampleRate * 0.42;
  let s1 = 0, s2 = 0, s3 = 0, s4 = 0;

  for (let i = 0; i < n; i++) {
    const mod = modHz > 0 && modDepth > 0 ? Math.pow(2, Math.sin(wMod * i) * modDepth) : 1;
    const fc = Math.max(30, Math.min(maxFc, cutoffHz * mod));
    const f = Math.min(0.9, 1 - Math.exp((-2 * Math.PI * fc) / Math.max(1, sampleRate)));
    const x = Math.tanh(input[i] - res * s4);
    s1 += f * (x - s1);
    s2 += f * (s1 - s2);
    s3 += f * (s2 - s3);
    s4 += f * (s3 - s4);
    out[i] = s4;
  }
  return out;
}

/** Resonant state-variable lowpass filter (with optional LFO cutoff sweep). */
export function svfLpBuffer(
  input: Float32Array,
  sampleRate: number,
  cutoffHz = 1600,
  q = 2.0,
  modHz = 0,
  modDepth = 0
): Float32Array {
  const n = input.length;
  const out = new Float32Array(n);
  const damp = 1 / Math.max(0.5, Math.min(12, q));
  const wMod = (2 * Math.PI * Math.max(0, modHz)) / Math.max(1, sampleRate);
  const maxFc = sampleRate * 0.36;
  let low = 0;
  let band = 0;

  for (let i = 0; i < n; i++) {
    const mod = modHz > 0 && modDepth > 0 ? Math.pow(2, Math.sin(wMod * i) * modDepth) : 1;
    const fc = Math.max(30, Math.min(maxFc, cutoffHz * mod));
    const f = Math.min(0.95, 2 * Math.sin((Math.PI * fc) / Math.max(1, sampleRate)));
    low += f * band;
    const high = input[i] - low - damp * band;
    band += f * high;
    // Clamp runaway in extreme resonance
    if (!Number.isFinite(low) || Math.abs(low) > 8) { low = 0; band = 0; }
    out[i] = Math.tanh(low);
  }
  return out;
}

/** Smooth equal-power loop seam crossfade blending the tail of a buffer cleanly into its start. */
export function applySeamCrossfade(
  input: Float32Array,
  sampleRate: number,
  fadeMs = 18
): Float32Array {
  const n = input.length;
  if (n < 16) return input.slice();
  const out = input.slice();
  const fadeSamples = Math.max(4, Math.min(Math.floor(n / 4), Math.round((Math.max(1, fadeMs) / 1000) * sampleRate)));
  const seam = (input[0] + input[n - 1]) * 0.5;
  const dHead = seam - input[0];
  const dTail = seam - input[n - 1];
  for (let i = 0; i < fadeSamples; i++) {
    const p = i / (fadeSamples - 1);
    const wTail = 0.5 - 0.5 * Math.cos(Math.PI * p); // 0 at start of tail fade -> 1 at n-1
    const wHead = 0.5 + 0.5 * Math.cos(Math.PI * p); // 1 at 0 -> 0 at end of head fade
    out[n - fadeSamples + i] = input[n - fadeSamples + i] + dTail * wTail;
    out[i] = input[i] + dHead * wHead;
  }
  return out;
}

/** Locate the nearest sample index where the waveform crosses zero for click-free loop editing. */
export function findZeroCrossingOffset(
  input: Float32Array,
  targetIdx: number,
  windowSamples = 256
): number {
  const n = input.length;
  if (n <= 1) return 0;
  const center = Math.max(0, Math.min(n - 1, Math.round(targetIdx)));
  const maxW = Math.max(1, Math.min(n - 1, Math.round(windowSamples)));
  for (let d = 0; d <= maxW; d++) {
    const fwd = center + d;
    if (fwd > 0 && fwd < n) {
      if ((input[fwd - 1] <= 0 && input[fwd] >= 0) || (input[fwd - 1] >= 0 && input[fwd] <= 0)) {
        return fwd;
      }
    }
    const bwd = center - d;
    if (bwd > 0 && bwd < n) {
      if ((input[bwd - 1] <= 0 && input[bwd] >= 0) || (input[bwd - 1] >= 0 && input[bwd] <= 0)) {
        return bwd;
      }
    }
  }
  return center;
}

/** Clean 3-band crossover split (Bass / Mid / High) for universal audio stem export. */
export function splitThreeBands(
  input: Float32Array,
  sampleRate: number,
  lowHz = 220,
  highHz = 2600
): { low: Float32Array; mid: Float32Array; high: Float32Array } {
  const low = lowpassBuffer(lowpassBuffer(input, sampleRate, lowHz), sampleRate, lowHz);
  const notLow = new Float32Array(input.length);
  for (let i = 0; i < input.length; i++) notLow[i] = input[i] - low[i];
  const mid = lowpassBuffer(lowpassBuffer(notLow, sampleRate, highHz), sampleRate, highHz);
  const high = new Float32Array(input.length);
  for (let i = 0; i < input.length; i++) high[i] = notLow[i] - mid[i];
  return { low, mid, high };
}

