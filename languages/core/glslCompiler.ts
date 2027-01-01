import { MATH_CONSTANTS } from './stdlib';
import { getLoweredAndOptimized, getLoweredProgram } from './compileCache';
import {
  collectFrameInvariantInitVars,
  countExprNodes,
  getConstInt,
  getConstLoopBounds,
  getHoistablePureFunctions,
  inferExprRange,
  isNonNegativeExpr,
  isNonZeroExpr,
  isPureBoolExpr,
  isStrictlyPositiveExpr,
  type FrameUniformSpec,
  type RangeInfo,
} from './rangeAnalyzer';
import {
  compilePostGlslPasses,
  type GlslAsciiAtlasSpec,
  type GlslKernelTextureSpec,
  type GlslPostPassMeta,
} from './glslPostCompiler';
import { FbmslExpr, FbmslFunctionDecl, FbmslOperation, FbmslProgram } from './types';

export interface GlslPassSpec {
  name: string;
  isMain: boolean;
  fragmentShader: string;
  paramNames: string[];
  inputBuffers: string[];
  usesFeedback: boolean;
  usesAudioReactive: boolean;
  usesImageInput: boolean;
  usesAudioScope?: boolean;
  usesHistory?: boolean;
  postMeta?: GlslPostPassMeta;
}

export interface GlslCompileResult {
  success: boolean;
  fragmentShader: string | null;
  paramNames: string[];
  usesFeedback?: boolean;
  usesAudioReactive?: boolean;
  usesImageInput?: boolean;
  usesAudioScope?: boolean;
  usesMultiPass?: boolean;
  usesHistory?: boolean;
  historyDepth?: number;
  stateNames?: string[];
  hasPost?: boolean;
  hasVisualPost?: boolean;
  /** Index inside `passes[]` corresponding to the dry `process` output before `post` stages run */
  dryPassIndex?: number;
  asciiAtlases?: GlslAsciiAtlasSpec[];
  kernelTextures?: GlslKernelTextureSpec[];
  frameUniforms?: FrameUniformSpec[];
  passes?: GlslPassSpec[];
  error?: string;
}

export interface GlslCompileOptions {
  skipOptimize?: boolean;
  /** Opt-in: hoist frame-invariant scalar init vars into `u_fu*` uniforms (caller must upload them). */
  hoistFrameUniforms?: boolean;
}

const VERTEX_SHADER_SOURCE = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
void main() {
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}
`;

export { VERTEX_SHADER_SOURCE };

function glslFloat(n: number): string {
  if (!Number.isFinite(n)) return '0.0';
  if (Number.isInteger(n)) return `${n}.0`;
  const s = n.toString();
  if (s.includes('.') || s.includes('e') || s.includes('E')) return s;
  return `${s}.0`;
}

function safeIdent(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/^_+/, '')
    .replace(/__+/g, '_');
  return `v_${cleaned || 'tmp'}`;
}

interface HelperDef {
  code: string;
  deps?: string[];
}

const GLSL_CONST_DEFS: Record<string, string> = {
  FB_PI: 'const float FB_PI = 3.14159265358979323846;',
  FB_TAU: 'const float FB_TAU = 6.28318530717958647692;',
  FB_E: 'const float FB_E = 2.71828182845904523536;',
  FB_PHI: 'const float FB_PHI = 1.61803398874989484820;',
};

const GLSL_HELPER_DEFS: Record<string, HelperDef> = {
  fb_clamp01: {
    code: 'float fb_clamp01(float v) { return clamp(v, 0.0, 1.0); }',
  },
  fb_div: {
    code: 'float fb_div(float a, float b) { return abs(b) < 1e-12 ? 0.0 : a / b; }',
  },
  fb_mod: {
    code: `float fb_mod(float a, float b) {
  float ab = abs(b);
  if (ab < 1e-12) return 0.0;
  float r = mod(a, ab);
  if (r < 0.0) r += ab;
  return r >= ab ? 0.0 : r;
}`,
  },
  fb_pow: {
    code: `float fb_pow(float a, float b) {
  if (a == 0.0) return b == 0.0 ? 1.0 : 0.0;
  if (a < 0.0) {
    float rb = floor(b + 0.5);
    if (abs(b - rb) < 1e-9) {
      float p = pow(abs(a), rb);
      return mod(abs(rb), 2.0) >= 0.5 ? -p : p;
    }
    return 0.0;
  }
  return pow(a, b);
}`,
  },
  fb_sqrt: {
    code: 'float fb_sqrt(float a) { return sqrt(max(a, 0.0)); }',
  },
  fb_exp: {
    code: 'float fb_exp(float a) { return exp(clamp(a, -40.0, 40.0)); }',
  },
  fb_log: {
    code: 'float fb_log(float a) { return log(max(a, 1e-9)); }',
  },
  fb_asin: {
    code: 'float fb_asin(float a) { return asin(clamp(a, -1.0, 1.0)); }',
  },
  fb_acos: {
    code: 'float fb_acos(float a) { return acos(clamp(a, -1.0, 1.0)); }',
  },
  fb_step: {
    code: 'float fb_step(float edge, float x) { return x < edge ? 0.0 : 1.0; }',
  },
  fb_smoothstep: {
    code: `float fb_smoothstep(float e0, float e1, float x) {
  if (e0 == e1) return x < e0 ? 0.0 : 1.0;
  float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}`,
  },
  fb_hash1: {
    code: 'float fb_hash1(float x) { return fract(sin(x * 127.1 + 311.7) * 43758.5453123); }',
  },
  fb_hash2: {
    code: 'float fb_hash2(float x, float y) { return fract(sin(x * 127.1 + y * 311.7) * 43758.5453123); }',
  },
  fb_noise: {
    deps: ['fb_hash2'],
    code: `float fb_noise(float x, float y) {
  float ix = floor(x);
  float iy = floor(y);
  float fx = x - ix;
  float fy = y - iy;
  float ux = fx * fx * (3.0 - 2.0 * fx);
  float uy = fy * fy * (3.0 - 2.0 * fy);
  float a = fb_hash2(ix, iy);
  float b = fb_hash2(ix + 1.0, iy);
  float c = fb_hash2(ix, iy + 1.0);
  float d = fb_hash2(ix + 1.0, iy + 1.0);
  return mix(mix(a, b, ux), mix(c, d, ux), uy);
}`,
  },
  fb_fbm: {
    deps: ['fb_noise'],
    code: `float fb_fbm(float x, float y, float octaves) {
  int count = int(clamp(floor(octaves + 0.5), 1.0, 8.0));
  float value = 0.0;
  float amp = 0.5;
  float freq = 1.0;
  float norm = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= count) break;
    value += amp * fb_noise(x * freq, y * freq);
    norm += amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return value / norm;
}`,
  },
  fb_hash3: {
    code: 'float fb_hash3(float x, float y, float z) { return fract(sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123); }',
  },
  fb_rand: {
    deps: ['fb_hash3'],
    code: 'float fb_rand(float x, float y, float seed) { return fb_hash3(x + seed * 17.3, y - seed * 29.1, seed * 43.7); }',
  },
  fb_rand_range: {
    deps: ['fb_rand'],
    code: 'float fb_rand_range(float lo, float hi, float x, float y, float seed) { return lo + (hi - lo) * fb_rand(x, y, seed); }',
  },
  fb_noise3: {
    deps: ['fb_hash3'],
    code: `float fb_noise3(float x, float y, float z) {
  float ix = floor(x), iy = floor(y), iz = floor(z);
  float fx = x - ix, fy = y - iy, fz = z - iz;
  float ux = fx * fx * (3.0 - 2.0 * fx);
  float uy = fy * fy * (3.0 - 2.0 * fy);
  float uz = fz * fz * (3.0 - 2.0 * fz);
  float n000 = fb_hash3(ix, iy, iz);
  float n100 = fb_hash3(ix + 1.0, iy, iz);
  float n010 = fb_hash3(ix, iy + 1.0, iz);
  float n110 = fb_hash3(ix + 1.0, iy + 1.0, iz);
  float n001 = fb_hash3(ix, iy, iz + 1.0);
  float n101 = fb_hash3(ix + 1.0, iy, iz + 1.0);
  float n011 = fb_hash3(ix, iy + 1.0, iz + 1.0);
  float n111 = fb_hash3(ix + 1.0, iy + 1.0, iz + 1.0);
  float x00 = mix(n000, n100, ux);
  float x10 = mix(n010, n110, ux);
  float x01 = mix(n001, n101, ux);
  float x11 = mix(n011, n111, ux);
  return mix(mix(x00, x10, uy), mix(x01, x11, uy), uz);
}`,
  },
  fb_graddot2: {
    deps: ['fb_hash2', 'FB_TAU'],
    code: `float fb_graddot2(float ix, float iy, float dx, float dy) {
  float a = fb_hash2(ix, iy) * FB_TAU;
  return cos(a) * dx + sin(a) * dy;
}`,
  },
  fb_graddot3: {
    deps: ['fb_hash3'],
    code: `float fb_graddot3(float ix, float iy, float iz, float dx, float dy, float dz) {
  vec3 g = vec3(
    fb_hash3(ix, iy, iz) * 2.0 - 1.0,
    fb_hash3(ix + 13.7, iy + 29.3, iz + 53.1) * 2.0 - 1.0,
    fb_hash3(ix - 41.2, iy + 7.9, iz - 19.4) * 2.0 - 1.0
  );
  float len = max(1e-6, length(g));
  return dot(g / len, vec3(dx, dy, dz));
}`,
  },
  fb_perlin: {
    deps: ['fb_graddot2'],
    code: `float fb_perlin(float x, float y) {
  float ix = floor(x), iy = floor(y);
  float fx = x - ix, fy = y - iy;
  float ux = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0);
  float uy = fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0);
  float n00 = fb_graddot2(ix, iy, fx, fy);
  float n10 = fb_graddot2(ix + 1.0, iy, fx - 1.0, fy);
  float n01 = fb_graddot2(ix, iy + 1.0, fx, fy - 1.0);
  float n11 = fb_graddot2(ix + 1.0, iy + 1.0, fx - 1.0, fy - 1.0);
  return clamp(mix(mix(n00, n10, ux), mix(n01, n11, ux), uy) * 1.4142, -1.0, 1.0);
}`,
  },
  fb_perlin3: {
    deps: ['fb_graddot3'],
    code: `float fb_perlin3(float x, float y, float z) {
  float ix = floor(x), iy = floor(y), iz = floor(z);
  float fx = x - ix, fy = y - iy, fz = z - iz;
  float ux = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0);
  float uy = fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0);
  float uz = fz * fz * fz * (fz * (fz * 6.0 - 15.0) + 10.0);
  float c000 = fb_graddot3(ix, iy, iz, fx, fy, fz);
  float c100 = fb_graddot3(ix + 1.0, iy, iz, fx - 1.0, fy, fz);
  float c010 = fb_graddot3(ix, iy + 1.0, iz, fx, fy - 1.0, fz);
  float c110 = fb_graddot3(ix + 1.0, iy + 1.0, iz, fx - 1.0, fy - 1.0, fz);
  float c001 = fb_graddot3(ix, iy, iz + 1.0, fx, fy, fz - 1.0);
  float c101 = fb_graddot3(ix + 1.0, iy, iz + 1.0, fx - 1.0, fy, fz - 1.0);
  float c011 = fb_graddot3(ix, iy + 1.0, iz + 1.0, fx, fy - 1.0, fz - 1.0);
  float c111 = fb_graddot3(ix + 1.0, iy + 1.0, iz + 1.0, fx - 1.0, fy - 1.0, fz - 1.0);
  float y0 = mix(mix(c000, c100, ux), mix(c010, c110, ux), uy);
  float y1 = mix(mix(c001, c101, ux), mix(c011, c111, ux), uy);
  return clamp(mix(y0, y1, uz) * 1.15, -1.0, 1.0);
}`,
  },
  fb_simplex: {
    deps: ['fb_graddot2'],
    code: `float fb_simplex(float x, float y) {
  float K1 = 0.366025404;
  float K2 = 0.211324865;
  float s = (x + y) * K1;
  float ix = floor(x + s), iy = floor(y + s);
  float t = (ix + iy) * K2;
  float ax = x - ix + t, ay = y - iy + t;
  float ox = ax > ay ? 1.0 : 0.0;
  float oy = 1.0 - ox;
  float bx = ax - ox + K2, by = ay - oy + K2;
  float cx = ax - 1.0 + 2.0 * K2, cy = ay - 1.0 + 2.0 * K2;
  float m0 = max(0.5 - ax * ax - ay * ay, 0.0);
  float m1 = max(0.5 - bx * bx - by * by, 0.0);
  float m2 = max(0.5 - cx * cx - cy * cy, 0.0);
  float v = m0*m0*m0*m0 * fb_graddot2(ix, iy, ax, ay)
          + m1*m1*m1*m1 * fb_graddot2(ix + ox, iy + oy, bx, by)
          + m2*m2*m2*m2 * fb_graddot2(ix + 1.0, iy + 1.0, cx, cy);
  return clamp(70.0 * v, -1.0, 1.0);
}`,
  },
  fb_simplex3: {
    deps: ['fb_graddot3'],
    code: `float fb_simplex3(float x, float y, float z) {
  float F3 = 1.0 / 3.0;
  float G3 = 1.0 / 6.0;
  float s = (x + y + z) * F3;
  float ix = floor(x + s), iy = floor(y + s), iz = floor(z + s);
  float t = (ix + iy + iz) * G3;
  float x0 = x - ix + t, y0 = y - iy + t, z0 = z - iz + t;
  float i1 = 0.0, j1 = 0.0, k1 = 0.0, i2 = 0.0, j2 = 0.0, k2 = 0.0;
  if (x0 >= y0) {
    if (y0 >= z0) { i1 = 1.0; i2 = 1.0; j2 = 1.0; }
    else if (x0 >= z0) { i1 = 1.0; i2 = 1.0; k2 = 1.0; }
    else { k1 = 1.0; i2 = 1.0; k2 = 1.0; }
  } else {
    if (y0 < z0) { k1 = 1.0; j2 = 1.0; k2 = 1.0; }
    else if (x0 < z0) { j1 = 1.0; j2 = 1.0; k2 = 1.0; }
    else { j1 = 1.0; i2 = 1.0; j2 = 1.0; }
  }
  float x1 = x0 - i1 + G3, y1 = y0 - j1 + G3, z1 = z0 - k1 + G3;
  float x2 = x0 - i2 + 2.0 * G3, y2 = y0 - j2 + 2.0 * G3, z2 = z0 - k2 + 2.0 * G3;
  float x3 = x0 - 0.5, y3 = y0 - 0.5, z3 = z0 - 0.5;
  float m0 = max(0.6 - x0*x0 - y0*y0 - z0*z0, 0.0);
  float m1 = max(0.6 - x1*x1 - y1*y1 - z1*z1, 0.0);
  float m2 = max(0.6 - x2*x2 - y2*y2 - z2*z2, 0.0);
  float m3 = max(0.6 - x3*x3 - y3*y3 - z3*z3, 0.0);
  float v = m0*m0*m0*m0 * fb_graddot3(ix, iy, iz, x0, y0, z0)
          + m1*m1*m1*m1 * fb_graddot3(ix + i1, iy + j1, iz + k1, x1, y1, z1)
          + m2*m2*m2*m2 * fb_graddot3(ix + i2, iy + j2, iz + k2, x2, y2, z2)
          + m3*m3*m3*m3 * fb_graddot3(ix + 1.0, iy + 1.0, iz + 1.0, x3, y3, z3);
  return clamp(32.0 * v, -1.0, 1.0);
}`,
  },
  fb_fbm3: {
    deps: ['fb_noise3'],
    code: `float fb_fbm3(float x, float y, float z, float octaves) {
  int count = int(clamp(floor(octaves + 0.5), 1.0, 8.0));
  float value = 0.0, amp = 0.5, freq = 1.0, norm = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= count) break;
    value += amp * fb_noise3(x * freq, y * freq, z * freq);
    norm += amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return value / norm;
}`,
  },
  fb_ridged: {
    deps: ['fb_perlin'],
    code: `float fb_ridged(float x, float y, float octaves) {
  int count = int(clamp(floor(octaves + 0.5), 1.0, 8.0));
  float value = 0.0, amp = 0.5, freq = 1.0, norm = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= count) break;
    float n = 1.0 - abs(fb_perlin(x * freq, y * freq));
    value += amp * n * n;
    norm += amp;
    freq *= 2.05;
    amp *= 0.5;
  }
  return value / norm;
}`,
  },
  fb_turbulence: {
    deps: ['fb_perlin'],
    code: `float fb_turbulence(float x, float y, float octaves) {
  int count = int(clamp(floor(octaves + 0.5), 1.0, 8.0));
  float value = 0.0, amp = 0.5, freq = 1.0, norm = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= count) break;
    value += amp * abs(fb_perlin(x * freq, y * freq));
    norm += amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return value / norm;
}`,
  },
  fb_voronoi_core: {
    deps: ['fb_hash2'],
    code: `vec3 fb_voronoi_core(float x, float y, float jitter) {
  float j = clamp(jitter, 0.0, 1.0);
  float ix = floor(x), iy = floor(y);
  float fx = x - ix, fy = y - iy;
  float f1Sq = 64.0, f2Sq = 64.0, id = 0.0;
  for (int oy = -1; oy <= 1; oy++) {
    for (int ox = -1; ox <= 1; ox++) {
      float cx = ix + float(ox);
      float cy = iy + float(oy);
      float dx = float(ox) + 0.5 + (fb_hash2(cx, cy) - 0.5) * j - fx;
      float dy = float(oy) + 0.5 + (fb_hash2(cx + 17.3, cy - 31.7) - 0.5) * j - fy;
      float dSq = dx * dx + dy * dy;
      if (dSq < f1Sq) {
        f2Sq = f1Sq;
        f1Sq = dSq;
        id = fb_hash2(cx - 11.1, cy + 43.9);
      } else if (dSq < f2Sq) {
        f2Sq = dSq;
      }
    }
  }
  return vec3(sqrt(f1Sq), sqrt(f2Sq), id);
}`,
  },
  fb_voronoi_edge: {
    deps: ['fb_voronoi_core'],
    code: 'float fb_voronoi_edge(float x, float y, float jitter) { vec3 v = fb_voronoi_core(x, y, jitter); return v.y - v.x; }',
  },
  fb_warp_noise: {
    deps: ['fb_fbm'],
    code: `float fb_warp_noise(float x, float y, float strength, float octaves) {
  float qx = fb_fbm(x + 1.7, y + 9.2, octaves);
  float qy = fb_fbm(x + 8.3, y + 2.8, octaves);
  return fb_fbm(x + qx * strength, y + qy * strength, octaves);
}`,
  },
  fb_tri: {
    deps: ['FB_TAU'],
    code: `float fb_tri(float x) {
  float p = fract(x / FB_TAU);
  return 1.0 - 4.0 * abs(floor(p - 0.25 + 0.5) - (p - 0.25));
}`,
  },
  fb_saw: {
    deps: ['FB_TAU'],
    code: 'float fb_saw(float x) { return 2.0 * fract(x / FB_TAU) - 1.0; }',
  },
  fb_square: {
    code: 'float fb_square(float x) { return sin(x) >= 0.0 ? 1.0 : -1.0; }',
  },
  fb_pulse: {
    deps: ['FB_TAU'],
    code: `float fb_pulse(float x, float duty) {
  float p = fract(x / FB_TAU);
  return p < clamp(duty, 0.01, 0.99) ? 1.0 : -1.0;
}`,
  },
  fb_env: {
    code: `float fb_env(float t, float a, float d, float s, float r, float dur) {
  if (dur <= 0.0 || t < 0.0 || t >= dur) return 0.0;
  float atk = max(0.001, a);
  float dec = max(0.001, d);
  float rel = max(0.001, r);
  float totalEnv = atk + dec + rel;
  if (totalEnv > dur) {
    float scale = dur / totalEnv;
    atk *= scale;
    dec *= scale;
    rel *= scale;
  }
  float sus = clamp(s, 0.0, 1.0);
  float relStart = max(atk + dec, dur - rel);
  if (t < atk) return t / atk;
  if (t < atk + dec) return 1.0 - (1.0 - sus) * ((t - atk) / dec);
  if (t < relStart) return sus;
  return sus * max(0.0, 1.0 - (t - relStart) / max(rel, 1e-6));
}`,
  },
  fb_dot2: {
    code: 'float fb_dot2(float x1, float y1, float x2, float y2) { return x1 * x2 + y1 * y2; }',
  },
  fb_dot3: {
    code: 'float fb_dot3(float x1, float y1, float z1, float x2, float y2, float z2) { return x1 * x2 + y1 * y2 + z1 * z2; }',
  },
  fb_len2: {
    code: 'float fb_len2(float x, float y) { return length(vec2(x, y)); }',
  },
  fb_len3: {
    code: 'float fb_len3(float x, float y, float z) { return length(vec3(x, y, z)); }',
  },
  fb_dist2: {
    code: 'float fb_dist2(float x1, float y1, float x2, float y2) { return length(vec2(x2 - x1, y2 - y1)); }',
  },
  fb_dist3: {
    code: 'float fb_dist3(float x1, float y1, float z1, float x2, float y2, float z2) { return length(vec3(x2 - x1, y2 - y1, z2 - z1)); }',
  },
  fb_norm2x: {
    code: 'float fb_norm2x(float x, float y) { float l = length(vec2(x, y)); return l > 1e-9 ? x / l : 0.0; }',
  },
  fb_norm2y: {
    code: 'float fb_norm2y(float x, float y) { float l = length(vec2(x, y)); return l > 1e-9 ? y / l : 0.0; }',
  },
  fb_norm3x: {
    code: 'float fb_norm3x(float x, float y, float z) { float l = length(vec3(x, y, z)); return l > 1e-9 ? x / l : 0.0; }',
  },
  fb_norm3y: {
    code: 'float fb_norm3y(float x, float y, float z) { float l = length(vec3(x, y, z)); return l > 1e-9 ? y / l : 0.0; }',
  },
  fb_norm3z: {
    code: 'float fb_norm3z(float x, float y, float z) { float l = length(vec3(x, y, z)); return l > 1e-9 ? z / l : 0.0; }',
  },
  fb_cross3x: {
    code: 'float fb_cross3x(float ax, float ay, float az, float bx, float by, float bz) { return ay * bz - az * by; }',
  },
  fb_cross3y: {
    code: 'float fb_cross3y(float ax, float ay, float az, float bx, float by, float bz) { return az * bx - ax * bz; }',
  },
  fb_cross3z: {
    code: 'float fb_cross3z(float ax, float ay, float az, float bx, float by, float bz) { return ax * by - ay * bx; }',
  },
  fb_reflect2x: {
    code: 'float fb_reflect2x(float ix, float iy, float nx, float ny) { float nl = length(vec2(nx, ny)); float ux = nl > 1e-9 ? nx / nl : 0.0; float uy = nl > 1e-9 ? ny / nl : 0.0; float d = ix * ux + iy * uy; return ix - 2.0 * d * ux; }',
  },
  fb_reflect2y: {
    code: 'float fb_reflect2y(float ix, float iy, float nx, float ny) { float nl = length(vec2(nx, ny)); float ux = nl > 1e-9 ? nx / nl : 0.0; float uy = nl > 1e-9 ? ny / nl : 0.0; float d = ix * ux + iy * uy; return iy - 2.0 * d * uy; }',
  },
  fb_sd_sphere: {
    code: 'float fb_sd_sphere(float x, float y, float z, float r) { return length(vec3(x, y, z)) - r; }',
  },
  fb_sd_box: {
    code: `float fb_sd_box(float x, float y, float z, float bx, float by, float bz) {
  vec3 q = abs(vec3(x, y, z)) - vec3(bx, by, bz);
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}`,
  },
  fb_sd_round_box: {
    code: `float fb_sd_round_box(float x, float y, float z, float bx, float by, float bz, float r) {
  vec3 q = abs(vec3(x, y, z)) - vec3(bx, by, bz);
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}`,
  },
  fb_sd_torus: {
    code: `float fb_sd_torus(float x, float y, float z, float maj, float minR) {
  vec2 q = vec2(length(vec2(x, z)) - maj, y);
  return length(q) - minR;
}`,
  },
  fb_sd_cylinder: {
    code: `float fb_sd_cylinder(float x, float y, float z, float r, float h) {
  vec2 d = abs(vec2(length(vec2(x, z)), y)) - vec2(r, h);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}`,
  },
  fb_sd_octahedron: {
    code: `float fb_sd_octahedron(float x, float y, float z, float s) {
  vec3 p = abs(vec3(x, y, z));
  float m = p.x + p.y + p.z - s;
  vec3 q;
  if (3.0 * p.x < m) q = p.xyz;
  else if (3.0 * p.y < m) q = p.yzx;
  else if (3.0 * p.z < m) q = p.zxy;
  else return m * 0.57735027;
  float k = clamp(0.5 * (q.z - q.y + s), 0.0, s);
  return length(vec3(q.x, q.y - s + k, q.z - k));
}`,
  },
  fb_sd_capsule: {
    code: `float fb_sd_capsule(float px, float py, float pz, float ax, float ay, float az, float bx, float by, float bz, float r) {
  vec3 pa = vec3(px - ax, py - ay, pz - az);
  vec3 ba = vec3(bx - ax, by - ay, bz - az);
  float baba = dot(ba, ba);
  float h = baba > 1e-9 ? clamp(dot(pa, ba) / baba, 0.0, 1.0) : 0.0;
  return length(pa - ba * h) - r;
}`,
  },
  fb_sd_plane: {
    code: `float fb_sd_plane(float px, float py, float pz, float nx, float ny, float nz, float h) {
  vec3 n = vec3(nx, ny, nz);
  float l = length(n);
  if (l < 1e-9) return py + h;
  return dot(vec3(px, py, pz), n / l) + h;
}`,
  },
  fb_smin: {
    code: `float fb_smin(float a, float b, float k) {
  float kk = max(k, 1e-5);
  float h = clamp(0.5 + 0.5 * (b - a) / kk, 0.0, 1.0);
  return mix(b, a, h) - kk * h * (1.0 - h);
}`,
  },
  fb_smax: {
    code: `float fb_smax(float a, float b, float k) {
  float kk = max(k, 1e-5);
  float h = clamp(0.5 - 0.5 * (b - a) / kk, 0.0, 1.0);
  return mix(b, a, h) + kk * h * (1.0 - h);
}`,
  },
  fb_s_sub: {
    code: `float fb_s_sub(float d1, float d2, float k) {
  float kk = max(k, 1e-5);
  float h = clamp(0.5 - 0.5 * (d1 + d2) / kk, 0.0, 1.0);
  return mix(d1, -d2, h) + kk * h * (1.0 - h);
}`,
  },
  fb_op_rep: {
    deps: ['fb_mod'],
    code: `float fb_op_rep(float x, float c) {
  float ac = abs(c);
  if (ac < 1e-6) return x;
  return fb_mod(x + 0.5 * ac, ac) - 0.5 * ac;
}`,
  },
  fb_rot2x: {
    code: 'float fb_rot2x(float x, float y, float a) { return x * cos(a) - y * sin(a); }',
  },
  fb_rot2y: {
    code: 'float fb_rot2y(float x, float y, float a) { return x * sin(a) + y * cos(a); }',
  },
  fb_midi_hz: {
    code: 'float fb_midi_hz(float note) { return 440.0 * pow(2.0, (clamp(note, -24.0, 148.0) - 69.0) / 12.0); }',
  },
  fb_db_lin: {
    code: 'float fb_db_lin(float db) { return pow(10.0, clamp(db, -120.0, 48.0) / 20.0); }',
  },
  fb_lin_db: {
    code: 'float fb_lin_db(float amp) { return 20.0 * log(max(abs(amp), 1e-6)) / 2.302585092994046; }',
  },
  fb_soft_clip: {
    code: `float fb_soft_clip(float x, float drive) {
  float d = max(abs(drive), 1e-4);
  float norm = tanh(d);
  return tanh(x * d) / (norm > 1e-4 ? norm : 1.0);
}`,
  },
  fb_fold: {
    deps: ['fb_mod'],
    code: `float fb_fold(float x, float gain) {
  float t = fb_mod(x * gain + 1.0, 4.0);
  return t <= 2.0 ? t - 1.0 : 3.0 - t;
}`,
  },
  fb_bitcrush: {
    code: `float fb_bitcrush(float x, float bits) {
  float levels = pow(2.0, clamp(bits, 1.0, 16.0) - 1.0);
  return floor(clamp(x, -1.0, 1.0) * levels + 0.5) / levels;
}`,
  },
  fb_quantize: {
    code: `float fb_quantize(float x, float steps) {
  float s = max(abs(steps), 1e-6);
  return floor(x * s + 0.5) / s;
}`,
  },
  fb_cheby: {
    deps: ['fb_acos'],
    code: 'float fb_cheby(float x, float n) { return cos(n * fb_acos(x)); }',
  },
  fb_phasor: {
    code: 'float fb_phasor(float freq, float t) { return fract(freq * t); }',
  },
  fb_fm_osc: {
    deps: ['FB_TAU'],
    code: 'float fb_fm_osc(float t, float fc, float fm, float idx) { return sin(FB_TAU * fc * t + idx * sin(FB_TAU * fm * t)); }',
  },
  fb_env_ar: {
    deps: ['fb_exp'],
    code: `float fb_env_ar(float t, float a, float r) {
  if (t < 0.0) return 0.0;
  float atk = max(a, 1e-4);
  float rel = max(r, 1e-4);
  if (t < atk) return t / atk;
  return fb_exp(-(t - atk) / rel);
}`,
  },
  fb_euclid: {
    deps: ['fb_mod'],
    code: `float fb_euclid(float stepIdx, float pulses, float steps) {
  float n = max(1.0, floor(abs(steps)));
  float k = clamp(floor(abs(pulses)), 0.0, n);
  if (k <= 0.0) return 0.0;
  if (k >= n) return 1.0;
  float s = floor(fb_mod(stepIdx, n));
  return floor((s * k) / n) != floor(((s - 1.0) * k) / n) ? 1.0 : 0.0;
}`,
  },
  fb_pan_l: {
    deps: ['FB_PI'],
    code: 'float fb_pan_l(float p) { return cos((clamp(p, -1.0, 1.0) * 0.5 + 0.5) * FB_PI * 0.5); }',
  },
  fb_pan_r: {
    deps: ['FB_PI'],
    code: 'float fb_pan_r(float p) { return sin((clamp(p, -1.0, 1.0) * 0.5 + 0.5) * FB_PI * 0.5); }',
  },
  fb_hsv_to_rgb: {
    code: `vec3 fb_hsv_to_rgb(float h, float s, float v) {
  float hue = fract(h);
  float sat = clamp(s, 0.0, 1.0);
  float val = clamp(v, 0.0, 1.0);
  vec3 k = clamp(abs(mod(hue * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return val * mix(vec3(1.0), k, sat);
}`,
  },
  fb_hue2rgb: {
    code: `float fb_hue2rgb(float p, float q, float t) {
  float tt = t;
  if (tt < 0.0) tt += 1.0;
  if (tt > 1.0) tt -= 1.0;
  if (tt < 1.0 / 6.0) return p + (q - p) * 6.0 * tt;
  if (tt < 0.5) return q;
  if (tt < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - tt) * 6.0;
  return p;
}`,
  },
  fb_hsl_to_rgb: {
    deps: ['fb_hue2rgb'],
    code: `vec3 fb_hsl_to_rgb(float h, float s, float l) {
  float hue = fract(h);
  float sat = clamp(s, 0.0, 1.0);
  float lig = clamp(l, 0.0, 1.0);
  if (sat == 0.0) return vec3(lig);
  float q = lig < 0.5 ? lig * (1.0 + sat) : lig + sat - lig * sat;
  float p = 2.0 * lig - q;
  return vec3(
    fb_hue2rgb(p, q, hue + 1.0 / 3.0),
    fb_hue2rgb(p, q, hue),
    fb_hue2rgb(p, q, hue - 1.0 / 3.0)
  );
}`,
  },
  fb_yuv_to_rgb: {
    code: `vec3 fb_yuv_to_rgb(float y, float u, float v) {
  return clamp(vec3(
    y + 1.13983 * v,
    y - 0.39465 * u - 0.5806 * v,
    y + 2.03211 * u
  ), 0.0, 1.0);
}`,
  },
  fb_cmyk_to_rgb: {
    code: `vec3 fb_cmyk_to_rgb(float c, float m, float y, float k) {
  float invK = 1.0 - clamp(k, 0.0, 1.0);
  return clamp(vec3(
    (1.0 - clamp(c, 0.0, 1.0)) * invK,
    (1.0 - clamp(m, 0.0, 1.0)) * invK,
    (1.0 - clamp(y, 0.0, 1.0)) * invK
  ), 0.0, 1.0);
}`,
  },
  fb_hex_to_rgb: {
    code: `vec3 fb_hex_to_rgb(float h) {
  float v = clamp(floor(h), 0.0, 16777215.0);
  float r = floor(v / 65536.0);
  float rem = v - r * 65536.0;
  float g = floor(rem / 256.0);
  float b = rem - g * 256.0;
  return clamp(vec3(r, g, b) / 255.0, 0.0, 1.0);
}`,
  },
  fb_remap: {
    code: `float fb_remap(float v, float a, float b, float c, float d) {
  float span = b - a;
  if (abs(span) < 1e-12) return c;
  return c + ((v - a) / span) * (d - c);
}`,
  },
  fb_spectrum: {
    code: `vec3 fb_spectrum(float nm) {
  float w = clamp(nm, 380.0, 780.0);
  float r = 0.0; float g = 0.0; float b = 0.0;
  if (w < 440.0) { r = -(w - 440.0) / 60.0; b = 1.0; }
  else if (w < 490.0) { g = (w - 440.0) / 50.0; b = 1.0; }
  else if (w < 510.0) { g = 1.0; b = -(w - 510.0) / 20.0; }
  else if (w < 580.0) { r = (w - 510.0) / 70.0; g = 1.0; }
  else if (w < 645.0) { r = 1.0; g = -(w - 645.0) / 65.0; }
  else { r = 1.0; }
  float att = 1.0;
  if (w < 420.0) att = 0.3 + 0.7 * (w - 380.0) / 40.0;
  else if (w > 700.0) att = 0.3 + 0.7 * (780.0 - w) / 80.0;
  return pow(clamp(vec3(r, g, b) * att, 0.0, 1.0), vec3(0.8));
}`,
  },
  fb_thin_film: {
    deps: ['FB_TAU'],
    code: `vec3 fb_thin_film(float thicknessNm, float cosTheta, float ior) {
  float c = clamp(abs(cosTheta), 0.0, 1.0);
  float n = max(1.0, ior);
  float sin2 = max(0.0, 1.0 - c * c) / (n * n);
  float cosT = sqrt(max(0.0, 1.0 - sin2));
  float opd = 2.0 * n * max(0.0, thicknessNm) * cosT;
  return vec3(
    0.5 - 0.5 * cos(FB_TAU * opd / 650.0),
    0.5 - 0.5 * cos(FB_TAU * opd / 532.0),
    0.5 - 0.5 * cos(FB_TAU * opd / 450.0)
  );
}`,
  },
  fb_fresnel: {
    code: `float fb_fresnel(float cosTheta, float f0) {
  float c = clamp(cosTheta, 0.0, 1.0);
  float f = clamp(f0, 0.0, 1.0);
  float m = 1.0 - c;
  float m2 = m * m;
  return f + (1.0 - f) * m2 * m2 * m;
}`,
  },
  fb_caustics: {
    code: `float fb_caustics(float x, float y, float t, float scale) {
  float s = scale > 0.0 ? scale : 2.0;
  float px = x * s; float py = y * s; float acc = 0.0;
  for (int i = 1; i <= 3; i++) {
    float fi = float(i);
    float nx = px + 0.65 * sin(py * 1.7 + t * (0.9 + fi * 0.2));
    float ny = py + 0.65 * cos(px * 1.7 - t * (0.7 + fi * 0.15));
    float v = 1.0 - abs(sin(nx + ny));
    float v2 = v * v;
    acc += (v2 * v2) / fi;
    px = nx * 1.32; py = ny * 1.32;
  }
  return clamp(acc * 0.85, 0.0, 1.0);
}`,
  },
  fb_curve_audio: {
    code: `float fb_curve_audio(float x, float y, float pan) {
  float p = clamp(pan, -1.0, 1.0);
  return x * (0.5 - 0.5 * p) + y * (0.5 + 0.5 * p);
}`,
  },
};

function emitUsedHelpers(bodyCode: string): string {
  const neededConsts = new Set<string>();
  const neededHelpers = new Set<string>();

  const requireSymbol = (sym: string) => {
    if (sym in GLSL_CONST_DEFS) {
      neededConsts.add(sym);
      return;
    }
    if (neededHelpers.has(sym)) return;
    const def = GLSL_HELPER_DEFS[sym];
    if (!def) return;
    neededHelpers.add(sym);
    def.deps?.forEach(requireSymbol);
  };

  for (const sym of Object.keys(GLSL_CONST_DEFS)) {
    if (bodyCode.includes(sym)) requireSymbol(sym);
  }
  for (const sym of Object.keys(GLSL_HELPER_DEFS)) {
    if (bodyCode.includes(`${sym}(`)) requireSymbol(sym);
  }

  // Emit constants first, then helpers in dependency-safe order
  const lines: string[] = [];
  for (const sym of Object.keys(GLSL_CONST_DEFS)) {
    if (neededConsts.has(sym)) lines.push(GLSL_CONST_DEFS[sym]);
  }
  const emitted = new Set<string>();
  const emitHelper = (sym: string) => {
    if (emitted.has(sym) || !neededHelpers.has(sym)) return;
    const def = GLSL_HELPER_DEFS[sym];
    if (!def) return;
    def.deps?.forEach((d) => {
      if (d in GLSL_HELPER_DEFS) emitHelper(d);
    });
    emitted.add(sym);
    lines.push(def.code);
  };
  for (const sym of Object.keys(GLSL_HELPER_DEFS)) {
    emitHelper(sym);
  }
  return lines.join('\n');
}

function hasLoopControl(list: FbmslOperation[]): boolean {
  for (const op of list) {
    if (op.kind === 'break' || op.kind === 'continue') return true;
    if (op.kind === 'if') {
      if (op.branches?.some((br) => hasLoopControl(br.body))) return true;
      if (op.elseBody && hasLoopControl(op.elseBody)) return true;
    }
    // Nested loops own their own break/continue
  }
  return false;
}

function getExactEarlyExitGuard(op: FbmslOperation): {
  condition: FbmslExpr;
  body: FbmslOperation[];
} | null {
  if (op.kind !== 'for' || !op.loop || !op.body || op.body.length !== 1) return null;
  if (hasLoopControl(op.body)) return null;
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
  return { condition: cond, body: inner.branches[0].body };
}

/**
 * Compiles an FBMSL visual-field program AST directly into an optimized GLSL ES 3.00
 * fragment shader with dead-helper elimination, strength reduction, and loop early exits.
 */
export function compileFbmslToGlsl(
  inputProgram: FbmslProgram,
  options: GlslCompileOptions = {}
): GlslCompileResult {
  let rawProgram: FbmslProgram;
  let program: FbmslProgram;
  if (options.skipOptimize) {
    rawProgram = getLoweredProgram(inputProgram);
    program = rawProgram;
  } else {
    const cached = getLoweredAndOptimized(inputProgram);
    rawProgram = cached.lowered;
    program = cached.optimized.program;
  }

  if (program.render.mode !== 'visual' && program.render.mode !== 'av') {
    return {
      success: false,
      fragmentShader: null,
      paramNames: [],
      error: 'GLSL shader compiler targets visual and audiovisual programs.',
    };
  }

  const cs = program.init.identity.colorSpace.toUpperCase();
  if (!['RGB', 'RGBA', 'HSV', 'HSL', 'YUV', 'CMYK', 'HEX', 'GRAY'].includes(cs)) {
    return {
      success: false,
      fragmentShader: null,
      paramNames: [],
      error: `Colour space '${cs}' is not natively supported in GLSL backend.`,
    };
  }

  const paramNames = program.init.params.map((p) => p.name);
  const paramUniformMap = new Map<string, string>();
  paramNames.forEach((name, idx) => {
    paramUniformMap.set(name, `u_p${idx}`);
  });

  const fastMath = Boolean(program.render.fastMath);

  const fnMap = new Map<string, FbmslFunctionDecl>();
  for (const fn of program.process.functions) {
    fnMap.set(fn.name, fn);
  }

  const paletteNames = new Map<string, string>();
  const paletteHelperLines: string[] = [];
  for (const pal of program.init.palettes ?? []) {
    const fnName = `fb_pal_${pal.name.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    paletteNames.set(pal.name, fnName);
    const stops = [...pal.stops].sort((a, b) => a.pos - b.pos);
    if (stops.length === 0) {
      paletteHelperLines.push(`vec3 ${fnName}(float t) { return vec3(0.0); }`);
    } else if (stops.length === 1) {
      const s = stops[0];
      paletteHelperLines.push(
        `vec3 ${fnName}(float t) { return vec3(${glslFloat(s.r)}, ${glslFloat(s.g)}, ${glslFloat(s.b)}); }`
      );
    } else if (stops.length === 2) {
      const a = stops[0];
      const b = stops[1];
      const invSpan = 1 / Math.max(b.pos - a.pos, 1e-6);
      paletteHelperLines.push(
        `vec3 ${fnName}(float t) { return mix(vec3(${glslFloat(a.r)}, ${glslFloat(a.g)}, ${glslFloat(a.b)}), vec3(${glslFloat(b.r)}, ${glslFloat(b.g)}, ${glslFloat(b.b)}), clamp((t - ${glslFloat(a.pos)}) * ${glslFloat(invSpan)}, 0.0, 1.0)); }`
      );
    } else if (stops.length === 3) {
      const a = stops[0];
      const b = stops[1];
      const c = stops[2];
      const inv0 = 1 / Math.max(b.pos - a.pos, 1e-6);
      const inv1 = 1 / Math.max(c.pos - b.pos, 1e-6);
      paletteHelperLines.push(
        `vec3 ${fnName}(float t) { float f0 = clamp((t - ${glslFloat(a.pos)}) * ${glslFloat(inv0)}, 0.0, 1.0); float f1 = clamp((t - ${glslFloat(b.pos)}) * ${glslFloat(inv1)}, 0.0, 1.0); return mix(mix(vec3(${glslFloat(a.r)}, ${glslFloat(a.g)}, ${glslFloat(a.b)}), vec3(${glslFloat(b.r)}, ${glslFloat(b.g)}, ${glslFloat(b.b)}), f0), vec3(${glslFloat(c.r)}, ${glslFloat(c.g)}, ${glslFloat(c.b)}), f1); }`
      );
    } else {
      const lines: string[] = [`vec3 ${fnName}(float t) {`, '  float tt = clamp(t, 0.0, 1.0);'];
      const first = stops[0];
      lines.push(
        `  if (tt <= ${glslFloat(first.pos)}) return vec3(${glslFloat(first.r)}, ${glslFloat(first.g)}, ${glslFloat(first.b)});`
      );
      for (let i = 0; i < stops.length - 1; i++) {
        const a = stops[i];
        const b = stops[i + 1];
        const span = Math.max(b.pos - a.pos, 1e-6);
        lines.push(`  if (tt <= ${glslFloat(b.pos)}) {`);
        lines.push(`    float f = clamp((tt - ${glslFloat(a.pos)}) / ${glslFloat(span)}, 0.0, 1.0);`);
        lines.push(
          `    return mix(vec3(${glslFloat(a.r)}, ${glslFloat(a.g)}, ${glslFloat(a.b)}), vec3(${glslFloat(b.r)}, ${glslFloat(b.g)}, ${glslFloat(b.b)}), f);`
        );
        lines.push('  }');
      }
      const last = stops[stops.length - 1];
      lines.push(
        `  return vec3(${glslFloat(last.r)}, ${glslFloat(last.g)}, ${glslFloat(last.b)});`
      );
      lines.push('}');
      paletteHelperLines.push(lines.join('\n'));
    }
  }

  const declaredBuffers = program.process.buffers ?? [];
  const declaredBufferSet = new Set(declaredBuffers.map((b) => b.name));

  const AUDIO_REACTIVE_UNIFORMS = new Set(['rms', 'bass', 'mid', 'high']);
  const VEC_CALL_NAMES = new Set([
    'vec2', 'vec3', 'vec4', 'rgb', 'rgba', 'hsv', 'hsl', 'yuv', 'cmyk', 'hex', 'gray',
    'spectrum', 'thin_film', 'palette', 'gradient', 'prev_frame', 'prev_frame_uv',
    'history', 'history_uv', 'optical_flow', 'flow_warp', 'sample_img',
    'sample_buf', 'sample_buf_uv', 'audio_view',
  ]);
  const SWIZZLE_RE = /^[xyzwrgba]{1,4}$/;
  const normSwiz = (s: string): string =>
    s.replace(/r/g, 'x').replace(/g/g, 'y').replace(/b/g, 'z').replace(/a/g, 'w');
  const stateDecls = program.init.states ?? [];
  const stateNameSet = new Set(stateDecls.map((st) => st.name));

  // Pre-compute hoistable pure user functions (topologically ordered)
  const hoistablePureFns = getHoistablePureFunctions(program, new Set(paramNames));
  const hoistedFnMap = new Map<string, string>();
  const hoistedFnDefs = new Map<string, string>();
  const hoistedFnDeps = new Map<string, string[]>();
  const safeHoistName = (name: string): string => {
    const cleaned = name.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^_+/, '').replace(/__+/g, '_');
    return `fb_fn_${cleaned || 'fn'}`;
  };

  // Optional frame-invariant uniform hoisting
  const frameUniformSpecs: FrameUniformSpec[] = options.hoistFrameUniforms
    ? collectFrameInvariantInitVars(program, new Set(hoistablePureFns.map((f) => f.name)))
    : [];
  const frameUniformMap = new Map<string, string>();
  for (const spec of frameUniformSpecs) frameUniformMap.set(spec.varName, spec.uniformName);

  const compilePass = (passName: string, passOps: FbmslOperation[], isMainPass: boolean): GlslPassSpec => {
    let preStmts: string[] = [];
    let tempCounter = 0;
    const declaredLocals = new Set<string>();
    const varArrayMeta = new Map<string, { glslName: string; length: number }>();
    const varVecMeta = new Map<string, { glslName: string; dim: number }>();
    const loopStepStack: Array<{ lv: string; stepVar: string; isNativeFor?: boolean }> = [];
    const rangeEnv = new Map<string, RangeInfo>();
    const boolVars = new Set<string>();
    let allowHoistEmit = true;

    let usesFeedback = false;
    let usesHistoryLocal = false;
    let usesAudioReactive = false;
    let usesImageInput = false;
    let usesAudioScope = false;
    const usedBuffers: string[] = [];
    const registerBuf = (name: string): number => {
      const existing = usedBuffers.indexOf(name);
      if (existing >= 0) return existing;
      usedBuffers.push(name);
      return usedBuffers.length - 1;
    };

  const memberChannelIndex = (prop: string): number => {
    switch (prop) {
      case 'x':
      case 'r': return 0;
      case 'y':
      case 'g': return 1;
      case 'z':
      case 'b': return 2;
      case 'w':
      case 'a': return 3;
      default: return -1;
    }
  };

  const emitExprTo = (
    expr: FbmslExpr,
    bindings: Map<string, string>,
    scopeSet: Set<string>,
    depth: number
  ): { code: string; stmts: string[] } => {
    const prev = preStmts;
    const local: string[] = [];
    preStmts = local;
    const code = emitExpr(expr, bindings, scopeSet, depth);
    preStmts = prev;
    return { code, stmts: local };
  };

  const NEGATE_CMP: Record<string, string> = {
    '<': '>=',
    '<=': '>',
    '>': '<=',
    '>=': '<',
    '==': '!=',
    '!=': '==',
  };

  const emitBoolExpr = (
    expr: FbmslExpr,
    bindings: Map<string, string>,
    scopeSet: Set<string>,
    depth = 0,
    negate = false
  ): string => {
    if (depth > 48) return negate ? 'true' : 'false';
    if (expr.type === 'ident' && boolVars.has(expr.name) && !bindings.has(expr.name)) {
      const id = safeIdent(expr.name);
      return negate ? `(!${id})` : id;
    }
    if (expr.type === 'unary' && expr.op === '!') {
      return emitBoolExpr(expr.operand, bindings, scopeSet, depth + 1, !negate);
    }
    if (expr.type === 'binary') {
      if (expr.op in NEGATE_CMP) {
        const l = emitExpr(expr.left, bindings, scopeSet, depth + 1);
        const r = emitExpr(expr.right, bindings, scopeSet, depth + 1);
        const opStr = negate ? NEGATE_CMP[expr.op] : expr.op;
        return `((${l}) ${opStr} (${r}))`;
      }
      if (expr.op === '&&' || expr.op === '||') {
        const l = emitBoolExpr(expr.left, bindings, scopeSet, depth + 1, negate);
        const right = emitBoolExprTo(expr.right, bindings, scopeSet, depth + 1, negate);
        if (right.stmts.length === 0) {
          const opStr = negate ? (expr.op === '&&' ? '||' : '&&') : expr.op;
          return `((${l}) ${opStr} (${right.code}))`;
        }
      }
    }
    const v = emitExpr(expr, bindings, scopeSet, depth + 1);
    return `((${v}) ${negate ? '==' : '!='} 0.0)`;
  };

  const emitBoolExprTo = (
    expr: FbmslExpr,
    bindings: Map<string, string>,
    scopeSet: Set<string>,
    depth: number,
    negate = false
  ): { code: string; stmts: string[] } => {
    const prev = preStmts;
    const local: string[] = [];
    preStmts = local;
    const code = emitBoolExpr(expr, bindings, scopeSet, depth, negate);
    preStmts = prev;
    return { code, stmts: local };
  };

  const emitVec4ForExpr = (
    expr: FbmslExpr,
    bindings: Map<string, string>,
    scopeSet: Set<string>,
    depth: number
  ): { code: string; dim: number } | null => {
    if (expr.type === 'ident') {
      const vm = varVecMeta.get(expr.name);
      if (vm) return { code: vm.glslName, dim: vm.dim };
      if (stateNameSet.has(expr.name)) {
        const st = stateDecls.find((s) => s.name === expr.name)!;
        return { code: `u_state_${st.name.replace(/[^a-zA-Z0-9_]/g, '_')}`, dim: st.dim };
      }
      return null;
    }
    if (expr.type === 'member' && SWIZZLE_RE.test(expr.property)) {
      const base = emitVec4ForExpr(expr.object, bindings, scopeSet, depth + 1);
      if (base) {
        const sw = normSwiz(expr.property);
        const pad = sw.length === 1 ? `vec4(${base.code}.${sw}, 0.0, 0.0, 1.0)`
          : sw.length === 2 ? `vec4((${base.code}).${sw}, 0.0, 1.0)`
          : sw.length === 3 ? `vec4((${base.code}).${sw}, 1.0)`
          : `(${base.code}).${sw}`;
        return { code: pad, dim: sw.length };
      }
    }
    if (expr.type !== 'call' || !VEC_CALL_NAMES.has(expr.name)) return null;
    if (expr.name === 'palette' || expr.name === 'gradient') {
      const palArg = expr.args[0];
      const palFn = palArg?.type === 'ident' ? paletteNames.get(palArg.name) : undefined;
      const tCode = expr.args[1] ? emitExpr(expr.args[1], bindings, scopeSet, depth + 1) : '0.0';
      if (!palFn) return { code: 'vec4(0.0, 0.0, 0.0, 1.0)', dim: 3 };
      return { code: `vec4(${palFn}(${tCode}), 1.0)`, dim: 3 };
    }
    const a = expr.args.map((arg) => emitExpr(arg, bindings, scopeSet, depth + 1));
    if (expr.name === 'vec2') {
      return { code: `vec4(${a[0] ?? '0.0'}, ${a[1] ?? '0.0'}, 0.0, 1.0)`, dim: 2 };
    }
    if (expr.name === 'vec3' || expr.name === 'rgb') {
      return { code: `vec4(${a[0] ?? '0.0'}, ${a[1] ?? '0.0'}, ${a[2] ?? '0.0'}, 1.0)`, dim: 3 };
    }
    if (expr.name === 'rgba' || expr.name === 'vec4') {
      return { code: `vec4(${a[0] ?? '0.0'}, ${a[1] ?? '0.0'}, ${a[2] ?? '0.0'}, ${a[3] ?? '1.0'})`, dim: 4 };
    }
    if (expr.name === 'spectrum') {
      return { code: `vec4(fb_spectrum(${a[0] ?? '550.0'}), 1.0)`, dim: 3 };
    }
    if (expr.name === 'thin_film') {
      return { code: `vec4(fb_thin_film(${a[0] ?? '300.0'}, ${a[1] ?? '1.0'}, ${a[2] ?? '1.38'}), 1.0)`, dim: 3 };
    }
    if (expr.name === 'history') {
      usesFeedback = true;
      usesHistoryLocal = true;
      return { code: `fb_prev_frame(${a[1] ?? 'v_x'}, ${a[2] ?? 'v_y'})`, dim: 4 };
    }
    if (expr.name === 'history_uv' || expr.name === 'flow_warp') {
      usesFeedback = true;
      usesHistoryLocal = true;
      return { code: `fb_prev_frame_uv(${a[1] ?? 'v_u'}, ${a[2] ?? 'v_v'})`, dim: 4 };
    }
    if (expr.name === 'optical_flow') {
      usesFeedback = true;
      usesHistoryLocal = true;
      return { code: 'vec4(0.0, 0.0, 0.0, 1.0)', dim: 2 };
    }
    if (expr.name === 'gray') {
      const g = a[0] ?? '0.0';
      return { code: `vec4(${g}, ${g}, ${g}, 1.0)`, dim: 3 };
    }
    if (expr.name === 'hsv') {
      return { code: `vec4(fb_hsv_to_rgb(${a[0] ?? '0.0'}, ${a[1] ?? '0.0'}, ${a[2] ?? '0.0'}), 1.0)`, dim: 3 };
    }
    if (expr.name === 'hsl') {
      return { code: `vec4(fb_hsl_to_rgb(${a[0] ?? '0.0'}, ${a[1] ?? '0.0'}, ${a[2] ?? '0.0'}), 1.0)`, dim: 3 };
    }
    if (expr.name === 'yuv') {
      return { code: `vec4(fb_yuv_to_rgb(${a[0] ?? '0.0'}, ${a[1] ?? '0.0'}, ${a[2] ?? '0.0'}), 1.0)`, dim: 3 };
    }
    if (expr.name === 'cmyk') {
      return { code: `vec4(fb_cmyk_to_rgb(${a[0] ?? '0.0'}, ${a[1] ?? '0.0'}, ${a[2] ?? '0.0'}, ${a[3] ?? '0.0'}), 1.0)`, dim: 3 };
    }
    if (expr.name === 'hex') {
      return { code: `vec4(fb_hex_to_rgb(${a[0] ?? '0.0'}), 1.0)`, dim: 3 };
    }
    if (expr.name === 'prev_frame') {
      usesFeedback = true;
      return { code: `fb_prev_frame(${a[0] ?? '0.0'}, ${a[1] ?? '0.0'})`, dim: 4 };
    }
    if (expr.name === 'prev_frame_uv') {
      usesFeedback = true;
      return { code: `fb_prev_frame_uv(${a[0] ?? '0.0'}, ${a[1] ?? '0.0'})`, dim: 4 };
    }
    if (expr.name === 'sample_img') {
      usesImageInput = true;
      return { code: `fb_sample_img(${a[0] ?? '0.0'}, ${a[1] ?? '0.0'})`, dim: 4 };
    }
    if (expr.name === 'audio_view') {
      usesAudioScope = true;
      return { code: `fb_audio_view(${a[0] ?? 'v_u'}, ${a[1] ?? 'v_v'}, ${a[2] ?? '0.0'})`, dim: 4 };
    }
    if (expr.name === 'sample_buf' || expr.name === 'sample_buf_uv') {
      const bufArg = expr.args[0];
      if (bufArg?.type === 'ident' && declaredBufferSet.has(bufArg.name)) {
        const idx = registerBuf(bufArg.name);
        const c1 = expr.args[1] ? emitExpr(expr.args[1], bindings, scopeSet, depth + 1) : '0.0';
        const c2 = expr.args[2] ? emitExpr(expr.args[2], bindings, scopeSet, depth + 1) : '0.0';
        const fn = expr.name === 'sample_buf_uv' ? `fb_sample_buf_uv_${idx}` : `fb_sample_buf_${idx}`;
        return { code: `${fn}(${c1}, ${c2})`, dim: 4 };
      }
      return { code: 'vec4(0.0, 0.0, 0.0, 1.0)', dim: 4 };
    }
    return null;
  };

  const emitExpr = (
    expr: FbmslExpr,
    bindings: Map<string, string>,
    scopeSet: Set<string>,
    depth = 0
  ): string => {
    if (depth > 48) return '0.0';
    switch (expr.type) {
      case 'number':
        return glslFloat(expr.value);

      case 'string':
        return '0.0';

      case 'ident': {
        const local = bindings.get(expr.name);
        if (local) return local;
        if (expr.name in MATH_CONSTANTS) {
          switch (expr.name) {
            case 'PI': return 'FB_PI';
            case 'TAU': return 'FB_TAU';
            case 'E': return 'FB_E';
            case 'PHI': return 'FB_PHI';
          }
          return glslFloat(MATH_CONSTANTS[expr.name]);
        }
        const pUni = paramUniformMap.get(expr.name);
        if (pUni) return pUni;
        const fuUni = frameUniformMap.get(expr.name);
        if (fuUni) return fuUni;
        if (
          expr.name === 'x' || expr.name === 'y' || expr.name === 'u' || expr.name === 'v' ||
          expr.name === 't' || expr.name === 'time' || expr.name === 'frame' ||
          expr.name === 'r' || expr.name === 'theta' ||
          expr.name === 'i' || expr.name === 'sr' || expr.name === 'dur'
        ) {
          return safeIdent(expr.name);
        }
        if (boolVars.has(expr.name)) {
          return `(${safeIdent(expr.name)} ? 1.0 : 0.0)`;
        }
        if (scopeSet.has(expr.name) || declaredLocals.has(expr.name)) {
          return safeIdent(expr.name);
        }
        if (AUDIO_REACTIVE_UNIFORMS.has(expr.name)) {
          usesAudioReactive = true;
          return `u_${expr.name}`;
        }
        if (expr.name === 'has_img') {
          usesImageInput = true;
          return 'u_hasUserTex';
        }
        if (stateNameSet.has(expr.name)) {
          return `u_state_${expr.name.replace(/[^a-zA-Z0-9_]/g, '_')}.x`;
        }
        return '0.0';
      }

      case 'unary': {
        const inner = emitExpr(expr.operand, bindings, scopeSet, depth + 1);
        if (expr.op === '-') {
          if (expr.operand.type === 'number' && expr.operand.value >= 0) return `-${inner}`;
          if (expr.operand.type === 'ident') return `(-${inner})`;
          return `(-(${inner}))`;
        }
        return `((${inner}) == 0.0 ? 1.0 : 0.0)`;
      }

      case 'binary': {
        if (expr.op === '&&' || expr.op === '||') {
          const l = emitBoolExpr(expr.left, bindings, scopeSet, depth + 1);
          const right = emitBoolExprTo(expr.right, bindings, scopeSet, depth + 1);
          if (right.stmts.length > 0) {
            const tmp = `tmp_sc${tempCounter++}`;
            if (expr.op === '&&') {
              preStmts.push(`  float ${tmp} = 0.0;`);
              preStmts.push(`  if (${l}) {`);
              for (const s of right.stmts) preStmts.push(`  ${s}`);
              preStmts.push(`    ${tmp} = (${right.code}) ? 1.0 : 0.0;`);
              preStmts.push('  }');
            } else {
              preStmts.push(`  float ${tmp} = 1.0;`);
              preStmts.push(`  if (!(${l})) {`);
              for (const s of right.stmts) preStmts.push(`  ${s}`);
              preStmts.push(`    ${tmp} = (${right.code}) ? 1.0 : 0.0;`);
              preStmts.push('  }');
            }
            return tmp;
          }
          return expr.op === '&&'
            ? `(((${l}) && (${right.code})) ? 1.0 : 0.0)`
            : `(((${l}) || (${right.code})) ? 1.0 : 0.0)`;
        }

        const l = emitExpr(expr.left, bindings, scopeSet, depth + 1);
        const r = emitExpr(expr.right, bindings, scopeSet, depth + 1);
        const lAtom = expr.left.type === 'ident' || (expr.left.type === 'number' && expr.left.value >= 0) ? l : `(${l})`;
        const rAtom = expr.right.type === 'ident' || (expr.right.type === 'number' && expr.right.value >= 0) ? r : `(${r})`;
        switch (expr.op) {
          case '+': return `(${lAtom} + ${rAtom})`;
          case '-': return `(${lAtom} - ${rAtom})`;
          case '*': return `(${lAtom} * ${rAtom})`;
          case '/':
            // Strength reduction: multiply by reciprocal for non-zero literal divisors
            if (expr.right.type === 'number' && expr.right.value !== 0 && Number.isFinite(expr.right.value)) {
              return `(${lAtom} * ${glslFloat(1 / expr.right.value)})`;
            }
            if (fastMath || isNonZeroExpr(expr.right, rangeEnv)) {
              return `(${lAtom} / ${rAtom})`;
            }
            return `fb_div(${l}, ${r})`;
          case '%':
            if (expr.right.type === 'number' && expr.right.value === 1) {
              return `fract(${l})`;
            }
            if (fastMath || (isNonNegativeExpr(expr.left, rangeEnv) && isStrictlyPositiveExpr(expr.right, rangeEnv))) {
              return `mod(${l}, ${r})`;
            }
            return `fb_mod(${l}, ${r})`;
          case '^':
            if (expr.right.type === 'number') {
              const ev = expr.right.value;
              if (ev === 0) return '1.0';
              if (ev === 1) return l;
              if (ev === -1) {
                return fastMath || isNonZeroExpr(expr.left, rangeEnv)
                  ? `(1.0 / ${lAtom})`
                  : `fb_div(1.0, ${l})`;
              }
              if (ev === 0.5) {
                return fastMath || isNonNegativeExpr(expr.left, rangeEnv)
                  ? `sqrt(${l})`
                  : `sqrt(max(${l}, 0.0))`;
              }
              if (ev === 2 && (expr.left.type === 'ident' || expr.left.type === 'number')) {
                return `(${lAtom} * ${lAtom})`;
              }
              if (ev === 3 && (expr.left.type === 'ident' || expr.left.type === 'number')) {
                return `(${lAtom} * ${lAtom} * ${lAtom})`;
              }
              if (ev === 4 && (expr.left.type === 'ident' || expr.left.type === 'number')) {
                return `(${lAtom} * ${lAtom} * ${lAtom} * ${lAtom})`;
              }
            }
            if (fastMath || isNonNegativeExpr(expr.left, rangeEnv)) {
              return `pow(${l}, ${r})`;
            }
            return `fb_pow(${l}, ${r})`;
          case '<': return `((${l}) < (${r}) ? 1.0 : 0.0)`;
          case '<=': return `((${l}) <= (${r}) ? 1.0 : 0.0)`;
          case '>': return `((${l}) > (${r}) ? 1.0 : 0.0)`;
          case '>=': return `((${l}) >= (${r}) ? 1.0 : 0.0)`;
          case '==': return `((${l}) == (${r}) ? 1.0 : 0.0)`;
          case '!=': return `((${l}) != (${r}) ? 1.0 : 0.0)`;
        }
        return '0.0';
      }

      case 'ternary': {
        const c = emitBoolExpr(expr.condition, bindings, scopeSet, depth + 1);
        const cons = emitExprTo(expr.consequent, bindings, scopeSet, depth + 1);
        const alt = emitExprTo(expr.alternate, bindings, scopeSet, depth + 1);
        if (cons.stmts.length > 0 || alt.stmts.length > 0) {
          const tmp = `tmp_tn${tempCounter++}`;
          preStmts.push(`  float ${tmp} = 0.0;`);
          preStmts.push(`  if (${c}) {`);
          for (const s of cons.stmts) preStmts.push(`  ${s}`);
          preStmts.push(`    ${tmp} = ${cons.code};`);
          preStmts.push('  } else {');
          for (const s of alt.stmts) preStmts.push(`  ${s}`);
          preStmts.push(`    ${tmp} = ${alt.code};`);
          preStmts.push('  }');
          return tmp;
        }
        return `(${c} ? (${cons.code}) : (${alt.code}))`;
      }

      case 'array': {
        const n = expr.elements.length;
        if (n === 0) return '0.0';
        const elems = expr.elements.map((el) => emitExpr(el, bindings, scopeSet, depth + 1));
        const arrName = `tmp_arr${tempCounter++}`;
        preStmts.push(`  float ${arrName}[${n}] = float[${n}](${elems.join(', ')});`);
        return `${arrName}[0]`;
      }

      case 'index': {
        const constIdx = getConstInt(expr.index);
        const idxRange = inferExprRange(expr.index, rangeEnv);
        const idxCode = emitExpr(expr.index, bindings, scopeSet, depth + 1);
        const formatIdx = (len: number): string => {
          if (constIdx !== null && constIdx >= 0 && constIdx < len) return `${constIdx}`;
          if (idxRange.isInt && idxRange.min >= 0 && idxRange.max <= len - 1) return `int(${idxCode})`;
          return `int(clamp(floor(${idxCode}), 0.0, ${glslFloat(len - 1)}))`;
        };
        if (expr.target.type === 'ident') {
          const meta = varArrayMeta.get(expr.target.name);
          if (meta && meta.length > 0) {
            return `${meta.glslName}[${formatIdx(meta.length)}]`;
          }
          const vm = varVecMeta.get(expr.target.name);
          if (vm) {
            return `${vm.glslName}[${formatIdx(Math.max(1, vm.dim))}]`;
          }
        }
        if (expr.target.type === 'array' && expr.target.elements.length > 0) {
          const n = expr.target.elements.length;
          const elems = expr.target.elements.map((el) => emitExpr(el, bindings, scopeSet, depth + 1));
          const arrName = `tmp_arr${tempCounter++}`;
          preStmts.push(`  float ${arrName}[${n}] = float[${n}](${elems.join(', ')});`);
          return `${arrName}[${formatIdx(n)}]`;
        }
        return '0.0';
      }

      case 'member': {
        if (expr.property === 'len' || expr.property === 'length') {
          if (expr.object.type === 'ident') {
            const arrMeta = varArrayMeta.get(expr.object.name);
            if (arrMeta) return glslFloat(arrMeta.length);
            const vm = varVecMeta.get(expr.object.name);
            if (vm) {
              if (vm.dim === 2) return `length(${vm.glslName}.xy)`;
              if (vm.dim === 3) return `length(${vm.glslName}.xyz)`;
              return `length(${vm.glslName})`;
            }
          }
          if (expr.object.type === 'array') return glslFloat(expr.object.elements.length);
          const vecInfo = emitVec4ForExpr(expr.object, bindings, scopeSet, depth + 1);
          if (vecInfo) {
            if (vecInfo.dim === 2) return `length((${vecInfo.code}).xy)`;
            if (vecInfo.dim === 3) return `length((${vecInfo.code}).xyz)`;
            return `length(${vecInfo.code})`;
          }
          return '0.0';
        }
        if (SWIZZLE_RE.test(expr.property)) {
          const ch = memberChannelIndex(expr.property[0]);
          const vecInfo = emitVec4ForExpr(expr.object, bindings, scopeSet, depth + 1);
          if (vecInfo) {
            const comps = ['x', 'y', 'z', 'w'];
            return `(${vecInfo.code}).${comps[ch]}`;
          }
          if (ch === 0) return emitExpr(expr.object, bindings, scopeSet, depth + 1);
        }
        return '0.0';
      }

      case 'compose': {
        const varName = `tmp_c${tempCounter++}`;
        const seed = emitExpr(expr.steps[0].expr, bindings, scopeSet, depth + 1);
        preStmts.push(`  float ${varName} = ${seed};`);
        for (let i = 1; i < expr.steps.length; i++) {
          const step = expr.steps[i];
          const rhs = emitExpr(step.expr, bindings, scopeSet, depth + 1);
          switch (step.op) {
            case '+': preStmts.push(`  ${varName} = ${varName} + (${rhs});`); break;
            case '-': preStmts.push(`  ${varName} = ${varName} - (${rhs});`); break;
            case '*': preStmts.push(`  ${varName} = ${varName} * (${rhs});`); break;
            case '/':
              if (step.expr.type === 'number' && step.expr.value !== 0 && Number.isFinite(step.expr.value)) {
                preStmts.push(`  ${varName} = ${varName} * ${glslFloat(1 / step.expr.value)};`);
              } else if (fastMath || isNonZeroExpr(step.expr, rangeEnv)) {
                preStmts.push(`  ${varName} = ${varName} / (${rhs});`);
              } else {
                preStmts.push(`  ${varName} = fb_div(${varName}, ${rhs});`);
              }
              break;
            case '%':
              preStmts.push(`  ${varName} = ${fastMath ? `mod(${varName}, ${rhs})` : `fb_mod(${varName}, ${rhs})`};`);
              break;
            case '^':
              preStmts.push(`  ${varName} = ${fastMath ? `pow(${varName}, ${rhs})` : `fb_pow(${varName}, ${rhs})`};`);
              break;
          }
        }
        return varName;
      }

      case 'call': {
        if (expr.name === 'formant_bank' || expr.name === 'band_noise' || expr.name === 'fof') {
          return '0.0';
        }
        const userFn = fnMap.get(expr.name);
        if (userFn) {
          const hoistedName = allowHoistEmit ? hoistedFnMap.get(expr.name) : undefined;
          if (hoistedName) {
            const hArgs = userFn.params.map((_, i) =>
              expr.args[i] ? emitExpr(expr.args[i], bindings, scopeSet, depth + 1) : '0.0'
            );
            return `${hoistedName}(${hArgs.join(', ')})`;
          }
          const nextBindings = new Map(bindings);
          for (let i = 0; i < userFn.params.length; i++) {
            const argExpr = expr.args[i];
            const argCode = argExpr
              ? emitExpr(argExpr, bindings, scopeSet, depth + 1)
              : '0.0';
            if (!argExpr || argExpr.type === 'number' || argExpr.type === 'ident') {
              nextBindings.set(userFn.params[i], argCode);
            } else {
              const argVar = `tmp_a${tempCounter++}`;
              preStmts.push(`  float ${argVar} = ${argCode};`);
              nextBindings.set(userFn.params[i], argVar);
            }
          }
          return emitExpr(userFn.body, nextBindings, scopeSet, depth + 1);
        }

        if (expr.name === 'palette' || expr.name === 'gradient') {
          const palArg = expr.args[0];
          const palFn = palArg?.type === 'ident' ? paletteNames.get(palArg.name) : undefined;
          const tCode = expr.args[1] ? emitExpr(expr.args[1], bindings, scopeSet, depth + 1) : '0.0';
          return palFn ? `${palFn}(${tCode}).r` : '0.0';
        }
        if (
          expr.name === 'palette_r' || expr.name === 'palette_g' || expr.name === 'palette_b' ||
          expr.name === 'gradient_r' || expr.name === 'gradient_g' || expr.name === 'gradient_b'
        ) {
          const palArg = expr.args[0];
          const palFn = palArg?.type === 'ident' ? paletteNames.get(palArg.name) : undefined;
          const tCode = expr.args[1] ? emitExpr(expr.args[1], bindings, scopeSet, depth + 1) : '0.0';
          const swizzle = expr.name.endsWith('_g') ? 'g' : expr.name.endsWith('_b') ? 'b' : 'r';
          return palFn ? `${palFn}(${tCode}).${swizzle}` : '0.0';
        }

        const args = expr.args.map((a) => emitExpr(a, bindings, scopeSet, depth + 1));
        switch (expr.name) {
          case 'sample': return args[0] ?? '0.0';
          case 'prev': return args[0] ?? '0.0';
          case 'prev_frame':
            usesFeedback = true;
            return `fb_prev_frame(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}).r`;
          case 'prev_frame_uv':
            usesFeedback = true;
            return `fb_prev_frame_uv(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}).r`;
          case 'sample_img':
            usesImageInput = true;
            return `fb_sample_img(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}).r`;
          case 'audio_env_max':
            usesAudioScope = true;
            return `fb_audio_env_max(${args[0] ?? 'v_u'})`;
          case 'audio_env_min':
            usesAudioScope = true;
            return `fb_audio_env_min(${args[0] ?? 'v_u'})`;
          case 'audio_dry_max':
            usesAudioScope = true;
            return `fb_audio_dry_max(${args[0] ?? 'v_u'})`;
          case 'audio_dry_min':
            usesAudioScope = true;
            return `fb_audio_dry_min(${args[0] ?? 'v_u'})`;
          case 'audio_wave':
            usesAudioScope = true;
            return `fb_audio_wave(${args[0] ?? 'v_u'})`;
          case 'audio_wave_dry':
            usesAudioScope = true;
            return `fb_audio_wave_dry(${args[0] ?? 'v_u'})`;
          case 'audio_fft':
            usesAudioScope = true;
            return `fb_audio_fft(${args[0] ?? 'v_u'})`;
          case 'audio_fft_dry':
            usesAudioScope = true;
            return `fb_audio_fft_dry(${args[0] ?? 'v_u'})`;
          case 'audio_stft':
            usesAudioScope = true;
            return `fb_audio_stft(${args[0] ?? 'v_u'}, ${args[1] ?? 'v_v'})`;
          case 'audio_view':
            usesAudioScope = true;
            return `fb_luma(fb_audio_view(${args[0] ?? 'v_u'}, ${args[1] ?? 'v_v'}, ${args[2] ?? '0.0'}).rgb)`;
          case 'sample_buf':
          case 'sample_buf_uv': {
            const bufArg = expr.args[0];
            if (bufArg?.type === 'ident' && declaredBufferSet.has(bufArg.name)) {
              const idx = registerBuf(bufArg.name);
              const fn = expr.name === 'sample_buf_uv' ? `fb_sample_buf_uv_${idx}` : `fb_sample_buf_${idx}`;
              return `${fn}(${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}).r`;
            }
            return '0.0';
          }
          case 'vec2':
          case 'vec3':
          case 'rgb':
          case 'rgba':
          case 'gray':
            return args[0] ?? '0.0';
          case 'sin': return `sin(${args[0]})`;
          case 'cos': return `cos(${args[0]})`;
          case 'tan': return `tan(${args[0]})`;
          case 'asin': {
            const ar = inferExprRange(expr.args[0], rangeEnv);
            return fastMath || (ar.min >= -1 && ar.max <= 1) ? `asin(${args[0]})` : `asin(clamp(${args[0]}, -1.0, 1.0))`;
          }
          case 'acos': {
            const ar = inferExprRange(expr.args[0], rangeEnv);
            return fastMath || (ar.min >= -1 && ar.max <= 1) ? `acos(${args[0]})` : `acos(clamp(${args[0]}, -1.0, 1.0))`;
          }
          case 'atan': return `atan(${args[0]})`;
          case 'atan2': return `atan(${args[0]}, ${args[1]})`;
          case 'sinh': return `sinh(${args[0]})`;
          case 'cosh': return `cosh(${args[0]})`;
          case 'tanh': return `tanh(${args[0]})`;
          case 'abs': return `abs(${args[0]})`;
          case 'sign': return `sign(${args[0]})`;
          case 'floor': return `floor(${args[0]})`;
          case 'ceil': return `ceil(${args[0]})`;
          case 'round': return `floor(${args[0]} + 0.5)`;
          case 'fract': return `fract(${args[0]})`;
          case 'mod':
            if (expr.args[1]?.type === 'number' && expr.args[1].value === 1) {
              return `fract(${args[0]})`;
            }
            if (fastMath || (isNonNegativeExpr(expr.args[0], rangeEnv) && isStrictlyPositiveExpr(expr.args[1], rangeEnv))) {
              return `mod(${args[0]}, ${args[1]})`;
            }
            return `fb_mod(${args[0]}, ${args[1]})`;
          case 'min': return args.reduce((acc, a) => `min(${acc}, ${a})`);
          case 'max': return args.reduce((acc, a) => `max(${acc}, ${a})`);
          case 'clamp': return `clamp(${args[0]}, ${args[1]}, ${args[2]})`;
          case 'sqrt':
            return fastMath || isNonNegativeExpr(expr.args[0], rangeEnv)
              ? `sqrt(${args[0]})`
              : `sqrt(max(${args[0]}, 0.0))`;
          case 'pow':
            if (expr.args[1]?.type === 'number') {
              const ev = expr.args[1].value;
              if (ev === 0) return '1.0';
              if (ev === 1) return args[0];
              if (ev === -1) {
                return fastMath || isNonZeroExpr(expr.args[0], rangeEnv)
                  ? `(1.0 / (${args[0]}))`
                  : `fb_div(1.0, ${args[0]})`;
              }
              if (ev === 0.5) {
                return fastMath || isNonNegativeExpr(expr.args[0], rangeEnv)
                  ? `sqrt(${args[0]})`
                  : `sqrt(max(${args[0]}, 0.0))`;
              }
              if (ev === 2 && (expr.args[0].type === 'ident' || expr.args[0].type === 'number')) {
                return `(${args[0]} * ${args[0]})`;
              }
              if (ev === 3 && (expr.args[0].type === 'ident' || expr.args[0].type === 'number')) {
                return `(${args[0]} * ${args[0]} * ${args[0]})`;
              }
              if (ev === 4 && (expr.args[0].type === 'ident' || expr.args[0].type === 'number')) {
                return `(${args[0]} * ${args[0]} * ${args[0]} * ${args[0]})`;
              }
            }
            if (fastMath || isNonNegativeExpr(expr.args[0], rangeEnv)) {
              return `pow(${args[0]}, ${args[1]})`;
            }
            return `fb_pow(${args[0]}, ${args[1]})`;
          case 'exp':
            return fastMath ? `exp(${args[0]})` : `exp(clamp(${args[0]}, -40.0, 40.0))`;
          case 'log':
            return fastMath || isStrictlyPositiveExpr(expr.args[0], rangeEnv)
              ? `log(${args[0]})`
              : `log(max(${args[0]}, 1e-9))`;
          case 'hypot': return `length(vec2(${args[0]}, ${args[1]}))`;
          case 'dot2': return `dot(vec2(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}), vec2(${args[2] ?? '0.0'}, ${args[3] ?? '0.0'}))`;
          case 'dot3': return `dot(vec3(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}), vec3(${args[3] ?? '0.0'}, ${args[4] ?? '0.0'}, ${args[5] ?? '0.0'}))`;
          case 'len2': return `length(vec2(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}))`;
          case 'len3': return `length(vec3(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}))`;
          case 'dist2': return `distance(vec2(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}), vec2(${args[2] ?? '0.0'}, ${args[3] ?? '0.0'}))`;
          case 'dist3': return `distance(vec3(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}), vec3(${args[3] ?? '0.0'}, ${args[4] ?? '0.0'}, ${args[5] ?? '0.0'}))`;
          case 'norm2x': return `fb_norm2x(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'})`;
          case 'norm2y': return `fb_norm2y(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'})`;
          case 'norm3x': return `fb_norm3x(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'})`;
          case 'norm3y': return `fb_norm3y(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'})`;
          case 'norm3z': return `fb_norm3z(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'})`;
          case 'cross3x': return `fb_cross3x(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}, ${args[3] ?? '0.0'}, ${args[4] ?? '0.0'}, ${args[5] ?? '0.0'})`;
          case 'cross3y': return `fb_cross3y(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}, ${args[3] ?? '0.0'}, ${args[4] ?? '0.0'}, ${args[5] ?? '0.0'})`;
          case 'cross3z': return `fb_cross3z(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}, ${args[3] ?? '0.0'}, ${args[4] ?? '0.0'}, ${args[5] ?? '0.0'})`;
          case 'reflect2x': return `fb_reflect2x(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}, ${args[3] ?? '0.0'})`;
          case 'reflect2y': return `fb_reflect2y(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}, ${args[3] ?? '0.0'})`;
          case 'mix':
          case 'lerp':
            return `mix(${args[0]}, ${args[1]}, ${args[2]})`;
          case 'step': return `step(${args[0]}, ${args[1]})`;
          case 'smoothstep':
            if (
              expr.args[0]?.type === 'number' &&
              expr.args[1]?.type === 'number' &&
              expr.args[0].value < expr.args[1].value
            ) {
              return `smoothstep(${args[0]}, ${args[1]}, ${args[2]})`;
            }
            return `fb_smoothstep(${args[0]}, ${args[1]}, ${args[2]})`;
          case 'tri': return `fb_tri(${args[0]})`;
          case 'saw': return `fb_saw(${args[0]})`;
          case 'square': return `fb_square(${args[0]})`;
          case 'pulse': return `fb_pulse(${args[0]}, ${args[1] ?? '0.5'})`;
          case 'env':
            return `fb_env(${args[0]}, ${args[1] ?? '0.02'}, ${args[2] ?? '0.2'}, ${args[3] ?? '0.5'}, ${args[4] ?? '0.4'}, ${args[5] ?? '2.0'})`;
          case 'hash':
            return args.length >= 2 ? `fb_hash2(${args[0]}, ${args[1]})` : `fb_hash1(${args[0]})`;
          case 'hash3': return `fb_hash3(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'})`;
          case 'rand': return `fb_rand(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'})`;
          case 'rand_range': return `fb_rand_range(${args[0] ?? '0.0'}, ${args[1] ?? '1.0'}, ${args[2] ?? '0.0'}, ${args[3] ?? '0.0'}, ${args[4] ?? '0.0'})`;
          case 'noise': return `fb_noise(${args[0]}, ${args[1]})`;
          case 'noise3': return `fb_noise3(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'})`;
          case 'perlin': return `fb_perlin(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'})`;
          case 'perlin3': return `fb_perlin3(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'})`;
          case 'simplex': return `fb_simplex(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'})`;
          case 'simplex3': return `fb_simplex3(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'})`;
          case 'fbm': return `fb_fbm(${args[0]}, ${args[1]}, ${args[2] ?? '4.0'})`;
          case 'fbm3': return `fb_fbm3(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}, ${args[3] ?? '4.0'})`;
          case 'ridged': return `fb_ridged(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '4.0'})`;
          case 'turbulence': return `fb_turbulence(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '4.0'})`;
          case 'voronoi':
          case 'worley':
            return `fb_voronoi_core(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '1.0'}).x`;
          case 'voronoi_edge':
            return `fb_voronoi_edge(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '1.0'})`;
          case 'voronoi_id':
            return `fb_voronoi_core(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '1.0'}).z`;
          case 'warp_noise':
            return `fb_warp_noise(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '1.2'}, ${args[3] ?? '4.0'})`;
          case 'sd_sphere': return `fb_sd_sphere(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}, ${args[3] ?? '0.5'})`;
          case 'sd_box': return `fb_sd_box(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}, ${args[3] ?? '0.5'}, ${args[4] ?? '0.5'}, ${args[5] ?? '0.5'})`;
          case 'sd_round_box': return `fb_sd_round_box(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}, ${args[3] ?? '0.5'}, ${args[4] ?? '0.5'}, ${args[5] ?? '0.5'}, ${args[6] ?? '0.1'})`;
          case 'sd_torus': return `fb_sd_torus(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}, ${args[3] ?? '0.6'}, ${args[4] ?? '0.2'})`;
          case 'sd_cylinder': return `fb_sd_cylinder(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}, ${args[3] ?? '0.3'}, ${args[4] ?? '0.5'})`;
          case 'sd_octahedron': return `fb_sd_octahedron(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}, ${args[3] ?? '0.6'})`;
          case 'sd_capsule': return `fb_sd_capsule(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}, ${args[3] ?? '0.0'}, ${args[4] ?? '-0.3'}, ${args[5] ?? '0.0'}, ${args[6] ?? '0.0'}, ${args[7] ?? '0.3'}, ${args[8] ?? '0.0'}, ${args[9] ?? '0.15'})`;
          case 'sd_plane': return `fb_sd_plane(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'}, ${args[3] ?? '0.0'}, ${args[4] ?? '1.0'}, ${args[5] ?? '0.0'}, ${args[6] ?? '0.0'})`;
          case 'smin': return `fb_smin(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.1'})`;
          case 'smax': return `fb_smax(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.1'})`;
          case 's_sub': return `fb_s_sub(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.1'})`;
          case 'op_rep': return `fb_op_rep(${args[0] ?? '0.0'}, ${args[1] ?? '1.0'})`;
          case 'rot2x': return `fb_rot2x(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'})`;
          case 'rot2y': return `fb_rot2y(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'})`;
          case 'midi_hz': return `fb_midi_hz(${args[0] ?? '69.0'})`;
          case 'db_lin': return `fb_db_lin(${args[0] ?? '0.0'})`;
          case 'lin_db': return `fb_lin_db(${args[0] ?? '1.0'})`;
          case 'soft_clip': return `fb_soft_clip(${args[0] ?? '0.0'}, ${args[1] ?? '1.5'})`;
          case 'fold': return `fb_fold(${args[0] ?? '0.0'}, ${args[1] ?? '1.0'})`;
          case 'bitcrush': return `fb_bitcrush(${args[0] ?? '0.0'}, ${args[1] ?? '8.0'})`;
          case 'quantize': return `fb_quantize(${args[0] ?? '0.0'}, ${args[1] ?? '8.0'})`;
          case 'cheby': return `fb_cheby(${args[0] ?? '0.0'}, ${args[1] ?? '2.0'})`;
          case 'phasor': return `fb_phasor(${args[0] ?? '1.0'}, ${args[1] ?? '0.0'})`;
          case 'fm_osc': return `fb_fm_osc(${args[0] ?? '0.0'}, ${args[1] ?? '440.0'}, ${args[2] ?? '220.0'}, ${args[3] ?? '1.0'})`;
          case 'env_ar': return `fb_env_ar(${args[0] ?? '0.0'}, ${args[1] ?? '0.01'}, ${args[2] ?? '0.25'})`;
          case 'euclid': return `fb_euclid(${args[0] ?? '0.0'}, ${args[1] ?? '3.0'}, ${args[2] ?? '8.0'})`;
          case 'pan_l': return `fb_pan_l(${args[0] ?? '0.0'})`;
          case 'pan_r': return `fb_pan_r(${args[0] ?? '0.0'})`;
          case 'remap': return `fb_remap(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '1.0'}, ${args[3] ?? '0.0'}, ${args[4] ?? '1.0'})`;
          case 'spectrum': return `fb_spectrum(${args[0] ?? '550.0'}).r`;
          case 'thin_film': return `fb_thin_film(${args[0] ?? '300.0'}, ${args[1] ?? '1.0'}, ${args[2] ?? '1.38'}).r`;
          case 'fresnel': return `fb_fresnel(${args[0] ?? '0.5'}, ${args[1] ?? '0.04'})`;
          case 'caustics': return `fb_caustics(${args[0] ?? 'v_x'}, ${args[1] ?? 'v_y'}, ${args[2] ?? 'v_t'}, ${args[3] ?? '2.0'})`;
          case 'curve_audio': return `fb_curve_audio(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'}, ${args[2] ?? '0.0'})`;
          case 'sonify':
          case 'sonify_col':
          case 'wavetable':
            return '0.0';
          case 'history':
            usesFeedback = true;
            usesHistoryLocal = true;
            return `fb_prev_frame(${args[1] ?? 'v_x'}, ${args[2] ?? 'v_y'}).r`;
          case 'history_uv':
          case 'flow_warp':
            usesFeedback = true;
            usesHistoryLocal = true;
            return `fb_prev_frame_uv(${args[1] ?? 'v_u'}, ${args[2] ?? 'v_v'}).r`;
          case 'optical_flow':
            usesFeedback = true;
            usesHistoryLocal = true;
            return '0.0';
          default: return '0.0';
        }
      }
    }
  };

  const bodyLines: string[] = [];
  const flushPreTo = (pad: string) => {
    while (preStmts.length > 0) {
      bodyLines.push(`${pad}${preStmts.shift()!.trimStart()}`);
    }
  };

  const emptyBindings = new Map<string, string>();

  const emitBinding = (targetName: string, expr: FbmslExpr, scopeDeclared: Set<string>, indent: string) => {
    const id = safeIdent(targetName);
    if (expr.type === 'array') {
      const n = expr.elements.length;
      const elems = expr.elements.map((el) => emitExpr(el, emptyBindings, scopeDeclared));
      flushPreTo(indent);
      const existing = varArrayMeta.get(targetName);
      if (existing && existing.length === n && scopeDeclared.has(targetName)) {
        elems.forEach((el, idx) => {
          bodyLines.push(`${indent}${existing.glslName}[${idx}] = ${el};`);
        });
      } else {
        const arrName = `fb_arr_${targetName.replace(/[^a-zA-Z0-9_]/g, '_')}_${tempCounter++}`;
        bodyLines.push(`${indent}float ${arrName}[${n}] = float[${n}](${elems.join(', ')});`);
        varArrayMeta.set(targetName, { glslName: arrName, length: n });
      }
      if (scopeDeclared.has(targetName)) {
        bodyLines.push(`${indent}${id} = ${varArrayMeta.get(targetName)!.glslName}[0];`);
      } else {
        bodyLines.push(`${indent}float ${id} = ${varArrayMeta.get(targetName)!.glslName}[0];`);
        scopeDeclared.add(targetName);
      }
      return;
    }

    const vecInfo = emitVec4ForExpr(expr, emptyBindings, scopeDeclared, 0);
    if (vecInfo) {
      flushPreTo(indent);
      const existing = varVecMeta.get(targetName);
      if (existing && scopeDeclared.has(targetName)) {
        bodyLines.push(`${indent}${existing.glslName} = ${vecInfo.code};`);
        existing.dim = vecInfo.dim;
      } else {
        const vecName = `fb_vec_${targetName.replace(/[^a-zA-Z0-9_]/g, '_')}_${tempCounter++}`;
        bodyLines.push(`${indent}vec4 ${vecName} = ${vecInfo.code};`);
        varVecMeta.set(targetName, { glslName: vecName, dim: vecInfo.dim });
      }
      const vName = varVecMeta.get(targetName)!.glslName;
      if (scopeDeclared.has(targetName)) {
        bodyLines.push(`${indent}${id} = ${vName}.x;`);
      } else {
        bodyLines.push(`${indent}float ${id} = ${vName}.x;`);
        scopeDeclared.add(targetName);
      }
      return;
    }

    if (boolVars.has(targetName)) {
      const bVal = emitBoolExpr(expr, emptyBindings, scopeDeclared);
      flushPreTo(indent);
      if (scopeDeclared.has(targetName)) {
        bodyLines.push(`${indent}${id} = ${bVal};`);
      } else {
        bodyLines.push(`${indent}bool ${id} = ${bVal};`);
        scopeDeclared.add(targetName);
      }
      return;
    }

    const val = emitExpr(expr, emptyBindings, scopeDeclared);
    flushPreTo(indent);
    if (scopeDeclared.has(targetName)) {
      bodyLines.push(`${indent}${id} = ${val};`);
    } else {
      bodyLines.push(`${indent}float ${id} = ${val};`);
      scopeDeclared.add(targetName);
    }
  };

  const GLSL_AUDIO_ONLY_BUILTINS = new Set(['formant_bank', 'band_noise', 'fof', 'sonify', 'sonify_col', 'wavetable']);
  const COLOR_OUT_NAMES = new Set(['rgb', 'rgba', 'vec3', 'vec4', 'gray', 'hsv', 'hsl', 'yuv', 'cmyk', 'hex', 'spectrum', 'thin_film', 'palette', 'gradient']);
  const isColorOutputExpr = (e: FbmslExpr): boolean =>
    (e.type === 'call' && COLOR_OUT_NAMES.has(e.name)) ||
    (e.type === 'member' && e.property.length >= 2 && SWIZZLE_RE.test(e.property));

  const collectExprReads = (
    expr: FbmslExpr | undefined,
    out: Set<string>,
    shadowed: Set<string>,
    visitedFns: Set<string>
  ): void => {
    if (!expr) return;
    switch (expr.type) {
      case 'number':
      case 'string':
        return;
      case 'ident':
        if (!shadowed.has(expr.name)) out.add(expr.name);
        return;
      case 'unary':
        collectExprReads(expr.operand, out, shadowed, visitedFns);
        return;
      case 'binary':
        collectExprReads(expr.left, out, shadowed, visitedFns);
        collectExprReads(expr.right, out, shadowed, visitedFns);
        return;
      case 'ternary':
        collectExprReads(expr.condition, out, shadowed, visitedFns);
        collectExprReads(expr.consequent, out, shadowed, visitedFns);
        collectExprReads(expr.alternate, out, shadowed, visitedFns);
        return;
      case 'array':
        for (const el of expr.elements) collectExprReads(el, out, shadowed, visitedFns);
        return;
      case 'index':
        collectExprReads(expr.target, out, shadowed, visitedFns);
        collectExprReads(expr.index, out, shadowed, visitedFns);
        return;
      case 'member':
        collectExprReads(expr.object, out, shadowed, visitedFns);
        return;
      case 'compose': {
        const inner = new Set(shadowed);
        for (const p of expr.params) inner.add(p);
        for (const st of expr.steps) collectExprReads(st.expr, out, inner, visitedFns);
        return;
      }
      case 'call': {
        if (GLSL_AUDIO_ONLY_BUILTINS.has(expr.name)) return;
        for (const a of expr.args) collectExprReads(a, out, shadowed, visitedFns);
        const ufn = fnMap.get(expr.name);
        if (ufn && !visitedFns.has(ufn.name)) {
          visitedFns.add(ufn.name);
          const fnShadow = new Set(shadowed);
          for (const p of ufn.params) fnShadow.add(p);
          collectExprReads(ufn.body, out, fnShadow, visitedFns);
        }
        return;
      }
    }
  };

  const hasNonJumpEffect = (list: typeof passOps): boolean =>
    list.some((op) => op.kind !== 'break' && op.kind !== 'continue');

  const pruneDeadOps = (
    list: typeof passOps,
    liveOut: Set<string>,
    inLoop: boolean
  ): { ops: typeof passOps; liveIn: Set<string> } => {
    const live = new Set(liveOut);
    const keptRev: typeof passOps = [];

    for (let i = list.length - 1; i >= 0; i--) {
      const op = list[i];
      if (op.kind === 'kernel') continue;
      if (op.kind === 'break' || op.kind === 'continue') {
        if (inLoop) keptRev.push(op);
        continue;
      }
      if (op.kind === 'output') {
        if (isColorOutputExpr(op.expr)) {
          collectExprReads(op.expr, live, new Set(), new Set());
          keptRev.push(op);
        }
        continue;
      }
      if (op.kind === 'if' && op.branches && op.branches.length > 0) {
        const branchResults = op.branches.map((br) => pruneDeadOps(br.body, live, inLoop));
        const elseRes = op.elseBody && op.elseBody.length > 0 ? pruneDeadOps(op.elseBody, live, inLoop) : null;
        const anyKept =
          branchResults.some((r) => r.ops.length > 0) ||
          Boolean(elseRes && elseRes.ops.length > 0);
        if (!anyKept) continue;

        const nextLive = new Set(live);
        for (let b = 0; b < op.branches.length; b++) {
          for (const name of branchResults[b].liveIn) nextLive.add(name);
          collectExprReads(op.branches[b].condition, nextLive, new Set(), new Set());
        }
        if (elseRes) {
          for (const name of elseRes.liveIn) nextLive.add(name);
        }
        live.clear();
        for (const name of nextLive) live.add(name);

        keptRev.push({
          ...op,
          branches: op.branches.map((br, b) => ({ ...br, body: branchResults[b].ops })),
          elseBody: elseRes ? elseRes.ops : undefined,
        });
        continue;
      }
      if (op.kind === 'for' && op.loop) {
        const loopBody = op.body ?? [];
        const loopLive = new Set(live);
        let prunedBody: typeof passOps = [];
        for (let iter = 0; iter < 8; iter++) {
          const prevSize = loopLive.size;
          const res = pruneDeadOps(loopBody, loopLive, true);
          prunedBody = res.ops;
          for (const name of res.liveIn) loopLive.add(name);
          if (loopLive.size === prevSize && iter > 0) break;
        }
        if (!hasNonJumpEffect(prunedBody)) continue;

        collectExprReads(op.loop.start, loopLive, new Set(), new Set());
        collectExprReads(op.loop.end, loopLive, new Set(), new Set());
        if (op.loop.step) collectExprReads(op.loop.step, loopLive, new Set(), new Set());
        loopLive.delete(op.loop.varName);
        for (const name of loopLive) live.add(name);

        keptRev.push({ ...op, body: prunedBody });
        continue;
      }

      // Variable / channel / mask assignment
      if (live.has(op.target)) {
        live.delete(op.target);
        collectExprReads(op.expr, live, new Set(), new Set());
        keptRev.push(op);
      }
    }

    keptRev.reverse();
    return { ops: keptRev, liveIn: live };
  };

  // Compile hoistable pure user functions once (topological order, only if preStmts-free and non-trivial)
  if (hoistedFnDefs.size === 0 && hoistablePureFns.length > 0) {
    allowHoistEmit = false;
    for (const fn of hoistablePureFns) {
      if (countExprNodes(fn.body) <= 4) continue;
      const fnBindings = new Map<string, string>();
      fnBindings.set('t', '(u_time + u_offsets.z)');
      fnBindings.set('time', '(u_time + u_offsets.z)');
      fnBindings.set('frame', '(floor((u_time + u_offsets.z) * u_fps) + u_offsets.w)');
      fnBindings.set('sr', glslFloat(program.init.identity.sampleRate));
      fnBindings.set('dur', glslFloat(program.init.identity.duration));
      const paramDecls: string[] = [];
      for (let i = 0; i < fn.params.length; i++) {
        fnBindings.set(fn.params[i], `p${i}`);
        paramDecls.push(`float p${i}`);
      }
      // Allow calling already-hoisted functions cleanly
      allowHoistEmit = true;
      const emitted = emitExprTo(fn.body, fnBindings, new Set(), 0);
      allowHoistEmit = false;
      if (emitted.stmts.length === 0) {
        const gName = safeHoistName(fn.name);
        const deps: string[] = [];
        for (const [otherName, otherGlsl] of hoistedFnMap) {
          if (emitted.code.includes(`${otherGlsl}(`)) deps.push(otherName);
        }
        hoistedFnMap.set(fn.name, gName);
        hoistedFnDeps.set(fn.name, deps);
        hoistedFnDefs.set(fn.name, `float ${gName}(${paramDecls.join(', ')}) { return ${emitted.code}; }`);
      }
    }
    allowHoistEmit = true;
  }

  // Initialize channels
  const channelNames = new Set(program.init.channels.map((ch) => ch.variableName));
  for (const ch of program.init.channels) {
    const id = safeIdent(ch.variableName);
    const initVal = ch.canonicalName === 'A' ? '1.0' : '0.0';
    bodyLines.push(`  float ${id} = ${initVal};`);
    declaredLocals.add(ch.variableName);
  }

  const rawOps = [...passOps].sort((a, b) => a.orderIndex - b.orderIndex);
  const prunedPass = pruneDeadOps(rawOps, channelNames, false);
  const ops = prunedPass.ops;

  // Prune dead init variables using live-in set from process ops + channels
  const initLive = new Set(prunedPass.liveIn);
  for (const ch of channelNames) initLive.add(ch);
  const keptInitVarsRev: typeof program.init.variables = [];
  for (let i = program.init.variables.length - 1; i >= 0; i--) {
    const v = program.init.variables[i];
    if (initLive.has(v.name)) {
      initLive.delete(v.name);
      collectExprReads(v.expr, initLive, new Set(), new Set());
      keptInitVarsRev.push(v);
    }
  }
  keptInitVarsRev.reverse();

  // Pre-scan variable write counts and pure-bool eligibility for range analysis + native bool locals
  const writeCounts = new Map<string, number>();
  const nonBoolWrites = new Set<string>();
  const allBoolWrites = new Set<string>();
  const boolCondReads = new Set<string>();
  const recordWrite = (name: string, expr: FbmslExpr | null) => {
    writeCounts.set(name, (writeCounts.get(name) ?? 0) + 1);
    if (expr && isPureBoolExpr(expr)) allBoolWrites.add(name);
    else nonBoolWrites.add(name);
  };
  const scanBoolCondReads = (e: FbmslExpr) => {
    if (e.type === 'ident') boolCondReads.add(e.name);
    else if (e.type === 'unary' && e.op === '!') scanBoolCondReads(e.operand);
    else if (e.type === 'binary' && (e.op === '&&' || e.op === '||')) {
      scanBoolCondReads(e.left);
      scanBoolCondReads(e.right);
    }
  };
  const scanOpMeta = (list: FbmslOperation[]) => {
    for (const op of list) {
      if (op.kind === 'for' && op.loop) {
        recordWrite(op.loop.varName, null);
        if (op.body) scanOpMeta(op.body);
      } else if (op.kind === 'if') {
        op.branches?.forEach((br) => {
          scanBoolCondReads(br.condition);
          scanOpMeta(br.body);
        });
        if (op.elseBody) scanOpMeta(op.elseBody);
      } else if (op.kind === 'variable' || op.kind === 'channel' || op.kind === 'mask') {
        recordWrite(op.target, op.expr);
        if (op.expr.type === 'ternary') scanBoolCondReads(op.expr.condition);
      }
    }
  };
  for (const v of keptInitVarsRev) recordWrite(v.name, v.expr);
  scanOpMeta(ops);
  for (const nm of allBoolWrites) {
    if (!nonBoolWrites.has(nm) && !channelNames.has(nm) && !frameUniformMap.has(nm) && boolCondReads.has(nm)) {
      boolVars.add(nm);
    }
  }

  for (const v of keptInitVarsRev) {
    if (frameUniformMap.has(v.name)) continue;
    if ((writeCounts.get(v.name) ?? 0) === 1) {
      rangeEnv.set(v.name, inferExprRange(v.expr, rangeEnv));
    }
    emitBinding(v.name, v.expr, declaredLocals, '  ');
  }
  for (const op of ops) {
    if (op.kind === 'variable' && (writeCounts.get(op.target) ?? 0) === 1) {
      rangeEnv.set(op.target, inferExprRange(op.expr, rangeEnv));
    }
  }

  const hasAnyColorOutput = (list: typeof ops): boolean => {
    for (const op of list) {
      if (op.kind === 'output' && isColorOutputExpr(op.expr)) return true;
      if (op.kind === 'if') {
        if (op.branches?.some((br) => hasAnyColorOutput(br.body))) return true;
        if (op.elseBody && hasAnyColorOutput(op.elseBody)) return true;
      }
      if (op.kind === 'for' && op.body && hasAnyColorOutput(op.body)) return true;
    }
    return false;
  };
  const trackOutColor = hasAnyColorOutput(ops);

  const emitColorCtor = (expr: FbmslExpr, scopeSet: Set<string>): string | null => {
    if (expr.type === 'member' && expr.property.length >= 2 && SWIZZLE_RE.test(expr.property)) {
      const vec = emitVec4ForExpr(expr, emptyBindings, scopeSet, 0);
      return vec ? vec.code : null;
    }
    if (expr.type !== 'call' || !COLOR_OUT_NAMES.has(expr.name)) return null;
    if (expr.name === 'palette' || expr.name === 'gradient') {
      const palArg = expr.args[0];
      const palFn = palArg?.type === 'ident' ? paletteNames.get(palArg.name) : undefined;
      const tCode = expr.args[1] ? emitExpr(expr.args[1], emptyBindings, scopeSet) : '0.0';
      return palFn ? `vec4(${palFn}(${tCode}), 1.0)` : 'vec4(0.0, 0.0, 0.0, 1.0)';
    }
    const a = expr.args.map((arg) => emitExpr(arg, emptyBindings, scopeSet));
    if (expr.name === 'rgb' || expr.name === 'rgba' || expr.name === 'vec3' || expr.name === 'vec4') {
      return `vec4(${a[0] ?? '0.0'}, ${a[1] ?? '0.0'}, ${a[2] ?? '0.0'}, ${a[3] ?? '1.0'})`;
    }
    if (expr.name === 'spectrum') {
      return `vec4(fb_spectrum(${a[0] ?? '550.0'}), 1.0)`;
    }
    if (expr.name === 'thin_film') {
      return `vec4(fb_thin_film(${a[0] ?? '300.0'}, ${a[1] ?? '1.0'}, ${a[2] ?? '1.38'}), 1.0)`;
    }
    if (expr.name === 'gray') {
      const g = a[0] ?? '0.0';
      return `vec4(${g}, ${g}, ${g}, 1.0)`;
    }
    if (expr.name === 'hsv') {
      return `vec4(fb_hsv_to_rgb(${a[0] ?? '0.0'}, ${a[1] ?? '0.0'}, ${a[2] ?? '0.0'}), 1.0)`;
    }
    if (expr.name === 'hsl') {
      return `vec4(fb_hsl_to_rgb(${a[0] ?? '0.0'}, ${a[1] ?? '0.0'}, ${a[2] ?? '0.0'}), 1.0)`;
    }
    if (expr.name === 'cmyk') {
      return `vec4(fb_cmyk_to_rgb(${a[0] ?? '0.0'}, ${a[1] ?? '0.0'}, ${a[2] ?? '0.0'}, ${a[3] ?? '0.0'}), 1.0)`;
    }
    if (expr.name === 'hex') {
      return `vec4(fb_hex_to_rgb(${a[0] ?? '0.0'}), 1.0)`;
    }
    return `vec4(fb_yuv_to_rgb(${a[0] ?? '0.0'}, ${a[1] ?? '0.0'}, ${a[2] ?? '0.0'}), 1.0)`;
  };

  if (trackOutColor) {
    bodyLines.push('  vec4 fb_out_color = vec4(0.0);');
    bodyLines.push('  bool fb_has_out_color = false;');
  }

  let loopCounter = 0;
  const emitOpList = (list: typeof ops, scopeDeclared: Set<string>, indent: string) => {
    for (const op of list) {
      if (op.kind === 'break') {
        if (loopStepStack.length > 0) bodyLines.push(`${indent}break;`);
        continue;
      }
      if (op.kind === 'continue') {
        if (loopStepStack.length > 0) {
          const top = loopStepStack[loopStepStack.length - 1];
          if (!top.isNativeFor) {
            bodyLines.push(`${indent}${top.lv} = ${top.lv} + ${top.stepVar};`);
          }
          bodyLines.push(`${indent}continue;`);
        }
        continue;
      }
      if (op.kind === 'output') {
        if (isColorOutputExpr(op.expr)) {
          const vec = emitColorCtor(op.expr, scopeDeclared);
          flushPreTo(indent);
          if (vec) {
            bodyLines.push(`${indent}fb_out_color = ${vec};`);
            bodyLines.push(`${indent}fb_has_out_color = true;`);
          }
        }
        continue;
      }
      if (op.kind === 'if' && op.branches && op.branches.length > 0) {
        let curIndent = indent;
        let openElseBraces = 0;
        op.branches.forEach((br, idx) => {
          const cond = emitBoolExpr(br.condition, emptyBindings, scopeDeclared);
          if (idx === 0) {
            flushPreTo(curIndent);
            bodyLines.push(`${curIndent}if (${cond}) {`);
          } else if (preStmts.length > 0) {
            bodyLines.push(`${curIndent}} else {`);
            curIndent += '  ';
            openElseBraces++;
            flushPreTo(curIndent);
            bodyLines.push(`${curIndent}if (${cond}) {`);
          } else {
            bodyLines.push(`${curIndent}} else if (${cond}) {`);
          }
          emitOpList(br.body, new Set(scopeDeclared), curIndent + '  ');
        });
        if (op.elseBody && op.elseBody.length > 0) {
          bodyLines.push(`${curIndent}} else {`);
          emitOpList(op.elseBody, new Set(scopeDeclared), curIndent + '  ');
        }
        bodyLines.push(`${curIndent}}`);
        for (let b = 0; b < openElseBraces; b++) {
          curIndent = curIndent.slice(2);
          bodyLines.push(`${curIndent}}`);
        }
        continue;
      }
      if (op.kind === 'for' && op.loop) {
        const lid = loopCounter++;
        const lv = safeIdent(op.loop.varName);
        const constBounds = getConstLoopBounds(op.loop);
        if (constBounds) {
          if (constBounds.iterations === 0) continue;
          const idxVar = `fb_i_${lid}`;
          const cmpOp = constBounds.step > 0
            ? (constBounds.isCountLoop ? '<' : '<=')
            : (constBounds.isCountLoop ? '>' : '>=');
          const incExpr = constBounds.step === 1
            ? `${idxVar}++`
            : constBounds.step === -1
              ? `${idxVar}--`
              : constBounds.step > 0
                ? `${idxVar} += ${constBounds.step}`
                : `${idxVar} -= ${-constBounds.step}`;
          const alreadyDecl = scopeDeclared.has(op.loop.varName);
          bodyLines.push(`${indent}for (int ${idxVar} = ${constBounds.start}; ${idxVar} ${cmpOp} ${constBounds.end}; ${incExpr}) {`);
          bodyLines.push(`${indent}  ${alreadyDecl ? '' : 'float '}${lv} = float(${idxVar});`);
          const loopDeclared = new Set(scopeDeclared);
          loopDeclared.add(op.loop.varName);
          loopStepStack.push({ lv, stepVar: '', isNativeFor: true });
          const earlyExit = getExactEarlyExitGuard(op);
          if (earlyExit) {
            const cond = emitBoolExpr(earlyExit.condition, emptyBindings, loopDeclared, 0, true);
            flushPreTo(`${indent}  `);
            bodyLines.push(`${indent}  if (${cond}) break;`);
            emitOpList(earlyExit.body, loopDeclared, indent + '  ');
          } else {
            emitOpList(op.body ?? [], loopDeclared, indent + '  ');
          }
          loopStepStack.pop();
          bodyLines.push(`${indent}}`);
          continue;
        }
        const startCode = emitExpr(op.loop.start, emptyBindings, scopeDeclared);
        const endCode = emitExpr(op.loop.end, emptyBindings, scopeDeclared);
        const stepCode = op.loop.step ? emitExpr(op.loop.step, emptyBindings, scopeDeclared) : '1.0';
        flushPreTo(indent);
        const stepVar = `fb_step_${lid}`;
        bodyLines.push(`${indent}{`);
        bodyLines.push(`${indent}  float ${lv} = ${startCode};`);
        bodyLines.push(`${indent}  float fb_end_${lid} = ${endCode};`);
        bodyLines.push(`${indent}  float ${stepVar} = ${stepCode};`);
        bodyLines.push(`${indent}  if (abs(${stepVar}) > 1e-9) {`);
        bodyLines.push(`${indent}    for (int fb_i_${lid} = 0; fb_i_${lid} < 256; fb_i_${lid}++) {`);
        if (op.loop.isCountLoop) {
          bodyLines.push(`${indent}      if (${lv} >= fb_end_${lid}) break;`);
        } else {
          bodyLines.push(
            `${indent}      if (${stepVar} > 0.0 ? (${lv} > fb_end_${lid}) : (${lv} < fb_end_${lid})) break;`
          );
        }
        const loopDeclared = new Set(scopeDeclared);
        loopDeclared.add(op.loop.varName);
        loopStepStack.push({ lv, stepVar });
        const earlyExit = getExactEarlyExitGuard(op);
        if (earlyExit) {
          const cond = emitBoolExpr(earlyExit.condition, emptyBindings, loopDeclared, 0, true);
          flushPreTo(`${indent}      `);
          bodyLines.push(`${indent}      if (${cond}) break;`);
          emitOpList(earlyExit.body, loopDeclared, indent + '      ');
        } else {
          emitOpList(op.body ?? [], loopDeclared, indent + '      ');
        }
        loopStepStack.pop();
        bodyLines.push(`${indent}      ${lv} = ${lv} + ${stepVar};`);
        bodyLines.push(`${indent}    }`);
        bodyLines.push(`${indent}  }`);
        bodyLines.push(`${indent}}`);
        continue;
      }
      if (op.kind === 'kernel' || op.kind === 'next') {
        continue;
      }
      emitBinding(op.target, op.expr, scopeDeclared, indent);
    }
  };
  emitOpList(ops, declaredLocals, '  ');

  const chIds = program.init.channels.map((ch) => safeIdent(ch.variableName));
  let fallbackColorExpr = '';
  if (cs === 'RGBA') {
    fallbackColorExpr = `vec4(${chIds[0] ?? '0.0'}, ${chIds[1] ?? '0.0'}, ${chIds[2] ?? '0.0'}, ${chIds[3] ?? '1.0'})`;
  } else if (cs === 'HSV') {
    fallbackColorExpr = `vec4(fb_hsv_to_rgb(${chIds[0] ?? '0.0'}, ${chIds[1] ?? '0.0'}, ${chIds[2] ?? '0.0'}), 1.0)`;
  } else if (cs === 'HSL') {
    fallbackColorExpr = `vec4(fb_hsl_to_rgb(${chIds[0] ?? '0.0'}, ${chIds[1] ?? '0.0'}, ${chIds[2] ?? '0.0'}), 1.0)`;
  } else if (cs === 'YUV') {
    fallbackColorExpr = `vec4(fb_yuv_to_rgb(${chIds[0] ?? '0.0'}, ${chIds[1] ?? '0.0'}, ${chIds[2] ?? '0.0'}), 1.0)`;
  } else if (cs === 'CMYK') {
    fallbackColorExpr = `vec4(fb_cmyk_to_rgb(${chIds[0] ?? '0.0'}, ${chIds[1] ?? '0.0'}, ${chIds[2] ?? '0.0'}, ${chIds[3] ?? '0.0'}), 1.0)`;
  } else if (cs === 'HEX') {
    fallbackColorExpr = `vec4(fb_hex_to_rgb(${chIds[0] ?? '0.0'}), 1.0)`;
  } else if (cs === 'GRAY') {
    const l = chIds[0] ?? '0.0';
    fallbackColorExpr = `vec4(${l}, ${l}, ${l}, 1.0)`;
  } else {
    fallbackColorExpr = `vec4(${chIds[0] ?? '0.0'}, ${chIds[1] ?? '0.0'}, ${chIds[2] ?? '0.0'}, 1.0)`;
  }

  const outColorExpr = trackOutColor
    ? `(fb_has_out_color ? fb_out_color : ${fallbackColorExpr})`
    : fallbackColorExpr;

  const bodyBlock = bodyLines.join('\n');
  const fullRefText = `${bodyBlock}\n${outColorExpr}`;
  const audioUniformLines: string[] = [];
  if (usesAudioReactive) {
    for (const u of ['rms', 'bass', 'mid', 'high']) {
      if (new RegExp(`\\bu_${u}\\b`).test(fullRefText)) {
        audioUniformLines.push(`uniform float u_${u};`);
      }
    }
  }
  const hasAudioUniforms = audioUniformLines.length > 0;
  const feedbackUsed = usesFeedback && /\bfb_prev_frame(?:_uv)?\(/.test(fullRefText);
  const feedbackHeader = feedbackUsed
    ? `uniform sampler2D u_prevFrame;
vec4 fb_prev_frame_uv(float u, float v) {
  return texture(u_prevFrame, clamp(vec2(u, 1.0 - v), 0.0, 1.0));
}
vec4 fb_prev_frame(float x, float y) {
  float sx = u_res.x >= u_res.y ? u_res.x / max(u_res.y, 1.0) : 1.0;
  float sy = u_res.y > u_res.x ? u_res.y / max(u_res.x, 1.0) : 1.0;
  float z = max(u_viewZoom, 1e-4);
  float uu = 0.5 + 0.5 * ((x - u_viewCenter.x - u_offsets.x) * z / sx);
  float vv = 0.5 - 0.5 * ((y - u_viewCenter.y - u_offsets.y) * z / sy);
  return fb_prev_frame_uv(uu, vv);
}`
    : '';
  const imageInputUsed =
    usesImageInput && (/\bfb_sample_img\(/.test(fullRefText) || /\bu_hasUserTex\b/.test(fullRefText));
  const imageHeader = imageInputUsed
    ? `uniform sampler2D u_userTex;
uniform float u_hasUserTex;
vec4 fb_sample_img(float u, float v) {
  return u_hasUserTex > 0.5 ? texture(u_userTex, clamp(vec2(u, v), 0.0, 1.0)) : vec4(0.0, 0.0, 0.0, 1.0);
}`
    : '';

  const bufferUniformLines: string[] = [];
  const bufferHelperLines: string[] = [];
  for (let bi = 0; bi < usedBuffers.length; bi++) {
    bufferUniformLines.push(`uniform sampler2D u_buf_${bi};`);
    bufferHelperLines.push(`vec4 fb_sample_buf_uv_${bi}(float u, float v) {
  return texture(u_buf_${bi}, clamp(vec2(u, 1.0 - v), 0.0, 1.0));
}
vec4 fb_sample_buf_${bi}(float x, float y) {
  float sx = u_res.x >= u_res.y ? u_res.x / max(u_res.y, 1.0) : 1.0;
  float sy = u_res.y > u_res.x ? u_res.y / max(u_res.x, 1.0) : 1.0;
  float z = max(u_viewZoom, 1e-4);
  float uu = 0.5 + 0.5 * ((x - u_viewCenter.x - u_offsets.x) * z / sx);
  float vv = 0.5 - 0.5 * ((y - u_viewCenter.y - u_offsets.y) * z / sy);
  return fb_sample_buf_uv_${bi}(uu, vv);
}`);
  }

  const audioScopeUsed = usesAudioScope && /\bfb_audio_/.test(fullRefText);
  const audioScopeHeader = audioScopeUsed
    ? `uniform sampler2D u_audioDataTex;
uniform sampler2D u_audioStftTex;
float fb_audio_env_max(float u) { return texture(u_audioDataTex, vec2(clamp(u, 0.0, 1.0), 0.25)).r; }
float fb_audio_env_min(float u) { return texture(u_audioDataTex, vec2(clamp(u, 0.0, 1.0), 0.25)).g; }
float fb_audio_dry_max(float u) { return texture(u_audioDataTex, vec2(clamp(u, 0.0, 1.0), 0.25)).b; }
float fb_audio_dry_min(float u) { return texture(u_audioDataTex, vec2(clamp(u, 0.0, 1.0), 0.25)).a; }
float fb_audio_wave(float u) { return texture(u_audioDataTex, vec2(clamp(u, 0.0, 1.0), 0.75)).r; }
float fb_audio_wave_dry(float u) { return texture(u_audioDataTex, vec2(clamp(u, 0.0, 1.0), 0.75)).g; }
float fb_audio_fft(float u) { return texture(u_audioDataTex, vec2(clamp(u, 0.0, 1.0), 0.75)).b; }
float fb_audio_fft_dry(float u) { return texture(u_audioDataTex, vec2(clamp(u, 0.0, 1.0), 0.75)).a; }
float fb_audio_stft(float u, float v) { return texture(u_audioStftTex, vec2(clamp(u, 0.0, 1.0), clamp(1.0 - v, 0.0, 1.0))).a; }
vec3 fb_stft_palette(float m) {
  float x = clamp(m, 0.0, 1.0);
  vec3 c0 = vec3(0.035, 0.051, 0.078);
  vec3 c1 = vec3(0.045, 0.140, 0.340);
  vec3 c2 = vec3(0.070, 0.560, 0.680);
  vec3 c3 = vec3(0.950, 0.800, 0.260);
  if (x < 0.35) return mix(c0, c1, x / 0.35);
  if (x < 0.72) return mix(c1, c2, (x - 0.35) / 0.37);
  return mix(c2, c3, (x - 0.72) / 0.28);
}
vec3 fb_draw_wave_panel(float u, float lv, float prog) {
  vec3 col = vec3(0.035, 0.051, 0.078);
  float gx = smoothstep(0.014, 0.0, min(fract(u * 8.0), 1.0 - fract(u * 8.0)));
  float gy = smoothstep(0.018, 0.0, min(fract(lv * 4.0), 1.0 - fract(lv * 4.0)));
  col = mix(col, vec3(0.086, 0.125, 0.196), max(gx * 0.42, gy * 0.52));
  float midLine = smoothstep(0.008, 0.0, abs(lv - 0.5));
  col = mix(col, vec3(0.18, 0.26, 0.38), midLine);
  float amp = (0.5 - lv) / 0.42;
  float emax = fb_audio_env_max(u);
  float emin = fb_audio_env_min(u);
  float dmax = fb_audio_dry_max(u);
  float dmin = fb_audio_dry_min(u);
  float inDry = smoothstep(0.025, 0.0, max(amp - dmax, dmin - amp));
  float inWet = smoothstep(0.025, 0.0, max(amp - emax, emin - amp));
  col = mix(col, vec3(0.58, 0.64, 0.72), inDry * 0.22);
  col = mix(col, vec3(0.184, 0.506, 0.969), inWet * 0.45);
  float wEdge = smoothstep(0.03, 0.0, min(abs(amp - emax), abs(amp - emin)));
  col = mix(col, vec3(0.36, 0.74, 1.0), wEdge * 0.52);
  // Live oscilloscope trace at playhead
  float dw = fb_audio_wave_dry(u);
  float ww = fb_audio_wave(u);
  float dwLine = smoothstep(0.028, 0.0, abs(amp - dw * 0.86)) * step(0.45, fract(u * 64.0));
  float wwLine = smoothstep(0.026, 0.0, abs(amp - ww * 0.86));
  float wwGlow = exp(-abs(amp - ww * 0.86) * 18.0);
  col = mix(col, vec3(0.75, 0.82, 0.92), dwLine * 0.45);
  col += vec3(0.18, 0.64, 1.0) * wwGlow * 0.28;
  col = mix(col, vec3(0.48, 0.88, 1.0), wwLine * 0.95);
  // Playhead cursor
  float ph = smoothstep(0.0045, 0.0, abs(u - prog));
  col += vec3(0.16, 0.92, 0.68) * exp(-abs(u - prog) * 140.0) * 0.45;
  col += vec3(0.95, 0.99, 1.0) * ph * 0.9;
  return col;
}
vec3 fb_draw_spec_panel(float u, float lv, float prog) {
  vec4 st = texture(u_audioStftTex, vec2(clamp(u, 0.0, 1.0), clamp(1.0 - lv, 0.0, 1.0)));
  vec3 col = st.rgb;
  // Subtle log-frequency horizontal guide lines
  float g1 = smoothstep(0.008, 0.0, abs(lv - 0.22));
  float g2 = smoothstep(0.008, 0.0, abs(lv - 0.50));
  float g3 = smoothstep(0.008, 0.0, abs(lv - 0.78));
  col = mix(col, vec3(0.55, 0.70, 0.88), max(g1, max(g2, g3)) * 0.14);
  // Live dry/wet FFT magnitude slice overlay
  float fWet = fb_audio_fft(u);
  float fDry = fb_audio_fft_dry(u);
  float yWet = 0.95 - fWet * 0.76;
  float yDry = 0.95 - fDry * 0.76;
  float dLine = smoothstep(0.015, 0.0, abs(lv - yDry)) * step(0.45, fract(u * 48.0));
  float wLine = smoothstep(0.016, 0.0, abs(lv - yWet));
  float wGlow = exp(-abs(lv - yWet) * 28.0);
  col = mix(col, vec3(0.89, 0.92, 0.96), dLine * 0.65);
  col += vec3(0.22, 0.74, 0.97) * wGlow * 0.26;
  col = mix(col, vec3(0.28, 0.82, 1.0), wLine * 0.95);
  float ph = smoothstep(0.0045, 0.0, abs(u - prog));
  col += vec3(0.16, 0.92, 0.68) * exp(-abs(u - prog) * 140.0) * 0.4;
  col += vec3(0.95, 0.99, 1.0) * ph * 0.85;
  return col;
}
vec4 fb_audio_view(float u, float v, float style) {
  float prog = clamp((u_time + u_offsets.z) / max(${glslFloat(program.init.identity.duration)}, 0.001), 0.0, 1.0);
  if (style >= 1.5) {
    if (v < 0.48) return vec4(fb_draw_wave_panel(u, v / 0.48, prog), 1.0);
    if (v > 0.50) return vec4(fb_draw_spec_panel(u, (v - 0.50) / 0.50, prog), 1.0);
    return vec4(0.12, 0.20, 0.30, 1.0);
  }
  if (style >= 0.5) return vec4(fb_draw_spec_panel(u, v, prog), 1.0);
  return vec4(fb_draw_wave_panel(u, v, prog), 1.0);
}`
    : '';

  // Collect only hoisted user functions actually referenced in this pass (plus their transitive deps)
  const neededHoisted = new Set<string>();
  const requireHoisted = (fnName: string) => {
    if (neededHoisted.has(fnName)) return;
    neededHoisted.add(fnName);
    for (const d of hoistedFnDeps.get(fnName) ?? []) requireHoisted(d);
  };
  for (const [fnName, gName] of hoistedFnMap) {
    if (fullRefText.includes(`${gName}(`)) requireHoisted(fnName);
  }
  const hoistedLines: string[] = [];
  for (const fn of hoistablePureFns) {
    if (neededHoisted.has(fn.name) && hoistedFnDefs.has(fn.name)) {
      hoistedLines.push(hoistedFnDefs.get(fn.name)!);
    }
  }
  const hoistedCode = hoistedLines.join('\n');
  const helpersScanText = `${fullRefText}\n${hoistedCode}`;

  const helpersBlock = [emitUsedHelpers(helpersScanText), hoistedCode, feedbackHeader, imageHeader, audioScopeHeader, ...bufferHelperLines, ...paletteHelperLines]
    .filter(Boolean)
    .join('\n');
  const stateUniformLines = stateDecls.map(
    (st) => `uniform vec4 u_state_${st.name.replace(/[^a-zA-Z0-9_]/g, '_')};`
  );
  const frameUniformLines: string[] = [];
  for (const spec of frameUniformSpecs) {
    if (new RegExp(`\\b${spec.uniformName}\\b`).test(helpersScanText)) {
      frameUniformLines.push(`uniform float ${spec.uniformName};`);
    }
  }
  const uniformDecls = [
    ...audioUniformLines,
    ...bufferUniformLines,
    ...stateUniformLines,
    ...paramNames.map((_, idx) => `uniform float u_p${idx};`),
    ...frameUniformLines,
  ].join('\n');
  const fragOutputStmt = isMainPass
    ? `fragColor = vec4(fb_tone3(raw.rgb), clamp(raw.a, 0.0, 1.0));`
    : `fragColor = clamp(raw, 0.0, 1.0);`;

  const mainRefSrc = `${bodyBlock}\n${outColorExpr}\n${fragOutputStmt}`;
  const usesR = /\bv_r\b/.test(mainRefSrc);
  const usesTheta = /\bv_theta\b/.test(mainRefSrc);
  const usesX = usesR || usesTheta || /\bv_x\b/.test(mainRefSrc);
  const usesY = usesR || usesTheta || /\bv_y\b/.test(mainRefSrc);
  const usesU = usesX || /\bv_u\b/.test(mainRefSrc);
  const usesV = usesY || /\bv_v\b/.test(mainRefSrc);
  const usesTimeAlias = /\bv_time\b/.test(mainRefSrc);
  const usesFrame = /\bv_frame\b/.test(mainRefSrc);
  const usesT = usesTimeAlias || usesFrame || /\bv_t\b/.test(mainRefSrc);
  const isAvMode = program.render.mode === 'av';
  const usesI = isAvMode || /\bv_i\b/.test(mainRefSrc);
  const usesSr = isAvMode || /\bv_sr\b/.test(mainRefSrc);
  const usesDur = isAvMode || /\bv_dur\b/.test(mainRefSrc);

  const mainPrelude: string[] = [];
  if (usesU || usesV) mainPrelude.push('  vec2 fragPx = gl_FragCoord.xy - 0.5;');
  if (usesU) mainPrelude.push('  float v_u = u_res.x > 1.0 ? fragPx.x / (u_res.x - 1.0) : 0.0;');
  if (usesV) mainPrelude.push('  float v_v = u_res.y > 1.0 ? 1.0 - (fragPx.y / (u_res.y - 1.0)) : 0.0;');
  if (usesX) mainPrelude.push('  float fb_scaleX = u_res.x >= u_res.y ? u_res.x / max(u_res.y, 1.0) : 1.0;');
  if (usesY) mainPrelude.push('  float fb_scaleY = u_res.y > u_res.x ? u_res.y / max(u_res.x, 1.0) : 1.0;');
  if (usesX || usesY) mainPrelude.push('  float fb_zoom = max(u_viewZoom, 1e-4);');
  if (usesX) mainPrelude.push('  float v_x = ((2.0 * v_u - 1.0) * fb_scaleX) / fb_zoom + u_viewCenter.x + u_offsets.x;');
  if (usesY) mainPrelude.push('  float v_y = ((1.0 - 2.0 * v_v) * fb_scaleY) / fb_zoom + u_viewCenter.y + u_offsets.y;');
  if (usesT) mainPrelude.push('  float v_t = u_time + u_offsets.z;');
  if (usesTimeAlias) mainPrelude.push('  float v_time = v_t;');
  if (usesFrame) mainPrelude.push('  float v_frame = floor(v_t * u_fps) + u_offsets.w;');
  if (usesR) mainPrelude.push('  float v_r = length(vec2(v_x, v_y));');
  if (usesTheta) mainPrelude.push('  float v_theta = atan(v_y, v_x);');
  if (usesI) mainPrelude.push('  float v_i = 0.0;');
  if (usesSr) mainPrelude.push(`  float v_sr = ${glslFloat(program.init.identity.sampleRate)};`);
  if (usesDur) mainPrelude.push(`  float v_dur = ${glslFloat(program.init.identity.duration)};`);

  const toneBlock = isMainPass
    ? `vec3 fb_tone3(vec3 v) {
  vec3 val = v * u_exposure;
${program.render.clampOutput ? '  val = clamp(val, 0.0, 1.0);\n' : ''}  if (abs(u_gamma - 1.0) > 1e-4) val = pow(max(val, vec3(0.0)), vec3(1.0 / max(u_gamma, 0.05)));
  return clamp(val, 0.0, 1.0);
}\n`
    : '';

  const allCodeForUniformCheck = `${mainPrelude.join('\n')}\n${helpersBlock}\n${toneBlock}\n${bodyBlock}`;
  const stdUniformLines: string[] = [];
  if (/\bu_res\b/.test(allCodeForUniformCheck)) stdUniformLines.push('uniform vec2 u_res;');
  if (/\bu_time\b/.test(allCodeForUniformCheck)) stdUniformLines.push('uniform float u_time;');
  if (/\bu_fps\b/.test(allCodeForUniformCheck)) stdUniformLines.push('uniform float u_fps;');
  if (/\bu_offsets\b/.test(allCodeForUniformCheck)) stdUniformLines.push('uniform vec4 u_offsets;');
  if (/\bu_exposure\b/.test(allCodeForUniformCheck)) stdUniformLines.push('uniform float u_exposure;');
  if (/\bu_gamma\b/.test(allCodeForUniformCheck)) stdUniformLines.push('uniform float u_gamma;');
  if (/\bu_viewZoom\b/.test(allCodeForUniformCheck)) stdUniformLines.push('uniform float u_viewZoom;');
  if (/\bu_viewCenter\b/.test(allCodeForUniformCheck)) stdUniformLines.push('uniform vec2 u_viewCenter;');

  const allUniformBlock = [...stdUniformLines, uniformDecls].filter(Boolean).join('\n');

  const fragmentShader = `#version 300 es
precision highp float;

${allUniformBlock}

out vec4 fragColor;
${helpersBlock ? `${helpersBlock}\n` : ''}${toneBlock}
void main() {
${mainPrelude.join('\n')}

${bodyBlock}

  vec4 raw = ${outColorExpr};
  ${fragOutputStmt}
}
`;

    return {
      name: passName,
      isMain: isMainPass,
      fragmentShader,
      paramNames,
      inputBuffers: usedBuffers,
      usesFeedback: feedbackUsed,
      usesAudioReactive: hasAudioUniforms,
      usesImageInput: imageInputUsed,
      usesAudioScope: audioScopeUsed,
      usesHistory: usesHistoryLocal,
    };
  };

  const bufferPasses = declaredBuffers.map((buf) => compilePass(buf.name, buf.operations, false));
  const mainPass = compilePass('main', program.process.operations, true);
  const dryPassIndex = bufferPasses.length;
  const postCompiled = compilePostGlslPasses(rawProgram, paramNames);
  const allPasses: GlslPassSpec[] = postCompiled.hasVisualPost
    ? [
        ...bufferPasses,
        { ...mainPass, isMain: false },
        ...postCompiled.passes,
      ]
    : [...bufferPasses, mainPass];

  const anyFeedback = allPasses.some((p) => p.usesFeedback);
  const anyAudio = allPasses.some((p) => p.usesAudioReactive);
  const anyImage = allPasses.some((p) => p.usesImageInput);
  const anyAudioScope = allPasses.some((p) => p.usesAudioScope);
  const anyHistory = allPasses.some((p) => p.usesHistory);
  const hasMultiPass = bufferPasses.length > 0 || postCompiled.hasVisualPost;

  const stateNames = stateDecls.map((st) => st.name);
  return {
    success: true,
    fragmentShader: mainPass.fragmentShader,
    paramNames,
    usesFeedback: anyFeedback,
    usesAudioReactive: anyAudio,
    usesImageInput: anyImage,
    usesAudioScope: anyAudioScope,
    usesMultiPass: hasMultiPass,
    ...(anyHistory ? { usesHistory: true, historyDepth: 1 } : {}),
    ...(stateNames.length > 0 ? { stateNames } : {}),
    hasPost: Boolean(rawProgram.post?.present && rawProgram.post.items.length > 0),
    hasVisualPost: postCompiled.hasVisualPost,
    ...(frameUniformSpecs.length > 0 ? { frameUniforms: frameUniformSpecs } : {}),
    ...(hasMultiPass ? { dryPassIndex, passes: allPasses } : {}),
    ...(postCompiled.asciiAtlases.length > 0 ? { asciiAtlases: postCompiled.asciiAtlases } : {}),
    ...(postCompiled.kernelTextures.length > 0 ? { kernelTextures: postCompiled.kernelTextures } : {}),
  };
}

/**
 * Compiles a lightweight once-per-frame JS evaluator for hoisted `frameUniforms`
 * returned by `compileFbmslToGlsl(program, { hoistFrameUniforms: true })`.
 */
export function compileFrameUniformEvaluator(
  specs: FrameUniformSpec[],
  paramNames: string[],
  userFns: FbmslFunctionDecl[] = []
): ((
  t: number,
  frame: number,
  sr: number,
  dur: number,
  params: Record<string, number>,
  out: Float32Array
) => void) | null {
  if (specs.length === 0) return null;
  const fnMap = new Map<string, FbmslFunctionDecl>();
  for (const fn of userFns) fnMap.set(fn.name, fn);
  const pIdx = new Map<string, number>();
  paramNames.forEach((n, i) => pIdx.set(n, i));
  const vRef = new Map<string, string>();
  const toJs = (e: FbmslExpr, scope: Map<string, string> | null, depth = 0): string | null => {
    if (depth > 32) return null;
    switch (e.type) {
      case 'number': return Number.isFinite(e.value) ? `${e.value}` : '0';
      case 'ident':
        if (scope?.has(e.name)) return scope.get(e.name)!;
        if (e.name in MATH_CONSTANTS) return `${MATH_CONSTANTS[e.name]}`;
        if (e.name === 't' || e.name === 'time') return '_t';
        if (e.name === 'frame') return '_f';
        if (e.name === 'sr') return '_sr';
        if (e.name === 'dur') return '_dur';
        if (vRef.has(e.name)) return vRef.get(e.name)!;
        if (pIdx.has(e.name)) return `_p${pIdx.get(e.name)!}`;
        return '0';
      case 'unary': {
        const inner = toJs(e.operand, scope, depth + 1);
        if (inner === null) return null;
        return e.op === '-' ? `(-(${inner}))` : `((${inner})===0?1:0)`;
      }
      case 'binary': {
        const l = toJs(e.left, scope, depth + 1);
        const r = toJs(e.right, scope, depth + 1);
        if (l === null || r === null) return null;
        if (e.op === '^') return `Math.pow(${l},${r})`;
        if (e.op === '/') return `((${r})!==0?(${l})/(${r}):0)`;
        if (e.op === '==') return `((${l})===(${r})?1:0)`;
        if (e.op === '!=') return `((${l})!==(${r})?1:0)`;
        if (['<', '<=', '>', '>='].includes(e.op)) return `((${l})${e.op}(${r})?1:0)`;
        if (e.op === '&&' || e.op === '||') return `(((${l})!==0${e.op}(${r})!==0)?1:0)`;
        return `((${l})${e.op}(${r}))`;
      }
      case 'ternary': {
        const c = toJs(e.condition, scope, depth + 1);
        const a = toJs(e.consequent, scope, depth + 1);
        const b = toJs(e.alternate, scope, depth + 1);
        if (c === null || a === null || b === null) return null;
        return `((${c})!==0?(${a}):(${b}))`;
      }
      case 'call': {
        const args: string[] = [];
        for (const arg of e.args) {
          const js = toJs(arg, scope, depth + 1);
          if (js === null) return null;
          args.push(js);
        }
        if (fnMap.has(e.name)) {
          const fn = fnMap.get(e.name)!;
          const next = new Map(scope ?? []);
          fn.params.forEach((pn, i) => next.set(pn, `(${args[i] ?? '0'})`));
          return toJs(fn.body, next, depth + 1);
        }
        switch (e.name) {
          case 'sin': case 'cos': case 'tan': case 'asin': case 'acos':
          case 'atan': case 'sinh': case 'cosh': case 'tanh': case 'abs':
          case 'floor': case 'ceil': case 'round': case 'sign': case 'min':
          case 'max': case 'sqrt': case 'exp': case 'log': case 'atan2':
            return `Math.${e.name}(${args.join(',')})`;
          case 'pow': return `Math.pow(${args[0] ?? '0'},${args[1] ?? '1'})`;
          case 'fract': return `((${args[0] ?? '0'})-Math.floor(${args[0] ?? '0'}))`;
          case 'clamp': return `Math.max(${args[1] ?? '0'},Math.min(${args[2] ?? '1'},${args[0] ?? '0'}))`;
          case 'mix': case 'lerp':
            return `((${args[0] ?? '0'})+((${args[1] ?? '0'})-(${args[0] ?? '0'}))*(${args[2] ?? '0'}))`;
          default: return null;
        }
      }
      default:
        return null;
    }
  };
  const lines: string[] = [];
  for (let i = 0; i < paramNames.length; i++) {
    lines.push(`const _p${i} = _params[${JSON.stringify(paramNames[i])}] ?? 0;`);
  }
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    const rhs = toJs(s.expr, null);
    if (rhs === null) return null;
    lines.push(`const _u${i} = (${rhs}); _out[${i}] = Number.isFinite(_u${i}) ? _u${i} : 0;`);
    vRef.set(s.varName, `_u${i}`);
  }
  try {
    return new Function('_t', '_f', '_sr', '_dur', '_params', '_out', lines.join('\n')) as (
      t: number,
      frame: number,
      sr: number,
      dur: number,
      params: Record<string, number>,
      out: Float32Array
    ) => void;
  } catch {
    return null;
  }
}
