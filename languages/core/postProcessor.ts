import {
  applyArrayBinaryOp,
  applySeamCrossfade,
  chorusStereo,
  convolveAudioBuffer,
  delayEchoBuffer,
  delaySyncBuffer,
  delayWrapBuffer,
  evalConstArrayOrScalar,
  flangerBuffer,
  highpassBuffer,
  isArrayValue,
  kBox,
  kEmboss,
  kGauss,
  kGauss2D,
  kLaplacian,
  kMotion,
  kSharpen,
  kSobelX,
  kSobelY,
  ladderLpBuffer,
  limiterSample,
  lowpassBuffer,
  bandpassBuffer,
  maxArray,
  meanArray,
  minArray,
  normalizeArray,
  outerArray,
  phaserBuffer,
  pingPongStereo,
  reverbStereo,
  saturateSample,
  sidechainBuffer,
  stereoWidthPair,
  sumArray,
  svfLpBuffer,
  transposeArray,
  flattenArray,
  arrayCols,
  arrayLen,
  arrayRows,
  dotArrays,
  absArray,
  POST_AUDIO_FUNCS,
  POST_VISUAL_FUNCS,
  type FbmslArrayValue,
  type StereoAudioBuffer,
} from './arrayMath';
import { resolveAsciiCellSizePx, sampleAsciiCoverage, setAudioWaveGlyphRamp } from './asciiMask';
import { ColorSpaceRegistry, defaultColorSpaceRegistry } from './colorSpaces';
import {
  bokehBuffer,
  causticsField,
  dispersionBuffer,
  fresnelSchlick,
  halftoneCmykBuffer,
  refractBuffer,
  spectrumRgb,
  thinFilmRgb,
} from './optics';
import { MATH_CONSTANTS, SCALAR_FUNCTIONS, safeMod, safePow } from './stdlib';
import type { FbmslExpr, FbmslOperation, FbmslPostStage, FbmslProgram } from './types';

function clamp01(v: number): number {
  if (!(v > 0)) return 0;
  if (v >= 1) return 1;
  return v;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function rgbLuma(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export interface PostClassification {
  hasPost: boolean;
  hasVisualPost: boolean;
  hasAudioPost: boolean;
  maskNames: string[];
  stages: Array<{
    name: string;
    domain: 'visual' | 'audio' | 'both';
    channels: string[];
    hasMask: boolean;
    maskMode: 'blend' | 'isolate';
  }>;
}

const AUDIO_IDENT_HINTS = new Set(['sig', 'audio_in', 'audio', 'sound']);
const VISUAL_IDENT_HINTS = new Set(['in', 'src', 'orig', 'prev', 'x', 'y', 'u', 'v', 'r', 'theta', 'R', 'G', 'B', 'A', 'H', 'S', 'L', 'V', 'Y', 'U', 'C', 'M', 'K']);

function exprUsesSet(expr: FbmslExpr, fnSet: Set<string>, identSet?: Set<string>): boolean {
  switch (expr.type) {
    case 'call':
      if (fnSet.has(expr.name)) return true;
      return expr.args.some((a) => exprUsesSet(a, fnSet, identSet));
    case 'ident':
      return identSet ? identSet.has(expr.name) : false;
    case 'unary':
      return exprUsesSet(expr.operand, fnSet, identSet);
    case 'binary':
      return exprUsesSet(expr.left, fnSet, identSet) || exprUsesSet(expr.right, fnSet, identSet);
    case 'ternary':
      return (
        exprUsesSet(expr.condition, fnSet, identSet) ||
        exprUsesSet(expr.consequent, fnSet, identSet) ||
        exprUsesSet(expr.alternate, fnSet, identSet)
      );
    case 'array':
      return expr.elements.some((e) => exprUsesSet(e, fnSet, identSet));
    case 'index':
      return exprUsesSet(expr.target, fnSet, identSet) || exprUsesSet(expr.index, fnSet, identSet);
    case 'member':
      return exprUsesSet(expr.object, fnSet, identSet);
    case 'compose':
      return expr.steps.some((s) => exprUsesSet(s.expr, fnSet, identSet));
    default:
      return false;
  }
}

function opsUseSet(ops: FbmslOperation[], fnSet: Set<string>, identSet?: Set<string>): boolean {
  for (const op of ops) {
    if (op.kind === 'break' || op.kind === 'continue') continue;
    if (op.kind === 'if') {
      if (op.branches?.some((b) => exprUsesSet(b.condition, fnSet, identSet) || opsUseSet(b.body, fnSet, identSet))) return true;
      if (op.elseBody && opsUseSet(op.elseBody, fnSet, identSet)) return true;
    } else if (op.kind === 'for') {
      if (op.loop && (exprUsesSet(op.loop.start, fnSet, identSet) || exprUsesSet(op.loop.end, fnSet, identSet))) return true;
      if (op.body && opsUseSet(op.body, fnSet, identSet)) return true;
    } else {
      if (exprUsesSet(op.expr, fnSet, identSet)) return true;
      if (op.kind === 'output' && identSet?.has('sig')) {
        if (op.expr.type === 'call' && (op.expr.name === 'rgb' || op.expr.name === 'rgba')) continue;
      }
    }
  }
  return false;
}

function isAudioStage(item: FbmslPostStage, programMode: FbmslProgram['render']['mode']): boolean {
  if (item.kind === 'kernel' || item.kind === 'mask') return false;
  const ops = item.kind === 'stage' ? item.operations ?? [] : item.op ? [item.op] : [];
  if (opsUseSet(ops, POST_AUDIO_FUNCS, AUDIO_IDENT_HINTS)) return true;
  if (programMode === 'audio') return !opsUseSet(ops, POST_VISUAL_FUNCS);
  return false;
}

function isVisualStage(item: FbmslPostStage, programMode: FbmslProgram['render']['mode']): boolean {
  if (item.kind === 'kernel' || item.kind === 'mask') return false;
  const ops = item.kind === 'stage' ? item.operations ?? [] : item.op ? [item.op] : [];
  if (opsUseSet(ops, POST_VISUAL_FUNCS)) return true;
  if (opsUseSet(ops, POST_AUDIO_FUNCS, new Set(['sig', 'audio_in']))) {
    return false;
  }
  if (programMode === 'audio') return false;
  if (item.channels && item.channels.length > 0) return true;
  if (opsUseSet(ops, new Set(['rgb', 'rgba', 'gray', 'hsl', 'hsv', 'yuv', 'cmyk', 'hex']), VISUAL_IDENT_HINTS)) return true;
  return programMode === 'visual' || programMode === 'av';
}

export function classifyPostBlock(program: FbmslProgram): PostClassification {
  const maskNames: string[] = [];
  for (const m of program.process.masks ?? []) {
    if (!maskNames.includes(m.name)) maskNames.push(m.name);
  }
  const items = program.post?.present ? program.post.items : [];
  const stages: PostClassification['stages'] = [];
  let hasVisualPost = false;
  let hasAudioPost = false;

  for (const item of items) {
    if (item.kind === 'mask' && item.mask) {
      if (!maskNames.includes(item.mask.name)) maskNames.push(item.mask.name);
      continue;
    }
    if (item.kind === 'kernel') continue;
    const isAud = isAudioStage(item, program.render.mode);
    const isVis = isVisualStage(item, program.render.mode);
    if (isAud) hasAudioPost = true;
    if (isVis) hasVisualPost = true;
    if (item.kind === 'stage') {
      stages.push({
        name: item.name || 'stage',
        domain: isAud && isVis ? 'both' : isAud ? 'audio' : 'visual',
        channels: item.channels ? [...item.channels] : [],
        hasMask: Boolean(item.maskExpr),
        maskMode: item.maskMode ?? 'blend',
      });
    } else if (item.op) {
      stages.push({
        name: item.op.kind === 'output' ? 'out' : item.op.target || 'step',
        domain: isAud && isVis ? 'both' : isAud ? 'audio' : 'visual',
        channels: [],
        hasMask: false,
        maskMode: 'blend',
      });
    }
  }

  return {
    hasPost: items.length > 0 && (hasVisualPost || hasAudioPost),
    hasVisualPost,
    hasAudioPost,
    maskNames,
    stages,
  };
}

// ---------------------------------------------------------------------------
// Image Buffer Convolution & Spatial Filtering (Float32 RGBA)
// ---------------------------------------------------------------------------

type EdgeMode = 'clamp' | 'wrap' | 'mirror' | 'zero';

function sampleCoord(coord: number, size: number, mode: EdgeMode): number {
  if (coord >= 0 && coord < size) return coord;
  if (mode === 'zero') return -1;
  if (mode === 'wrap') {
    const m = coord % size;
    return m < 0 ? m + size : m;
  }
  if (mode === 'mirror') {
    let c = coord;
    if (c < 0) c = -c - 1;
    const period = Math.max(1, size * 2);
    c = c % period;
    return c >= size ? period - 1 - c : c;
  }
  return coord < 0 ? 0 : size - 1;
}

function convolve1DBuffer(
  src: Float32Array,
  width: number,
  height: number,
  kernel: number[],
  axis: 'x' | 'y',
  edgeMode: EdgeMode
): Float32Array {
  const out = new Float32Array(width * height * 4);
  const half = Math.floor(kernel.length / 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sr = 0, sg = 0, sb = 0, sa = 0;
      for (let k = 0; k < kernel.length; k++) {
        const off = k - half;
        const kw = kernel[k];
        if (kw === 0) continue;
        const sx = axis === 'x' ? sampleCoord(x + off, width, edgeMode) : x;
        const sy = axis === 'y' ? sampleCoord(y + off, height, edgeMode) : y;
        if (sx < 0 || sy < 0) continue;
        const idx = (sy * width + sx) * 4;
        sr += src[idx] * kw;
        sg += src[idx + 1] * kw;
        sb += src[idx + 2] * kw;
        sa += src[idx + 3] * kw;
      }
      const oIdx = (y * width + x) * 4;
      out[oIdx] = sr;
      out[oIdx + 1] = sg;
      out[oIdx + 2] = sb;
      out[oIdx + 3] = sa > 0 ? clamp01(sa) : src[oIdx + 3];
    }
  }
  return out;
}

export function convolveRgbaBuffer(
  src: Float32Array,
  width: number,
  height: number,
  kernel: FbmslArrayValue,
  edgeMode: EdgeMode = 'clamp'
): Float32Array {
  if (kernel.dims.length === 1) {
    // Separable 1D kernel: H pass then V pass (O(2k) instead of O(k^2))
    const h = convolve1DBuffer(src, width, height, kernel.data, 'x', edgeMode);
    return convolve1DBuffer(h, width, height, kernel.data, 'y', edgeMode);
  }
  const [rows, cols] = kernel.dims;
  const halfR = Math.floor(rows / 2);
  const halfC = Math.floor(cols / 2);
  const out = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sr = 0, sg = 0, sb = 0;
      for (let ky = 0; ky < rows; ky++) {
        const sy = sampleCoord(y + ky - halfR, height, edgeMode);
        if (sy < 0) continue;
        for (let kx = 0; kx < cols; kx++) {
          const kw = kernel.data[ky * cols + kx];
          if (kw === 0) continue;
          const sx = sampleCoord(x + kx - halfC, width, edgeMode);
          if (sx < 0) continue;
          const idx = (sy * width + sx) * 4;
          sr += src[idx] * kw;
          sg += src[idx + 1] * kw;
          sb += src[idx + 2] * kw;
        }
      }
      const oIdx = (y * width + x) * 4;
      out[oIdx] = sr;
      out[oIdx + 1] = sg;
      out[oIdx + 2] = sb;
      out[oIdx + 3] = src[oIdx + 3];
    }
  }
  return out;
}

export function computeEdgeMagBuffer(
  src: Float32Array,
  width: number,
  height: number
): Float32Array {
  const out = new Float32Array(width * height);
  const sxK = kSobelX().data;
  const syK = kSobelY().data;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let gx = 0, gy = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const sy = sampleCoord(y + ky, height, 'clamp');
        for (let kx = -1; kx <= 1; kx++) {
          const sx = sampleCoord(x + kx, width, 'clamp');
          const idx = (sy * width + sx) * 4;
          const lum = rgbLuma(src[idx], src[idx + 1], src[idx + 2]);
          const ki = (ky + 1) * 3 + (kx + 1);
          gx += lum * sxK[ki];
          gy += lum * syK[ki];
        }
      }
      out[y * width + x] = clamp01(Math.sqrt(gx * gx + gy * gy));
    }
  }
  return out;
}

const BAYER_4X4 = [
  0 / 16, 8 / 16, 2 / 16, 10 / 16,
  12 / 16, 4 / 16, 14 / 16, 6 / 16,
  3 / 16, 11 / 16, 1 / 16, 9 / 16,
  15 / 16, 7 / 16, 13 / 16, 5 / 16,
];

function morph1DBuffer(
  src: Float32Array,
  width: number,
  height: number,
  radius: number,
  axis: 'x' | 'y',
  op: 'max' | 'min'
): Float32Array {
  const out = new Float32Array(width * height * 4);
  const r = Math.max(1, Math.min(8, Math.round(radius)));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let br = op === 'max' ? -Infinity : Infinity;
      let bg = br;
      let bb = br;
      for (let d = -r; d <= r; d++) {
        const sx = axis === 'x' ? sampleCoord(x + d, width, 'clamp') : x;
        const sy = axis === 'y' ? sampleCoord(y + d, height, 'clamp') : y;
        const idx = (sy * width + sx) * 4;
        if (op === 'max') {
          if (src[idx] > br) br = src[idx];
          if (src[idx + 1] > bg) bg = src[idx + 1];
          if (src[idx + 2] > bb) bb = src[idx + 2];
        } else {
          if (src[idx] < br) br = src[idx];
          if (src[idx + 1] < bg) bg = src[idx + 1];
          if (src[idx + 2] < bb) bb = src[idx + 2];
        }
      }
      const oIdx = (y * width + x) * 4;
      out[oIdx] = br;
      out[oIdx + 1] = bg;
      out[oIdx + 2] = bb;
      out[oIdx + 3] = src[oIdx + 3];
    }
  }
  return out;
}

export function morphRgbaBuffer(
  src: Float32Array,
  width: number,
  height: number,
  radius: number,
  op: 'max' | 'min'
): Float32Array {
  // Separable H then V pass gives exact square structuring element max/min
  const h = morph1DBuffer(src, width, height, radius, 'x', op);
  return morph1DBuffer(h, width, height, radius, 'y', op);
}

export function medianRgbaBuffer(
  src: Float32Array,
  width: number,
  height: number,
  radius: number
): Float32Array {
  const r = Math.max(1, Math.min(2, Math.round(radius)));
  const out = new Float32Array(width * height * 4);
  const winSize = (r * 2 + 1) * (r * 2 + 1);
  const rs = new Float32Array(winSize);
  const gs = new Float32Array(winSize);
  const bs = new Float32Array(winSize);
  const mid = Math.floor(winSize / 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let n = 0;
      for (let ky = -r; ky <= r; ky++) {
        const sy = sampleCoord(y + ky, height, 'clamp');
        for (let kx = -r; kx <= r; kx++) {
          const sx = sampleCoord(x + kx, width, 'clamp');
          const idx = (sy * width + sx) * 4;
          rs[n] = src[idx];
          gs[n] = src[idx + 1];
          bs[n] = src[idx + 2];
          n++;
        }
      }
      rs.sort();
      gs.sort();
      bs.sort();
      const oIdx = (y * width + x) * 4;
      out[oIdx] = rs[mid];
      out[oIdx + 1] = gs[mid];
      out[oIdx + 2] = bs[mid];
      out[oIdx + 3] = src[oIdx + 3];
    }
  }
  return out;
}

export function bilateralRgbaBuffer(
  src: Float32Array,
  width: number,
  height: number,
  radius: number,
  sigmaSpace: number,
  sigmaColor: number
): Float32Array {
  const r = Math.max(1, Math.min(4, Math.round(radius)));
  const inv2s = 1 / Math.max(1e-4, 2 * sigmaSpace * sigmaSpace);
  const inv2c = 1 / Math.max(1e-4, 2 * sigmaColor * sigmaColor);
  const out = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cIdx = (y * width + x) * 4;
      const cr = src[cIdx];
      const cg = src[cIdx + 1];
      const cb = src[cIdx + 2];
      let sr = 0, sg = 0, sb = 0, wSum = 0;
      for (let ky = -r; ky <= r; ky++) {
        const sy = sampleCoord(y + ky, height, 'clamp');
        for (let kx = -r; kx <= r; kx++) {
          const sx = sampleCoord(x + kx, width, 'clamp');
          const idx = (sy * width + sx) * 4;
          const dr = src[idx] - cr;
          const dg = src[idx + 1] - cg;
          const db = src[idx + 2] - cb;
          const w = Math.exp(-(kx * kx + ky * ky) * inv2s - (dr * dr + dg * dg + db * db) * inv2c);
          sr += src[idx] * w;
          sg += src[idx + 1] * w;
          sb += src[idx + 2] * w;
          wSum += w;
        }
      }
      const invW = wSum > 1e-6 ? 1 / wSum : 1;
      out[cIdx] = sr * invW;
      out[cIdx + 1] = sg * invW;
      out[cIdx + 2] = sb * invW;
      out[cIdx + 3] = src[cIdx + 3];
    }
  }
  return out;
}

function sampleRgbaBilinear(src: Float32Array, width: number, height: number, fx: number, fy: number, ch: number): number {
  const cx = Math.max(0, Math.min(width - 1, fx));
  const cy = Math.max(0, Math.min(height - 1, fy));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const tx = cx - x0;
  const ty = cy - y0;
  const v00 = src[(y0 * width + x0) * 4 + ch];
  const v10 = src[(y0 * width + x1) * 4 + ch];
  const v01 = src[(y1 * width + x0) * 4 + ch];
  const v11 = src[(y1 * width + x1) * 4 + ch];
  const top = v00 + (v10 - v00) * tx;
  const bot = v01 + (v11 - v01) * tx;
  return top + (bot - top) * ty;
}


// ---------------------------------------------------------------------------
// RGB <-> Color-Space Conversion for Channel Targeting
// ---------------------------------------------------------------------------

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) * 0.5;
  const d = max - min;
  if (d < 1e-6) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const s = max < 1e-6 ? 0 : d / max;
  let h = 0;
  if (d >= 1e-6) {
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, max];
}

function rgbToYuv(r: number, g: number, b: number): [number, number, number] {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const u = (b - y) * 0.493;
  const v = (r - y) * 0.877;
  return [y, u, v];
}

function rgbToCmyk(r: number, g: number, b: number): [number, number, number, number] {
  const k = 1 - Math.max(r, g, b);
  if (k >= 0.9999) return [0, 0, 0, 1];
  return [
    (1 - r - k) / (1 - k),
    (1 - g - k) / (1 - k),
    (1 - b - k) / (1 - k),
    k,
  ];
}

function rgbToColorSpace(cs: string, r: number, g: number, b: number, a: number): number[] {
  switch (cs) {
    case 'HSL': return rgbToHsl(r, g, b);
    case 'HSV': return rgbToHsv(r, g, b);
    case 'YUV': return rgbToYuv(r, g, b);
    case 'CMYK': return rgbToCmyk(r, g, b);
    case 'GRAY': return [rgbLuma(r, g, b)];
    case 'RGBA': return [r, g, b, a];
    default: return [r, g, b];
  }
}

// ---------------------------------------------------------------------------
// Generic Post Expression Evaluator (Supports Scalar, RGB Vec, & Array/Kernel)
// ---------------------------------------------------------------------------

type PostVal = number | [number, number, number, number] | FbmslArrayValue | string;

function isVec4(v: PostVal): v is [number, number, number, number] {
  return Array.isArray(v);
}

function toScalar(v: PostVal): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (isVec4(v)) return rgbLuma(v[0], v[1], v[2]);
  if (isArrayValue(v)) return v.data[0] ?? 0;
  return 0;
}

function toVec4(v: PostVal, fallbackA = 1): [number, number, number, number] {
  if (isVec4(v)) return v;
  if (typeof v === 'number') {
    const n = Number.isFinite(v) ? v : 0;
    return [n, n, n, fallbackA];
  }
  if (isArrayValue(v)) {
    return [v.data[0] ?? 0, v.data[1] ?? v.data[0] ?? 0, v.data[2] ?? v.data[0] ?? 0, fallbackA];
  }
  return [0, 0, 0, fallbackA];
}

interface PostEvalCtx {
  vars: Map<string, PostVal>;
  masks: Map<string, Float32Array>;
  kernels: Map<string, FbmslArrayValue>;
  prevBuf: Float32Array;
  origBuf: Float32Array;
  width: number;
  height: number;
  px: number;
  py: number;
  u: number;
  v: number;
  x: number;
  y: number;
  t: number;
  frame: number;
  edgeCache: Map<string, Float32Array>;
  convCache: Map<string, Float32Array>;
  csId: string;
  registry: ColorSpaceRegistry;
  hasAudio?: boolean;
  audioSample?: number;
  audioIdx?: number;
  sampleRate?: number;
  duration?: number;
  /** True when evaluating scalar audio sample */
  isAudio?: boolean;
  audioPrevBuf?: Float32Array;
  /** Optional explicit user functions from process block */
  fnMap: Map<string, { params: string[]; body: FbmslExpr }>;
  /** Tracks last output RGB or scalar */
  outVec?: [number, number, number, number];
  outScalar?: number;
  hasOut?: boolean;
}

function getCacheKey(prefix: string, args: unknown[]): string {
  return `${prefix}:${JSON.stringify(args)}`;
}

function sampleBufPixel(buf: Float32Array, width: number, height: number, px: number, py: number): [number, number, number, number] {
  const x = clamp(Math.round(px), 0, width - 1);
  const y = clamp(Math.round(py), 0, height - 1);
  const idx = (y * width + x) * 4;
  return [buf[idx], buf[idx + 1], buf[idx + 2], buf[idx + 3]];
}

function evalEdgeMode(val: PostVal | undefined): EdgeMode {
  if (typeof val === 'string') {
    const s = val.toLowerCase();
    if (s === 'wrap' || s === 'mirror' || s === 'zero' || s === 'clamp') return s;
  }
  return 'clamp';
}

function resolveBufferFromArg(argExpr: FbmslExpr | undefined, ctx: PostEvalCtx): Float32Array {
  if (argExpr?.type === 'ident' && (argExpr.name === 'orig' || argExpr.name === 'src')) {
    return ctx.origBuf;
  }
  return ctx.prevBuf;
}

function evalPostExpr(expr: FbmslExpr, ctx: PostEvalCtx, depth = 0): PostVal {
  if (depth > 48) return 0;
  switch (expr.type) {
    case 'number':
      return expr.value;
    case 'string':
      return expr.value;
    case 'ident': {
      if (expr.name in MATH_CONSTANTS) return MATH_CONSTANTS[expr.name];
      if (expr.name === 'in' || expr.name === 'prev' || expr.name === 'out') {
        if (ctx.isAudio) return ctx.audioSample ?? 0;
        if (expr.name === 'out' && ctx.outVec) return ctx.outVec;
        return sampleBufPixel(ctx.prevBuf, ctx.width, ctx.height, ctx.px, ctx.py);
      }
      if (expr.name === 'orig' || expr.name === 'src') {
        if (ctx.isAudio) return ctx.audioSample ?? 0;
        return sampleBufPixel(ctx.origBuf, ctx.width, ctx.height, ctx.px, ctx.py);
      }
      if (expr.name === 'sig' || expr.name === 'audio_in') {
        return ctx.audioSample ?? 0;
      }
      if (ctx.masks.has(expr.name)) {
        const m = ctx.masks.get(expr.name)!;
        if (ctx.isAudio) return m[Math.min(m.length - 1, Math.max(0, ctx.audioIdx ?? 0))] ?? 0;
        return m[ctx.py * ctx.width + ctx.px] ?? 0;
      }
      if (ctx.kernels.has(expr.name)) return ctx.kernels.get(expr.name)!;
      if (ctx.vars.has(expr.name)) return ctx.vars.get(expr.name)!;
      switch (expr.name) {
        case 'x': return ctx.x;
        case 'y': return ctx.y;
        case 'u': return ctx.u;
        case 'v': return ctx.v;
        case 'r': return Math.hypot(ctx.x, ctx.y);
        case 'theta': return Math.atan2(ctx.y, ctx.x);
        case 't':
        case 'time': return ctx.t;
        case 'frame': return ctx.frame;
        case 'i': return ctx.audioIdx ?? 0;
        case 'sr': return ctx.sampleRate ?? 44100;
        case 'dur': return ctx.duration ?? 1;
        default: return 0;
      }
    }
    case 'unary': {
      const val = evalPostExpr(expr.operand, ctx, depth + 1);
      if (isArrayValue(val)) {
        return {
          dims: [...val.dims] as FbmslArrayValue['dims'],
          data: val.data.map((n) => (expr.op === '-' ? -n : n === 0 ? 1 : 0)),
        };
      }
      if (isVec4(val)) {
        if (expr.op === '-') return [-val[0], -val[1], -val[2], val[3]];
        return [val[0] === 0 ? 1 : 0, val[1] === 0 ? 1 : 0, val[2] === 0 ? 1 : 0, val[3]];
      }
      const s = toScalar(val);
      return expr.op === '-' ? -s : s === 0 ? 1 : 0;
    }
    case 'binary': {
      const l = evalPostExpr(expr.left, ctx, depth + 1);
      const r = evalPostExpr(expr.right, ctx, depth + 1);
      if (isArrayValue(l) || isArrayValue(r)) {
        const res = applyArrayBinaryOp(
          expr.op,
          isArrayValue(l) ? l : toScalar(l),
          isArrayValue(r) ? r : toScalar(r)
        );
        return res ?? 0;
      }
      if (isVec4(l) || isVec4(r)) {
        const lv = toVec4(l);
        const rv = toVec4(r);
        const apply = (a: number, b: number): number => {
          switch (expr.op) {
            case '+': return a + b;
            case '-': return a - b;
            case '*': return a * b;
            case '/': return b !== 0 ? a / b : 0;
            case '%': return safeMod(a, b);
            case '^': return safePow(a, b);
            default: return a;
          }
        };
        return [apply(lv[0], rv[0]), apply(lv[1], rv[1]), apply(lv[2], rv[2]), isVec4(l) ? lv[3] : rv[3]];
      }
      const a = toScalar(l);
      const b = toScalar(r);
      switch (expr.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': return b !== 0 ? a / b : 0;
        case '%': return safeMod(a, b);
        case '^': return safePow(a, b);
        case '<': return a < b ? 1 : 0;
        case '<=': return a <= b ? 1 : 0;
        case '>': return a > b ? 1 : 0;
        case '>=': return a >= b ? 1 : 0;
        case '==': return a === b ? 1 : 0;
        case '!=': return a !== b ? 1 : 0;
        case '&&': return a !== 0 && b !== 0 ? 1 : 0;
        case '||': return a !== 0 || b !== 0 ? 1 : 0;
        default: return 0;
      }
    }
    case 'ternary': {
      const c = toScalar(evalPostExpr(expr.condition, ctx, depth + 1));
      return c !== 0
        ? evalPostExpr(expr.consequent, ctx, depth + 1)
        : evalPostExpr(expr.alternate, ctx, depth + 1);
    }
    case 'array': {
      if (expr.elements.length === 0) return 0;
      const items = expr.elements.map((e) => evalPostExpr(e, ctx, depth + 1));
      if (isArrayValue(items[0])) {
        const rows = items.length;
        const cols = (items[0] as FbmslArrayValue).data.length;
        const data: number[] = [];
        for (const it of items) {
          if (isArrayValue(it)) data.push(...it.data);
        }
        return { dims: [rows, cols], data };
      }
      return { dims: [items.length], data: items.map(toScalar) };
    }
    case 'index': {
      const target = evalPostExpr(expr.target, ctx, depth + 1);
      const idx = Math.floor(toScalar(evalPostExpr(expr.index, ctx, depth + 1)));
      if (isArrayValue(target)) {
        if (target.dims.length === 1) {
          return target.data[clamp(idx, 0, target.dims[0] - 1)] ?? 0;
        }
        const [rows, cols] = target.dims;
        const ri = clamp(idx, 0, rows - 1);
        return { dims: [cols], data: target.data.slice(ri * cols, (ri + 1) * cols) };
      }
      if (isVec4(target)) return target[clamp(idx, 0, 3)];
      return 0;
    }
    case 'member': {
      const obj = evalPostExpr(expr.object, ctx, depth + 1);
      if (isArrayValue(obj)) {
        if (expr.property === 'len' || expr.property === 'length') return obj.data.length;
        return obj.data[0] ?? 0;
      }
      const v = toVec4(obj);
      const prop = expr.property;
      if (prop === 'len' || prop === 'length') return Math.hypot(v[0], v[1], v[2]);
      const swizVal = (ch: string): number =>
        ch === 'r' || ch === 'x' ? v[0] : ch === 'g' || ch === 'y' ? v[1] : ch === 'b' || ch === 'z' ? v[2] : ch === 'a' || ch === 'w' ? v[3] : v[0];
      if (/^[xyzwrgba]{1,4}$/.test(prop)) {
        if (prop.length === 1) return swizVal(prop[0]);
        return [
          swizVal(prop[0]),
          swizVal(prop[1] ?? prop[0]),
          prop.length >= 3 ? swizVal(prop[2]) : 0,
          prop.length >= 4 ? swizVal(prop[3]) : v[3],
        ];
      }
      return v[0];
    }
    case 'compose': {
      let acc = toScalar(evalPostExpr(expr.steps[0].expr, ctx, depth + 1));
      for (let i = 1; i < expr.steps.length; i++) {
        const rhs = toScalar(evalPostExpr(expr.steps[i].expr, ctx, depth + 1));
        switch (expr.steps[i].op) {
          case '+': acc += rhs; break;
          case '-': acc -= rhs; break;
          case '*': acc *= rhs; break;
          case '/': acc = rhs !== 0 ? acc / rhs : 0; break;
          case '%': acc = safeMod(acc, rhs); break;
          case '^': acc = safePow(acc, rhs); break;
        }
      }
      return acc;
    }
    case 'call': {
      const name = expr.name;
      // Built-in kernel generators
      const args = expr.args.map((a) => evalPostExpr(a, ctx, depth + 1));
      const num = (i: number, fb = 0) => (args[i] !== undefined ? toScalar(args[i]) : fb);
      switch (name) {
        case 'k_box': return kBox(num(0, 3));
        case 'k_gauss': return kGauss(num(0, 2), args.length > 1 ? num(1) : undefined);
        case 'k_gauss2d': return kGauss2D(num(0, 1), args.length > 1 ? num(1) : undefined);
        case 'k_motion': return kMotion(num(0, 5), num(1, 0));
        case 'k_sobel_x': return kSobelX();
        case 'k_sobel_y': return kSobelY();
        case 'k_laplacian': return kLaplacian();
        case 'k_sharpen': return kSharpen(num(0, 1));
        case 'k_emboss': return kEmboss();
        case 'norm': return isArrayValue(args[0]) ? normalizeArray(args[0]) : num(0);
        case 'sum': return isArrayValue(args[0]) ? sumArray(args[0]) : num(0);
        case 'mean': return isArrayValue(args[0]) ? meanArray(args[0]) : num(0);
        case 'min_val': return isArrayValue(args[0]) ? minArray(args[0]) : num(0);
        case 'max_val': return isArrayValue(args[0]) ? maxArray(args[0]) : num(0);
        case 'dot': return isArrayValue(args[0]) && isArrayValue(args[1]) ? dotArrays(args[0], args[1]) : num(0) * num(1);
        case 'transpose': return isArrayValue(args[0]) ? transposeArray(args[0]) : 0;
        case 'outer': return isArrayValue(args[0]) && isArrayValue(args[1]) ? outerArray(args[0], args[1]) : 0;
        case 'flatten': return isArrayValue(args[0]) ? flattenArray(args[0]) : 0;
        case 'rows': return isArrayValue(args[0]) ? arrayRows(args[0]) : 0;
        case 'cols': return isArrayValue(args[0]) ? arrayCols(args[0]) : 0;
        case 'len': return isArrayValue(args[0]) ? arrayLen(args[0]) : 0;
        case 'abs':
          if (isArrayValue(args[0])) return absArray(args[0]);
          if (isVec4(args[0])) return [Math.abs(args[0][0]), Math.abs(args[0][1]), Math.abs(args[0][2]), args[0][3]];
          return Math.abs(num(0));
        case 'luma': {
          if (args.length >= 3) return rgbLuma(num(0), num(1), num(2));
          const v = toVec4(args[0] ?? sampleBufPixel(ctx.prevBuf, ctx.width, ctx.height, ctx.px, ctx.py));
          return rgbLuma(v[0], v[1], v[2]);
        }
        case 'rgb': return [num(0), num(1), num(2), 1];
        case 'rgba':
        case 'vec4': return [num(0), num(1), num(2), num(3, 1)];
        case 'gray': {
          const g = num(0);
          return [g, g, g, 1];
        }
        case 'spectrum': {
          const c = spectrumRgb(num(0, 550));
          return [c[0], c[1], c[2], 1];
        }
        case 'thin_film': {
          const c = thinFilmRgb(num(0, 300), num(1, 1), num(2, 1.38));
          return [c[0], c[1], c[2], 1];
        }
        case 'fresnel': return fresnelSchlick(num(0, 0.5), num(1, 0.04));
        case 'caustics': return causticsField(num(0, ctx.x), num(1, ctx.y), num(2, ctx.t), num(3, 2));
        case 'hsv':
        case 'hsl':
        case 'yuv':
        case 'cmyk':
        case 'hex': {
          const spec = ctx.registry.get(name.toUpperCase());
          if (spec) return spec.toRgba(args.map((a) => toScalar(a)));
          return [num(0), num(1), num(2), 1];
        }
        case 'mix':
        case 'lerp': {
          const a = args[0] ?? 0;
          const b = args[1] ?? 0;
          const k = num(2, 0.5);
          if (isVec4(a) || isVec4(b)) {
            const va = toVec4(a);
            const vb = toVec4(b);
            return [va[0] + (vb[0] - va[0]) * k, va[1] + (vb[1] - va[1]) * k, va[2] + (vb[2] - va[2]) * k, va[3] + (vb[3] - va[3]) * k];
          }
          const sa = toScalar(a);
          const sb = toScalar(b);
          return sa + (sb - sa) * k;
        }
        case 'clamp': {
          const v = args[0] ?? 0;
          const lo = num(1, 0);
          const hi = num(2, 1);
          if (isVec4(v)) return [clamp(v[0], lo, hi), clamp(v[1], lo, hi), clamp(v[2], lo, hi), v[3]];
          return clamp(toScalar(v), lo, hi);
        }
        case 'max': {
          const a = args[0] ?? 0;
          const b = args[1] ?? 0;
          if (isVec4(a) || isVec4(b)) {
            const va = toVec4(a);
            const vb = toVec4(b);
            return [Math.max(va[0], vb[0]), Math.max(va[1], vb[1]), Math.max(va[2], vb[2]), Math.max(va[3], vb[3])];
          }
          return Math.max(toScalar(a), toScalar(b));
        }
        case 'min': {
          const a = args[0] ?? 0;
          const b = args[1] ?? 0;
          if (isVec4(a) || isVec4(b)) {
            const va = toVec4(a);
            const vb = toVec4(b);
            return [Math.min(va[0], vb[0]), Math.min(va[1], vb[1]), Math.min(va[2], vb[2]), Math.min(va[3], vb[3])];
          }
          return Math.min(toScalar(a), toScalar(b));
        }
        case 'pow': {
          const a = args[0] ?? 0;
          const b = num(1, 1);
          if (isVec4(a)) return [safePow(a[0], b), safePow(a[1], b), safePow(a[2], b), a[3]];
          return safePow(toScalar(a), b);
        }
        case 'saturate': return saturateSample(num(0), args.length > 1 ? num(1) : 1.5);
        case 'limiter': return limiterSample(num(0), args.length > 1 ? num(1) : 0.92);
        case 'blur': {
          if (ctx.isAudio) return ctx.audioSample ?? 0;
          const srcBuf = resolveBufferFromArg(expr.args[0], ctx);
          const isOrig = srcBuf === ctx.origBuf;
          const rad = Math.max(1, Math.min(12, Math.round(num(1, 2))));
          const sigma = args.length > 2 ? num(2) : Math.max(0.6, rad * 0.55);
          const key = getCacheKey('blur', [isOrig ? 'o' : 'p', rad, Number(sigma.toFixed(3))]);
          let cached = ctx.convCache.get(key);
          if (!cached) {
            cached = convolveRgbaBuffer(srcBuf, ctx.width, ctx.height, kGauss(rad, sigma), 'clamp');
            ctx.convCache.set(key, cached);
          }
          return sampleBufPixel(cached, ctx.width, ctx.height, ctx.px, ctx.py);
        }
        case 'motion_blur': {
          if (ctx.isAudio) return ctx.audioSample ?? 0;
          const srcBuf = resolveBufferFromArg(expr.args[0], ctx);
          const isOrig = srcBuf === ctx.origBuf;
          const len = Math.max(3, Math.min(21, Math.round(num(1, 5))));
          const ang = num(2, 0);
          const key = getCacheKey('mblur', [isOrig ? 'o' : 'p', len, Number(ang.toFixed(3))]);
          let cached = ctx.convCache.get(key);
          if (!cached) {
            cached = convolveRgbaBuffer(srcBuf, ctx.width, ctx.height, kMotion(len, ang), 'clamp');
            ctx.convCache.set(key, cached);
          }
          return sampleBufPixel(cached, ctx.width, ctx.height, ctx.px, ctx.py);
        }
        case 'dilate':
        case 'erode': {
          if (ctx.isAudio) return ctx.audioSample ?? 0;
          const srcBuf = resolveBufferFromArg(expr.args[0], ctx);
          const isOrig = srcBuf === ctx.origBuf;
          const rad = Math.max(1, Math.min(8, Math.round(num(1, 1))));
          const mode = name === 'dilate' ? 'max' : 'min';
          const key = getCacheKey(name, [isOrig ? 'o' : 'p', rad]);
          let cached = ctx.convCache.get(key);
          if (!cached) {
            cached = morphRgbaBuffer(srcBuf, ctx.width, ctx.height, rad, mode);
            ctx.convCache.set(key, cached);
          }
          return sampleBufPixel(cached, ctx.width, ctx.height, ctx.px, ctx.py);
        }
        case 'median': {
          if (ctx.isAudio) return ctx.audioSample ?? 0;
          const srcBuf = resolveBufferFromArg(expr.args[0], ctx);
          const isOrig = srcBuf === ctx.origBuf;
          const rad = Math.max(1, Math.min(2, Math.round(num(1, 1))));
          const key = getCacheKey('median', [isOrig ? 'o' : 'p', rad]);
          let cached = ctx.convCache.get(key);
          if (!cached) {
            cached = medianRgbaBuffer(srcBuf, ctx.width, ctx.height, rad);
            ctx.convCache.set(key, cached);
          }
          return sampleBufPixel(cached, ctx.width, ctx.height, ctx.px, ctx.py);
        }
        case 'bilateral': {
          if (ctx.isAudio) return ctx.audioSample ?? 0;
          const srcBuf = resolveBufferFromArg(expr.args[0], ctx);
          const isOrig = srcBuf === ctx.origBuf;
          const rad = Math.max(1, Math.min(4, Math.round(num(1, 2))));
          const sigSpace = args.length > 2 ? Math.max(0.25, num(2, rad * 0.8 + 0.5)) : rad * 0.8 + 0.5;
          const sigColor = args.length > 3 ? Math.max(0.02, num(3, 0.18)) : 0.18;
          const key = getCacheKey('bilat', [isOrig ? 'o' : 'p', rad, Number(sigSpace.toFixed(2)), Number(sigColor.toFixed(3))]);
          let cached = ctx.convCache.get(key);
          if (!cached) {
            cached = bilateralRgbaBuffer(srcBuf, ctx.width, ctx.height, rad, sigSpace, sigColor);
            ctx.convCache.set(key, cached);
          }
          return sampleBufPixel(cached, ctx.width, ctx.height, ctx.px, ctx.py);
        }
        case 'chroma_ab': {
          if (ctx.isAudio) return ctx.audioSample ?? 0;
          const srcBuf = resolveBufferFromArg(expr.args[0], ctx);
          const amount = num(1, 0.005);
          const ang = num(2, 0);
          const minDim = Math.min(ctx.width, ctx.height);
          const dx = Math.cos(ang) * amount * minDim;
          const dy = Math.sin(ang) * amount * minDim;
          const rVal = sampleRgbaBilinear(srcBuf, ctx.width, ctx.height, ctx.px + dx, ctx.py - dy, 0);
          const gVal = sampleRgbaBilinear(srcBuf, ctx.width, ctx.height, ctx.px, ctx.py, 1);
          const bVal = sampleRgbaBilinear(srcBuf, ctx.width, ctx.height, ctx.px - dx, ctx.py + dy, 2);
          const aVal = sampleRgbaBilinear(srcBuf, ctx.width, ctx.height, ctx.px, ctx.py, 3);
          return [rVal, gVal, bVal, aVal];
        }
        case 'dispersion': {
          if (ctx.isAudio) return ctx.audioSample ?? 0;
          const srcBuf = resolveBufferFromArg(expr.args[0], ctx);
          const isOrig = srcBuf === ctx.origBuf;
          const amount = num(1, 0.008);
          const ang = num(2, 0);
          const key = getCacheKey('disp', [isOrig ? 'o' : 'p', Number(amount.toFixed(4)), Number(ang.toFixed(3))]);
          let cached = ctx.convCache.get(key);
          if (!cached) {
            cached = dispersionBuffer(srcBuf, ctx.width, ctx.height, amount, ang);
            ctx.convCache.set(key, cached);
          }
          return sampleBufPixel(cached, ctx.width, ctx.height, ctx.px, ctx.py);
        }
        case 'refract_post': {
          if (ctx.isAudio) return ctx.audioSample ?? 0;
          const srcBuf = resolveBufferFromArg(expr.args[0], ctx);
          const heightBuf = resolveBufferFromArg(expr.args[1], ctx);
          const strength = num(2, 0.03);
          const key = getCacheKey('refract', [srcBuf === ctx.origBuf ? 'o' : 'p', heightBuf === ctx.origBuf ? 'o' : 'p', Number(strength.toFixed(4))]);
          let cached = ctx.convCache.get(key);
          if (!cached) {
            cached = refractBuffer(srcBuf, heightBuf, ctx.width, ctx.height, strength);
            ctx.convCache.set(key, cached);
          }
          return sampleBufPixel(cached, ctx.width, ctx.height, ctx.px, ctx.py);
        }
        case 'bokeh': {
          if (ctx.isAudio) return ctx.audioSample ?? 0;
          const srcBuf = resolveBufferFromArg(expr.args[0], ctx);
          const isOrig = srcBuf === ctx.origBuf;
          const rad = Math.max(1, Math.min(10, Math.round(num(1, 4))));
          const blades = Math.max(3, Math.min(12, Math.round(num(2, 6))));
          const key = getCacheKey('bokeh', [isOrig ? 'o' : 'p', rad, blades]);
          let cached = ctx.convCache.get(key);
          if (!cached) {
            cached = bokehBuffer(srcBuf, ctx.width, ctx.height, rad, blades);
            ctx.convCache.set(key, cached);
          }
          return sampleBufPixel(cached, ctx.width, ctx.height, ctx.px, ctx.py);
        }
        case 'halftone_cmyk': {
          if (ctx.isAudio) return ctx.audioSample ?? 0;
          const srcBuf = resolveBufferFromArg(expr.args[0], ctx);
          const isOrig = srcBuf === ctx.origBuf;
          const cell = Math.max(2, Math.min(64, num(1, 8)));
          const angle = num(2, 0);
          const key = getCacheKey('cmyk_ht', [isOrig ? 'o' : 'p', Number(cell.toFixed(2)), Number(angle.toFixed(2))]);
          let cached = ctx.convCache.get(key);
          if (!cached) {
            cached = halftoneCmykBuffer(srcBuf, ctx.width, ctx.height, cell, angle);
            ctx.convCache.set(key, cached);
          }
          return sampleBufPixel(cached, ctx.width, ctx.height, ctx.px, ctx.py);
        }
        case 'dither': {
          const col = toVec4(args[0] ?? 0, 1);
          const levels = Math.max(2, Math.min(64, num(1, 4)));
          const strength = clamp01(args.length > 2 ? num(2, 1) : 1);
          const threshold = BAYER_4X4[(ctx.py & 3) * 4 + (ctx.px & 3)] - 0.5;
          const q = (v: number) => {
            const d = Math.floor(clamp01(v + threshold / levels) * levels) / levels;
            return v + (d - v) * strength;
          };
          return [q(col[0]), q(col[1]), q(col[2]), col[3]];
        }
        case 'blue_dither': {
          const col = toVec4(args[0] ?? 0, 1);
          const levels = Math.max(2, Math.min(64, num(1, 4)));
          const strength = clamp01(args.length > 2 ? num(2, 1) : 1);
          // Interleaved gradient noise (deterministic high-frequency blue-noise spectrum)
          const raw = 52.9829189 * (((0.06711056 * ctx.px + 0.00583715 * ctx.py) % 1 + 1) % 1);
          const bn = ((raw % 1) + 1) % 1 - 0.5;
          const q = (v: number) => {
            const d = Math.floor(clamp01(v + bn / levels) * levels) / levels;
            return v + (d - v) * strength;
          };
          return [q(col[0]), q(col[1]), q(col[2]), col[3]];
        }
        case 'grad_map':
        case 'lut': {
          const src = args[0] ?? 0;
          const lum = clamp01(isVec4(src) ? rgbLuma(src[0], src[1], src[2]) : toScalar(src));
          const c0 = toVec4(args[1] ?? [0, 0, 0, 1], 1);
          const c1 = toVec4(args[2] ?? [1, 1, 1, 1], 1);
          const stops: [number, number, number, number][] = [c0, c1];
          if (args.length > 3) stops.push(toVec4(args[3], 1));
          if (args.length > 4) stops.push(toVec4(args[4], 1));
          const scaled = lum * (stops.length - 1);
          const i0 = Math.min(stops.length - 2, Math.floor(scaled));
          const f = scaled - i0;
          const a = stops[i0];
          const b = stops[i0 + 1];
          return [
            a[0] + (b[0] - a[0]) * f,
            a[1] + (b[1] - a[1]) * f,
            a[2] + (b[2] - a[2]) * f,
            a[3] + (b[3] - a[3]) * f,
          ];
        }
        case 'convolve':
        case 'convolve_x':
        case 'convolve_y':
        case 'convolve_luma': {
          if (ctx.isAudio) return ctx.audioSample ?? 0;
          const srcBuf = resolveBufferFromArg(expr.args[0], ctx);
          const isOrig = srcBuf === ctx.origBuf;
          const kArg = args[1];
          const edge = evalEdgeMode(args[2]);
          const kernel: FbmslArrayValue = isArrayValue(kArg) ? kArg : kGauss(1);
          const key = getCacheKey(name, [isOrig ? 'o' : 'p', kernel.dims, kernel.data.map((d) => Number(d.toFixed(4))), edge]);
          let cached = ctx.convCache.get(key);
          if (!cached) {
            if (name === 'convolve_x') {
              cached = convolve1DBuffer(srcBuf, ctx.width, ctx.height, kernel.data, 'x', edge);
            } else if (name === 'convolve_y') {
              cached = convolve1DBuffer(srcBuf, ctx.width, ctx.height, kernel.data, 'y', edge);
            } else {
              cached = convolveRgbaBuffer(srcBuf, ctx.width, ctx.height, kernel, edge);
            }
            ctx.convCache.set(key, cached);
          }
          const pxCol = sampleBufPixel(cached, ctx.width, ctx.height, ctx.px, ctx.py);
          return name === 'convolve_luma' ? rgbLuma(pxCol[0], pxCol[1], pxCol[2]) : pxCol;
        }
        case 'edge_mag': {
          if (ctx.isAudio) return 0;
          const srcBuf = resolveBufferFromArg(expr.args[0], ctx);
          const key = srcBuf === ctx.origBuf ? 'edge:o' : 'edge:p';
          let cached = ctx.edgeCache.get(key);
          if (!cached) {
            cached = computeEdgeMagBuffer(srcBuf, ctx.width, ctx.height);
            ctx.edgeCache.set(key, cached);
          }
          return cached[ctx.py * ctx.width + ctx.px] ?? 0;
        }
        case 'ascii_mask': {
          // ascii_mask(rampOrLiteral, value, size?, invert?)
          // size in (0, 1) scales relative to min(width, height); size >= 1 is literal pixels (2..256)
          const ramp = typeof args[0] === 'string' ? args[0] : 'minimal';
          const value = num(1, 0);
          const cellSize = resolveAsciiCellSizePx(num(2, 8), ctx.width, ctx.height);
          const invert = args.length > 3 ? num(3, 0) !== 0 : false;
          const fx = ((ctx.px % cellSize) + cellSize) % cellSize / cellSize;
          const fy = ((ctx.py % cellSize) + cellSize) % cellSize / cellSize;
          return sampleAsciiCoverage(ramp, value, fx, fy, invert);
        }
        case 'ascii_mask_at': {
          // ascii_mask_at(rampOrLiteral, value, size, u, v, invert?)
          // size in (0, 1) scales relative to min(width, height); size >= 1 is literal pixels (2..256)
          const ramp = typeof args[0] === 'string' ? args[0] : 'minimal';
          const value = num(1, 0);
          const cellSize = resolveAsciiCellSizePx(num(2, 8), ctx.width, ctx.height);
          const au = num(3, ctx.u);
          const av = num(4, ctx.v);
          const invert = args.length > 5 ? num(5, 0) !== 0 : false;
          const fx = ((au * ctx.width) % cellSize + cellSize) % cellSize / cellSize;
          const fy = ((av * ctx.height) % cellSize + cellSize) % cellSize / cellSize;
          return sampleAsciiCoverage(ramp, value, fx, fy, invert);
        }
      }

      const userFn = ctx.fnMap.get(name);
      if (userFn) {
        const saved = new Map<string, PostVal | undefined>();
        userFn.params.forEach((p, idx) => {
          saved.set(p, ctx.vars.get(p));
          ctx.vars.set(p, args[idx] ?? 0);
        });
        const res = evalPostExpr(userFn.body, ctx, depth + 1);
        saved.forEach((val, key) => {
          if (val === undefined) ctx.vars.delete(key);
          else ctx.vars.set(key, val);
        });
        return res;
      }

      const std = SCALAR_FUNCTIONS[name];
      if (std) {
        const numericArgs = args.map((a) => toScalar(a));
        const res = std.fn(...numericArgs);
        return Number.isFinite(res) ? res : 0;
      }
      return 0;
    }
  }
}

function runPostOpsForPixel(ops: FbmslOperation[], ctx: PostEvalCtx): void {
  for (const op of ops) {
    if (op.kind === 'break' || op.kind === 'continue') return;
    if (op.kind === 'if' && op.branches) {
      let ran = false;
      for (const br of op.branches) {
        if (toScalar(evalPostExpr(br.condition, ctx)) !== 0) {
          runPostOpsForPixel(br.body, ctx);
          ran = true;
          break;
        }
      }
      if (!ran && op.elseBody) runPostOpsForPixel(op.elseBody, ctx);
      continue;
    }
    if (op.kind === 'mask' && op.target) {
      ctx.vars.set(op.target, clamp01(toScalar(evalPostExpr(op.expr, ctx))));
      continue;
    }
    if (op.kind === 'kernel' && op.target) {
      const kVal = evalPostExpr(op.expr, ctx);
      if (isArrayValue(kVal)) ctx.kernels.set(op.target, kVal);
      continue;
    }
    const val = evalPostExpr(op.expr, ctx);
    if (op.kind === 'output') {
      ctx.hasOut = true;
      if (isVec4(val)) {
        ctx.outVec = [val[0], val[1], val[2], val[3]];
      } else {
        const s = toScalar(val);
        ctx.outScalar = s;
        ctx.outVec = [s, s, s, 1];
      }
    } else if (op.target) {
      if (isArrayValue(val)) {
        ctx.kernels.set(op.target, val);
      } else {
        ctx.vars.set(op.target, val);
        if (op.target === 'out') {
          ctx.hasOut = true;
          if (isVec4(val)) ctx.outVec = [val[0], val[1], val[2], val[3]];
          else {
            const s = toScalar(val);
            ctx.outScalar = s;
            ctx.outVec = [s, s, s, 1];
          }
        }
      }
    }
  }
}

export interface VisualPostParams {
  program: FbmslProgram;
  width: number;
  height: number;
  t: number;
  frame: number;
  params: Record<string, number>;
  /** Initial float RGBA buffer produced by `process` block (length = width * height * 4) */
  processRgba: Float32Array;
  /** Shared mask planes evaluated from `process.masks` */
  processMasks: Map<string, Float32Array>;
  registry?: ColorSpaceRegistry;
}

export function runVisualPostPipeline(input: VisualPostParams): Float32Array {
  const { program, width, height, t, frame, params, processRgba, processMasks } = input;
  const items = program.post?.present ? program.post.items : [];
  if (items.length === 0) return processRgba;

  const registry = input.registry ?? defaultColorSpaceRegistry;
  const csId = program.init.identity.colorSpace;
  const csSpec = registry.get(csId) ?? registry.get('RGB')!;
  const id = program.init.identity;

  const origBuf = processRgba;
  let prevBuf = processRgba.slice();

  const masks = new Map<string, Float32Array>(processMasks);
  const kernels = new Map<string, FbmslArrayValue>();
  const constEnv = new Map<string, number | FbmslArrayValue>();
  for (const [k, v] of Object.entries(params)) constEnv.set(k, v);
  for (const p of program.init.params) {
    if (!constEnv.has(p.name)) constEnv.set(p.name, p.defaultValue);
  }
  for (const v of program.init.variables) {
    const ev = evalConstArrayOrScalar(v.expr, constEnv);
    if (ev !== null) constEnv.set(v.name, ev);
  }

  const fnMap = new Map<string, { params: string[]; body: FbmslExpr }>();
  for (const fn of program.process.functions) {
    fnMap.set(fn.name, { params: fn.params, body: fn.body });
  }

  const invW = width > 1 ? 1 / (width - 1) : 1;
  const invH = height > 1 ? 1 / (height - 1) : 1;
  const scaleX = width >= height ? width / Math.max(1, height) : 1;
  const scaleY = height > width ? height / Math.max(1, width) : 1;

  const evalMaskPlane = (maskExpr: FbmslExpr): Float32Array => {
    const plane = new Float32Array(width * height);
    const edgeCache = new Map<string, Float32Array>();
    const convCache = new Map<string, Float32Array>();
    const vars = new Map<string, PostVal>();
    for (const [k, v] of constEnv) vars.set(k, v);
    const ctx: PostEvalCtx = {
      vars,
      masks,
      kernels,
      prevBuf,
      origBuf,
      width,
      height,
      px: 0,
      py: 0,
      u: 0,
      v: 0,
      x: 0,
      y: 0,
      t,
      frame,
      edgeCache,
      convCache,
      csId,
      registry,
      fnMap,
    };
    for (let py = 0; py < height; py++) {
      const v = py * invH;
      const y = (1 - 2 * v) * scaleY + id.yOffset;
      for (let px = 0; px < width; px++) {
        const u = px * invW;
        const x = (2 * u - 1) * scaleX + id.xOffset;
        ctx.px = px;
        ctx.py = py;
        ctx.u = u;
        ctx.v = v;
        ctx.x = x;
        ctx.y = y;
        plane[py * width + px] = clamp01(toScalar(evalPostExpr(maskExpr, ctx)));
      }
    }
    return plane;
  };

  for (const item of items) {
    if (item.kind === 'kernel' && item.kernel) {
      const ev = evalConstArrayOrScalar(item.kernel.expr, constEnv);
      if (isArrayValue(ev)) {
        kernels.set(item.kernel.name, ev);
        constEnv.set(item.kernel.name, ev);
      }
      continue;
    }
    if (item.kind === 'mask' && item.mask) {
      masks.set(item.mask.name, evalMaskPlane(item.mask.expr));
      continue;
    }
    if (!isVisualStage(item, program.render.mode)) continue;

    const ops = item.kind === 'stage' ? item.operations ?? [] : item.op ? [item.op] : [];
    if (ops.length === 0) continue;

    // Pre-register any stage-local kernel declarations for constant folding
    for (const op of ops) {
      if (op.kind === 'kernel' && op.target) {
        const ev = evalConstArrayOrScalar(op.expr, constEnv);
        if (isArrayValue(ev)) {
          kernels.set(op.target, ev);
          constEnv.set(op.target, ev);
        }
      }
    }

    const maskPlane = item.kind === 'stage' && item.maskExpr ? evalMaskPlane(item.maskExpr) : null;
    const maskMode = item.maskMode ?? 'blend';
    const targetChs = item.channels ? item.channels.map((c) => c.toUpperCase()) : [];
    const hasChTarget = targetChs.length > 0 && !targetChs.includes('ALL');

    const nextBuf = prevBuf.slice();
    const edgeCache = new Map<string, Float32Array>();
    const convCache = new Map<string, Float32Array>();

    const chNames = csSpec.defaultChannels.map((c) => c.toUpperCase());
    const useRgbCh = hasChTarget && targetChs.every((c) => c === 'R' || c === 'G' || c === 'B' || c === 'A');

    const vars = new Map<string, PostVal>();
    const ctx: PostEvalCtx = {
      vars,
      masks,
      kernels,
      prevBuf,
      origBuf,
      width,
      height,
      px: 0,
      py: 0,
      u: 0,
      v: 0,
      x: 0,
      y: 0,
      t,
      frame,
      edgeCache,
      convCache,
      csId,
      registry,
      fnMap,
    };

    for (let py = 0; py < height; py++) {
      const v = py * invH;
      const y = (1 - 2 * v) * scaleY + id.yOffset;
      for (let px = 0; px < width; px++) {
        const u = px * invW;
        const x = (2 * u - 1) * scaleX + id.xOffset;
        const pIdx = py * width + px;
        const oIdx = pIdx * 4;
        const pr = prevBuf[oIdx];
        const pg = prevBuf[oIdx + 1];
        const pb = prevBuf[oIdx + 2];
        const pa = prevBuf[oIdx + 3];

        vars.clear();
        for (const [k, val] of constEnv) vars.set(k, val);
        // Seed colour-space channels from prev pixel
        const csVals = rgbToColorSpace(csId, pr, pg, pb, pa);
        for (let ci = 0; ci < chNames.length; ci++) {
          vars.set(chNames[ci], csVals[ci] ?? 0);
        }
        vars.set('R', pr);
        vars.set('G', pg);
        vars.set('B', pb);
        vars.set('A', pa);

        ctx.px = px;
        ctx.py = py;
        ctx.u = u;
        ctx.v = v;
        ctx.x = x;
        ctx.y = y;
        ctx.hasOut = false;
        ctx.outVec = undefined;
        ctx.outScalar = undefined;

        runPostOpsForPixel(ops, ctx);

        let nr = pr, ng = pg, nb = pb, na = pa;
        if (ctx.hasOut && ctx.outVec) {
          nr = ctx.outVec[0];
          ng = ctx.outVec[1];
          nb = ctx.outVec[2];
          na = ctx.outVec[3];
        } else {
          // Check if colour-space channels were modified directly
          const chChanged = program.init.channels.some((c) => {
            const name = c.canonicalName.toUpperCase();
            return vars.has(name) && Math.abs(toScalar(vars.get(name)!) - (csVals[c.slot] ?? 0)) > 1e-7;
          });
          const rgbChanged =
            Math.abs(toScalar(vars.get('R')!) - pr) > 1e-7 ||
            Math.abs(toScalar(vars.get('G')!) - pg) > 1e-7 ||
            Math.abs(toScalar(vars.get('B')!) - pb) > 1e-7;
          if (rgbChanged) {
            nr = toScalar(vars.get('R')!);
            ng = toScalar(vars.get('G')!);
            nb = toScalar(vars.get('B')!);
            na = toScalar(vars.get('A')!);
          } else if (chChanged) {
            const newCs = chNames.map((cn, idx) => toScalar(vars.get(cn) ?? csVals[idx] ?? 0));
            const rgba = csSpec.toRgba(newCs);
            nr = rgba[0];
            ng = rgba[1];
            nb = rgba[2];
            na = rgba[3];
          }
        }

        // Apply channel targeting filter
        if (hasChTarget) {
          if (useRgbCh) {
            if (!targetChs.includes('R')) nr = pr;
            if (!targetChs.includes('G')) ng = pg;
            if (!targetChs.includes('B')) nb = pb;
            if (!targetChs.includes('A')) na = pa;
          } else {
            const prevCs = rgbToColorSpace(csId, pr, pg, pb, pa);
            const nextCs = rgbToColorSpace(csId, nr, ng, nb, na);
            const merged = prevCs.map((pv, ci) =>
              targetChs.includes(chNames[ci]) ? nextCs[ci] : pv
            );
            const rgba = csSpec.toRgba(merged);
            nr = rgba[0];
            ng = rgba[1];
            nb = rgba[2];
            na = rgba[3];
          }
        }

        // Apply mask blend / isolate
        if (maskPlane) {
          const m = maskPlane[pIdx];
          if (maskMode === 'isolate') {
            nr *= m;
            ng *= m;
            nb *= m;
          } else {
            nr = pr + (nr - pr) * m;
            ng = pg + (ng - pg) * m;
            nb = pb + (nb - pb) * m;
            na = pa + (na - pa) * m;
          }
        }

        nextBuf[oIdx] = Number.isFinite(nr) ? nr : pr;
        nextBuf[oIdx + 1] = Number.isFinite(ng) ? ng : pg;
        nextBuf[oIdx + 2] = Number.isFinite(nb) ? nb : pb;
        nextBuf[oIdx + 3] = clamp01(Number.isFinite(na) ? na : pa);
      }
    }

    prevBuf = nextBuf;
  }

  return prevBuf;
}

// ---------------------------------------------------------------------------
// Audio Post-Processing DSP Pipeline
// ---------------------------------------------------------------------------

export interface AudioPostParams {
  program: FbmslProgram;
  samples: Float32Array;
  sampleRate: number;
  params: Record<string, number>;
}

export function runAudioPostPipeline(input: AudioPostParams): Float32Array {
  const { program, samples, sampleRate, params } = input;
  const items = program.post?.present ? program.post.items : [];
  if (samples.length > 0) {
    setAudioWaveGlyphRamp(samples);
  }
  if (items.length === 0 || samples.length === 0) return samples;

  const id = program.init.identity;
  const dur = id.duration || samples.length / Math.max(1, sampleRate);
  const invSr = 1 / Math.max(1, sampleRate);
  const constEnv = new Map<string, number | FbmslArrayValue>();
  for (const [k, v] of Object.entries(params)) constEnv.set(k, v);
  for (const p of program.init.params) {
    if (!constEnv.has(p.name)) constEnv.set(p.name, p.defaultValue);
  }
  for (const v of program.init.variables) {
    const ev = evalConstArrayOrScalar(v.expr, constEnv);
    if (ev !== null) constEnv.set(v.name, ev);
  }
  const kernels = new Map<string, FbmslArrayValue>();
  const masks = new Map<string, Float32Array>();
  const fnMap = new Map<string, { params: string[]; body: FbmslExpr }>();
  for (const fn of program.process.functions) {
    fnMap.set(fn.name, { params: fn.params, body: fn.body });
  }

  let cur: Float32Array = samples.slice();

  const evalAudioMask = (maskExpr: FbmslExpr): Float32Array => {
    const out = new Float32Array(cur.length);
    const vars = new Map<string, PostVal>();
    const ctx: PostEvalCtx = {
      vars,
      masks,
      kernels,
      prevBuf: new Float32Array(4),
      origBuf: new Float32Array(4),
      width: 1,
      height: 1,
      px: 0,
      py: 0,
      u: 0,
      v: 0,
      x: 0,
      y: 0,
      t: 0,
      frame: 0,
      edgeCache: new Map(),
      convCache: new Map(),
      csId: 'RGB',
      registry: defaultColorSpaceRegistry,
      fnMap,
      isAudio: true,
      sampleRate,
      duration: dur,
    };
    for (let i = 0; i < cur.length; i++) {
      const t = i * invSr + id.timeOffset;
      ctx.t = t;
      ctx.audioIdx = i;
      ctx.audioSample = cur[i];
      vars.clear();
      for (const [k, v] of constEnv) vars.set(k, v);
      out[i] = clamp01(toScalar(evalPostExpr(maskExpr, ctx)));
    }
    return out;
  };

  for (const item of items) {
    if (item.kind === 'kernel' && item.kernel) {
      const ev = evalConstArrayOrScalar(item.kernel.expr, constEnv);
      if (isArrayValue(ev)) {
        kernels.set(item.kernel.name, ev);
        constEnv.set(item.kernel.name, ev);
      }
      continue;
    }
    if (item.kind === 'mask' && item.mask) {
      if (!exprUsesSet(item.mask.expr, POST_VISUAL_FUNCS)) {
        masks.set(item.mask.name, evalAudioMask(item.mask.expr));
      }
      continue;
    }
    if (!isAudioStage(item, program.render.mode)) continue;

    const ops = item.kind === 'stage' ? item.operations ?? [] : item.op ? [item.op] : [];
    if (ops.length === 0) continue;

    const maskEnv = item.kind === 'stage' && item.maskExpr ? evalAudioMask(item.maskExpr) : null;
    const maskMode = item.maskMode ?? 'blend';
    const dry = cur;
    let wet: Float32Array<ArrayBufferLike> = cur.slice();

    for (const op of ops) {
      if (op.kind === 'kernel' && op.target) {
        const ev = evalConstArrayOrScalar(op.expr, constEnv);
        if (isArrayValue(ev)) {
          kernels.set(op.target, ev);
          constEnv.set(op.target, ev);
        }
        continue;
      }
      if (op.kind === 'mask' && op.target) {
        masks.set(op.target, evalAudioMask(op.expr));
        continue;
      }
      if (op.expr.type === 'call') {
        const cn = op.expr.name;
        const evalNum = (idx: number, fb: number): number => {
          const a = op.expr.type === 'call' ? op.expr.args[idx] : undefined;
          if (!a) return fb;
          const ev = evalConstArrayOrScalar(a, constEnv);
          return typeof ev === 'number' ? ev : fb;
        };
        const evalStr = (idx: number, fb: string): string => {
          const a = op.expr.type === 'call' ? op.expr.args[idx] : undefined;
          if (!a) return fb;
          if (a.type === 'string') return a.value;
          return fb;
        };
        if (cn === 'convolve_audio') {
          const kExpr = op.expr.args[1];
          const kVal = kExpr ? evalConstArrayOrScalar(kExpr, constEnv) : null;
          const kArr = isArrayValue(kVal) ? kVal.data : kGauss(2).data;
          wet = convolveAudioBuffer(wet, kArr);
          continue;
        }
        if (cn === 'lowpass') {
          wet = lowpassBuffer(wet, sampleRate, evalNum(1, 2200));
          continue;
        }
        if (cn === 'highpass') {
          wet = highpassBuffer(wet, sampleRate, evalNum(1, 120));
          continue;
        }
        if (cn === 'bandpass') {
          wet = bandpassBuffer(wet, sampleRate, evalNum(1, 900), evalNum(2, 1.4));
          continue;
        }
        if (cn === 'delay_echo') {
          wet = delayEchoBuffer(wet, sampleRate, evalNum(1, 0.22), evalNum(2, 0.42), evalNum(3, 0.35));
          continue;
        }
        if (cn === 'delay_wrap') {
          wet = delayWrapBuffer(wet, sampleRate, evalNum(1, 0.25), evalNum(2, 0.42), evalNum(3, 0.35));
          continue;
        }
        if (cn === 'delay_sync') {
          const bpmDefault = typeof constEnv.get('bpm') === 'number' ? (constEnv.get('bpm') as number) : 120;
          wet = delaySyncBuffer(
            wet,
            sampleRate,
            evalStr(1, '1/8d'),
            evalNum(2, bpmDefault),
            evalNum(3, 0.42),
            evalNum(4, 0.35),
            evalNum(5, 1) > 0.5
          );
          continue;
        }
        if (cn === 'ping_pong') {
          const pp = pingPongStereo(wet, wet, sampleRate, evalNum(1, 0.25), evalNum(2, 0.48), evalNum(3, 0.36), evalNum(4, 1) > 0.5);
          const next = new Float32Array(pp.left.length);
          for (let i = 0; i < next.length; i++) next[i] = 0.5 * (pp.left[i] + pp.right[i]);
          wet = next;
          continue;
        }
        if (cn === 'reverb') {
          const rv = reverbStereo(wet, wet, sampleRate, evalNum(1, 0.72), evalNum(2, 0.35), evalNum(3, 0.28), evalNum(4, 1) > 0.5);
          const next = new Float32Array(rv.left.length);
          for (let i = 0; i < next.length; i++) next[i] = 0.5 * (rv.left[i] + rv.right[i]);
          wet = next;
          continue;
        }
        if (cn === 'chorus') {
          const ch = chorusStereo(wet, wet, sampleRate, evalNum(1, 0.85), evalNum(2, 4.5), evalNum(3, 0.42));
          const next = new Float32Array(ch.left.length);
          for (let i = 0; i < next.length; i++) next[i] = 0.5 * (ch.left[i] + ch.right[i]);
          wet = next;
          continue;
        }
        if (cn === 'flanger') {
          wet = flangerBuffer(wet, sampleRate, evalNum(1, 0.35), evalNum(2, 2.8), evalNum(3, 0.45), evalNum(4, 0.45));
          continue;
        }
        if (cn === 'phaser') {
          wet = phaserBuffer(wet, sampleRate, evalNum(1, 0.45), evalNum(2, 0.5), evalNum(3, 0.48));
          continue;
        }
        if (cn === 'sidechain') {
          const bpmDefault = typeof constEnv.get('bpm') === 'number' ? (constEnv.get('bpm') as number) : 128;
          wet = sidechainBuffer(wet, sampleRate, evalNum(1, bpmDefault), evalNum(2, 0.65), evalNum(3, 220));
          continue;
        }
        if (cn === 'stereo_width') {
          continue;
        }
        if (cn === 'ladder_lp') {
          wet = ladderLpBuffer(wet, sampleRate, evalNum(1, 900), evalNum(2, 0.55), evalNum(3, 0), evalNum(4, 0));
          continue;
        }
        if (cn === 'svf_lp') {
          wet = svfLpBuffer(wet, sampleRate, evalNum(1, 1600), evalNum(2, 2.0), evalNum(3, 0), evalNum(4, 0));
          continue;
        }
        if (cn === 'seam_crossfade') {
          wet = applySeamCrossfade(wet, sampleRate, evalNum(1, 18));
          continue;
        }
        if (cn === 'saturate') {
          const drive = evalNum(1, 1.6);
          const next = new Float32Array(wet.length);
          for (let i = 0; i < wet.length; i++) next[i] = saturateSample(wet[i], drive);
          wet = next;
          continue;
        }
        if (cn === 'limiter') {
          const ceiling = evalNum(1, 0.92);
          const next = new Float32Array(wet.length);
          for (let i = 0; i < wet.length; i++) next[i] = limiterSample(wet[i], ceiling);
          wet = next;
          continue;
        }
      }

      // Per-sample scalar expression fallback (supports masks, mix, saturate, limiter, math)
      const next = new Float32Array(wet.length);
      const vars = new Map<string, PostVal>();
      const ctx: PostEvalCtx = {
        vars,
        masks,
        kernels,
        prevBuf: new Float32Array(4),
        origBuf: new Float32Array(4),
        width: 1,
        height: 1,
        px: 0,
        py: 0,
        u: 0,
        v: 0,
        x: 0,
        y: 0,
        t: 0,
        frame: 0,
        edgeCache: new Map(),
        convCache: new Map(),
        csId: 'RGB',
        registry: defaultColorSpaceRegistry,
        fnMap,
        isAudio: true,
        sampleRate,
        duration: dur,
      };
      for (let i = 0; i < wet.length; i++) {
        ctx.t = i * invSr + id.timeOffset;
        ctx.audioIdx = i;
        ctx.audioSample = wet[i];
        vars.clear();
        for (const [k, v] of constEnv) vars.set(k, v);
        vars.set('sig', wet[i]);
        vars.set('in', wet[i]);
        vars.set('audio_in', wet[i]);
        const val = toScalar(evalPostExpr(op.expr, ctx));
        next[i] = Number.isFinite(val) ? clamp(val, -1, 1) : wet[i];
      }
      wet = next;
    }

    if (maskEnv) {
      const merged = new Float32Array(dry.length);
      for (let i = 0; i < dry.length; i++) {
        const m = maskEnv[i];
        merged[i] = maskMode === 'isolate' ? wet[i] * m : dry[i] + (wet[i] - dry[i]) * m;
      }
      cur = merged;
    } else {
      cur = wet;
    }
  }

  if (program.render.clampOutput) {
    for (let i = 0; i < cur.length; i++) {
      cur[i] = Number.isFinite(cur[i]) ? clamp(cur[i], -1, 1) : 0;
    }
  }
  return cur;
}

const STEREO_AUDIO_POST_OPS = new Set(['ping_pong', 'reverb', 'chorus', 'stereo_width']);

export function programUsesStereoPost(program: FbmslProgram): boolean {
  if (!program.post?.present) return false;
  for (const item of program.post.items) {
    const ops = item.kind === 'stage' ? item.operations ?? [] : item.op ? [item.op] : [];
    if (opsUseSet(ops, STEREO_AUDIO_POST_OPS)) return true;
  }
  return false;
}

/**
 * Stereo audio post-processing pipeline returning decorrelated L/R Float32Arrays.
 * Preserves true stereo width on ping_pong, reverb, chorus, and stereo_width stages.
 */
export function runAudioPostStereoPipeline(opts: {
  program: FbmslProgram;
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  params: Record<string, number>;
}): StereoAudioBuffer {
  const { program, left, right, sampleRate, params } = opts;
  const items = program.post?.present ? program.post.items : [];
  if (items.length === 0) return { left: left.slice(), right: right.slice() };

  const id = program.init.identity;
  const constEnv = new Map<string, number | FbmslArrayValue>();
  for (const [k, v] of Object.entries(MATH_CONSTANTS)) constEnv.set(k, v);
  for (const p of program.init.params) {
    const v = params[p.name];
    constEnv.set(p.name, typeof v === 'number' && Number.isFinite(v) ? v : p.defaultValue);
  }
  for (const v of program.init.variables) {
    const ev = evalConstArrayOrScalar(v.expr, constEnv);
    if (ev !== null) constEnv.set(v.name, ev);
  }

  let curL: Float32Array = left.slice();
  let curR: Float32Array = right.slice();

  const evalStereoExpr = (expr: FbmslExpr, envVars: Map<string, { left: Float32Array; right: Float32Array }>): { left: Float32Array; right: Float32Array } => {
    if (expr.type === 'ident') {
      const saved = envVars.get(expr.name);
      if (saved) return { left: saved.left.slice(), right: saved.right.slice() };
      return { left: curL.slice(), right: curR.slice() };
    }
    if (expr.type !== 'call') return { left: curL.slice(), right: curR.slice() };
    const cn = expr.name;
    const evalNum = (idx: number, fb: number): number => {
      const a = expr.args[idx];
      if (!a) return fb;
      const ev = evalConstArrayOrScalar(a, constEnv);
      return typeof ev === 'number' ? ev : fb;
    };
    const evalStr = (idx: number, fb: string): string => {
      const a = expr.args[idx];
      return a && a.type === 'string' ? a.value : fb;
    };
    const bpmDefault = typeof constEnv.get('bpm') === 'number' ? (constEnv.get('bpm') as number) : 120;
    const src = expr.args[0] ? evalStereoExpr(expr.args[0], envVars) : { left: curL.slice(), right: curR.slice() };
    let l = src.left;
    let r = src.right;

    if (cn === 'ping_pong') {
      return pingPongStereo(l, r, sampleRate, evalNum(1, 0.25), evalNum(2, 0.48), evalNum(3, 0.36), evalNum(4, 1) > 0.5);
    } else if (cn === 'reverb') {
      return reverbStereo(l, r, sampleRate, evalNum(1, 0.72), evalNum(2, 0.35), evalNum(3, 0.28), evalNum(4, 1) > 0.5);
    } else if (cn === 'chorus') {
      return chorusStereo(l, r, sampleRate, evalNum(1, 0.85), evalNum(2, 4.5), evalNum(3, 0.42));
    } else if (cn === 'stereo_width') {
      return stereoWidthPair(l, r, evalNum(1, 1.35));
    } else if (cn === 'lowpass') {
      const fc = evalNum(1, 2200);
      return { left: lowpassBuffer(l, sampleRate, fc), right: lowpassBuffer(r, sampleRate, fc) };
    } else if (cn === 'highpass') {
      const fc = evalNum(1, 120);
      return { left: highpassBuffer(l, sampleRate, fc), right: highpassBuffer(r, sampleRate, fc) };
    } else if (cn === 'bandpass') {
      const fc = evalNum(1, 900);
      const q = evalNum(2, 1.4);
      return { left: bandpassBuffer(l, sampleRate, fc, q), right: bandpassBuffer(r, sampleRate, fc, q) };
    } else if (cn === 'delay_echo') {
      const d = evalNum(1, 0.22), fb = evalNum(2, 0.42), mix = evalNum(3, 0.35);
      return { left: delayEchoBuffer(l, sampleRate, d, fb, mix), right: delayEchoBuffer(r, sampleRate, d, fb, mix) };
    } else if (cn === 'delay_wrap') {
      const d = evalNum(1, 0.25), fb = evalNum(2, 0.42), mix = evalNum(3, 0.35);
      return { left: delayWrapBuffer(l, sampleRate, d, fb, mix), right: delayWrapBuffer(r, sampleRate, d, fb, mix) };
    } else if (cn === 'delay_sync') {
      const div = evalStr(1, '1/8d'), bpm = evalNum(2, bpmDefault), fb = evalNum(3, 0.42), mix = evalNum(4, 0.35), w = evalNum(5, 1) > 0.5;
      return { left: delaySyncBuffer(l, sampleRate, div, bpm, fb, mix, w), right: delaySyncBuffer(r, sampleRate, div, bpm, fb, mix, w) };
    } else if (cn === 'flanger') {
      const rt = evalNum(1, 0.35), dep = evalNum(2, 2.8), fb = evalNum(3, 0.45), mix = evalNum(4, 0.45);
      return { left: flangerBuffer(l, sampleRate, rt, dep, fb, mix), right: flangerBuffer(r, sampleRate, rt, dep, fb, mix) };
    } else if (cn === 'phaser') {
      const rt = evalNum(1, 0.45), fb = evalNum(2, 0.5), mix = evalNum(3, 0.48);
      return { left: phaserBuffer(l, sampleRate, rt, fb, mix), right: phaserBuffer(r, sampleRate, rt, fb, mix) };
    } else if (cn === 'sidechain') {
      const bpm = evalNum(1, bpmDefault), dep = evalNum(2, 0.65), rel = evalNum(3, 220);
      return { left: sidechainBuffer(l, sampleRate, bpm, dep, rel), right: sidechainBuffer(r, sampleRate, bpm, dep, rel) };
    } else if (cn === 'ladder_lp') {
      const fc = evalNum(1, 900), res = evalNum(2, 0.55), mh = evalNum(3, 0), md = evalNum(4, 0);
      return { left: ladderLpBuffer(l, sampleRate, fc, res, mh, md), right: ladderLpBuffer(r, sampleRate, fc, res, mh, md) };
    } else if (cn === 'svf_lp') {
      const fc = evalNum(1, 1600), q = evalNum(2, 2.0), mh = evalNum(3, 0), md = evalNum(4, 0);
      return { left: svfLpBuffer(l, sampleRate, fc, q, mh, md), right: svfLpBuffer(r, sampleRate, fc, q, mh, md) };
    } else if (cn === 'seam_crossfade') {
      const ms = evalNum(1, 18);
      return { left: applySeamCrossfade(l, sampleRate, ms), right: applySeamCrossfade(r, sampleRate, ms) };
    } else if (cn === 'convolve_audio') {
      const kExpr = expr.args[1];
      const kVal = kExpr ? evalConstArrayOrScalar(kExpr, constEnv) : null;
      const kArr = isArrayValue(kVal) ? kVal.data : kGauss(2).data;
      return { left: convolveAudioBuffer(l, kArr), right: convolveAudioBuffer(r, kArr) };
    } else if (cn === 'saturate') {
      const drive = evalNum(1, 1.6);
      l = l.slice();
      r = r.slice();
      for (let i = 0; i < l.length; i++) { l[i] = saturateSample(l[i], drive); r[i] = saturateSample(r[i], drive); }
      return { left: l, right: r };
    } else if (cn === 'limiter') {
      const ceiling = evalNum(1, 0.92);
      l = l.slice();
      r = r.slice();
      for (let i = 0; i < l.length; i++) { l[i] = limiterSample(l[i], ceiling); r[i] = limiterSample(r[i], ceiling); }
      return { left: l, right: r };
    }
    return { left: l, right: r };
  };

  for (const item of items) {
    if (!isAudioStage(item, program.render.mode)) continue;
    const ops = item.kind === 'stage' ? item.operations ?? [] : item.op ? [item.op] : [];
    if (ops.length === 0) continue;
    const stageVars = new Map<string, { left: Float32Array; right: Float32Array }>();

    for (const op of ops) {
      const res = evalStereoExpr(op.expr, stageVars);
      curL = res.left;
      curR = res.right;
      if ((op.kind === 'variable' || op.kind === 'channel') && op.target) {
        stageVars.set(op.target, { left: curL, right: curR });
      }
    }
  }
  void id;
  if (program.render.clampOutput) {
    for (let i = 0; i < curL.length; i++) {
      curL[i] = Number.isFinite(curL[i]) ? clamp(curL[i], -1, 1) : 0;
      curR[i] = Number.isFinite(curR[i]) ? clamp(curR[i], -1, 1) : 0;
    }
  }
  return { left: curL, right: curR };
}

