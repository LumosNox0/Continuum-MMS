import {
  evalConstArrayOrScalar,
  isArrayValue,
  kGauss,
  kMotion,
  type FbmslArrayValue,
} from './arrayMath';
import { buildAsciiAtlas, type AsciiAtlas } from './asciiMask';
import { classifyPostBlock } from './postProcessor';
import { MATH_CONSTANTS } from './stdlib';
import type { FbmslExpr, FbmslOperation, FbmslPostStage, FbmslProgram } from './types';

export interface GlslAsciiAtlasSpec {
  id: number;
  rampKey: string;
  glyphCount: number;
  width: number;
  height: number;
  data: Uint8Array;
}

export interface GlslKernelTextureSpec {
  id: number;
  width: number;
  height: number;
  /** RGBA32F packed row-major: .r stores kernel weight (preserves negatives & exact floats) */
  data: Float32Array;
}

export interface GlslPostPassMeta {
  isPost: true;
  /** 'color' writes to ping-pong color buffer; 'mask' writes scalar mask in .r to named mask FBO */
  passKind: 'color' | 'mask';
  maskName?: string;
  /** Reads from previous color pass (`u_post_prev`) */
  readsPrev: boolean;
  /** Reads from dry `process` output (`u_post_orig`) */
  readsOrig: boolean;
  /** Named mask FBOs bound to `u_mask_0`, `u_mask_1`, ... */
  inputMasks: string[];
  /** ASCII atlas IDs bound to `u_ascii_0`, `u_ascii_1`, ... */
  asciiAtlasIds: number[];
  /** Kernel texture IDs bound to `u_kernel_0`, `u_kernel_1`, ... */
  kernelTextureIds: number[];
}

export interface GlslPostPassSpec {
  name: string;
  isMain: boolean;
  fragmentShader: string;
  paramNames: string[];
  inputBuffers: string[];
  usesFeedback: boolean;
  usesAudioReactive: boolean;
  usesImageInput: boolean;
  postMeta: GlslPostPassMeta;
}

export interface PostGlslResult {
  hasVisualPost: boolean;
  passes: GlslPostPassSpec[];
  asciiAtlases: GlslAsciiAtlasSpec[];
  kernelTextures: GlslKernelTextureSpec[];
}

function gf(n: number): string {
  if (!Number.isFinite(n)) return '0.0';
  if (Number.isInteger(n)) return `${n}.0`;
  const s = n.toString();
  return s.includes('.') || s.includes('e') || s.includes('E') ? s : `${s}.0`;
}

function safeId(name: string): string {
  return `v_${name.replace(/[^a-zA-Z0-9_]/g, '_')}`;
}

function edgeModeCode(expr: FbmslExpr | undefined): number {
  if (expr?.type === 'string') {
    const s = expr.value.toLowerCase();
    if (s === 'wrap') return 1;
    if (s === 'mirror') return 2;
    if (s === 'zero') return 3;
  }
  return 0; // clamp
}

const POST_HELPER_DEFS: Record<string, { code: string; deps?: string[] }> = {
  fb_clamp01: { code: 'float fb_clamp01(float v) { return clamp(v, 0.0, 1.0); }' },
  fb_div: { code: 'float fb_div(float a, float b) { return abs(b) < 1e-12 ? 0.0 : a / b; }' },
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
  fb_smoothstep: {
    code: `float fb_smoothstep(float e0, float e1, float x) {
  if (e0 == e1) return x < e0 ? 0.0 : 1.0;
  float u = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
  return u * u * (3.0 - 2.0 * u);
}`,
  },
  fb_luma: {
    code: `float fb_luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float fb_luma(float r, float g, float b) { return 0.2126 * r + 0.7152 * g + 0.0722 * b; }`,
  },
  fb_saturate: {
    code: 'float fb_saturate(float x, float d) { float dd = max(0.1, d); float n = tanh(dd); return n > 1e-6 ? tanh(x * dd) / n : x; }',
  },
  fb_limiter: {
    code: `float fb_limiter(float x, float c) {
  float cc = clamp(c, 0.05, 1.0);
  if (abs(x) <= cc) return x;
  return sign(x) * (cc + (1.0 - cc) * tanh((abs(x) - cc) / max(0.05, 1.0 - cc)));
}`,
  },
  fb_hsv_to_rgb: {
    code: `vec3 fb_hsv_to_rgb(float h, float s, float v) {
  float hue = fract(h);
  float sat = clamp(s, 0.0, 1.0);
  vec3 k = clamp(abs(mod(hue * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return clamp(v * mix(vec3(1.0), k, sat), 0.0, 1.0);
}`,
  },
  fb_rgb_to_hsv: {
    code: `vec3 fb_rgb_to_hsv(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float d = mx - mn;
  float s = mx < 1e-6 ? 0.0 : d / mx;
  float h = 0.0;
  if (d >= 1e-6) {
    if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
    else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    h /= 6.0;
  }
  return vec3(h, s, mx);
}`,
  },
  fb_hsl_to_rgb: {
    code: `vec3 fb_hsl_to_rgb(float h, float s, float l) {
  float hue = fract(h);
  float ss = clamp(s, 0.0, 1.0);
  float ll = clamp(l, 0.0, 1.0);
  float c = (1.0 - abs(2.0 * ll - 1.0)) * ss;
  vec3 k = clamp(abs(mod(hue * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return clamp(ll + c * (k - 0.5), 0.0, 1.0);
}`,
  },
  fb_rgb_to_hsl: {
    code: `vec3 fb_rgb_to_hsl(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float l = (mx + mn) * 0.5;
  float d = mx - mn;
  if (d < 1e-6) return vec3(0.0, 0.0, l);
  float s = l > 0.5 ? d / max(1e-5, 2.0 - mx - mn) : d / max(1e-5, mx + mn);
  float h = 0.0;
  if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
  else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
  else h = (c.r - c.g) / d + 4.0;
  return vec3(h / 6.0, s, l);
}`,
  },
  fb_yuv_to_rgb: {
    code: `vec3 fb_yuv_to_rgb(float y, float u, float v) {
  return clamp(vec3(y + 1.13983 * v, y - 0.39465 * u - 0.58060 * v, y + 2.03211 * u), 0.0, 1.0);
}`,
  },
  fb_rgb_to_yuv: {
    code: `vec3 fb_rgb_to_yuv(vec3 c) {
  float y = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  return vec3(y, (c.b - y) * 0.493, (c.r - y) * 0.877);
}`,
  },
  fb_cmyk_to_rgb: {
    code: `vec3 fb_cmyk_to_rgb(float c, float m, float y, float k) {
  float ik = 1.0 - k;
  return clamp(vec3((1.0 - c) * ik, (1.0 - m) * ik, (1.0 - y) * ik), 0.0, 1.0);
}`,
  },
  fb_rgb_to_cmyk: {
    code: `vec4 fb_rgb_to_cmyk(vec3 c) {
  float k = 1.0 - max(c.r, max(c.g, c.b));
  if (k >= 0.9999) return vec4(0.0, 0.0, 0.0, 1.0);
  float d = 1.0 - k;
  return vec4((1.0 - c.r - k) / d, (1.0 - c.g - k) / d, (1.0 - c.b - k) / d, k);
}`,
  },
  fb_sample_edge: {
    code: `vec4 fb_sample_edge(sampler2D tex, vec2 uv, int mode) {
  if (mode == 3) {
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
    return texture(tex, uv);
  }
  if (mode == 1) return texture(tex, fract(uv));
  if (mode == 2) {
    vec2 m = abs(mod(uv, 2.0));
    return texture(tex, mix(m, 2.0 - m, step(1.0, m)));
  }
  return texture(tex, clamp(uv, 0.0, 1.0));
}`,
  },
  fb_edge_mag: {
    deps: ['fb_luma'],
    code: `float fb_edge_mag(sampler2D tex, vec2 uv, vec2 texel) {
  float tl = fb_luma(texture(tex, clamp(uv + vec2(-texel.x, texel.y), 0.0, 1.0)).rgb);
  float tc = fb_luma(texture(tex, clamp(uv + vec2(0.0, texel.y), 0.0, 1.0)).rgb);
  float tr = fb_luma(texture(tex, clamp(uv + vec2(texel.x, texel.y), 0.0, 1.0)).rgb);
  float ml = fb_luma(texture(tex, clamp(uv + vec2(-texel.x, 0.0), 0.0, 1.0)).rgb);
  float mr = fb_luma(texture(tex, clamp(uv + vec2(texel.x, 0.0), 0.0, 1.0)).rgb);
  float bl = fb_luma(texture(tex, clamp(uv + vec2(-texel.x, -texel.y), 0.0, 1.0)).rgb);
  float bc = fb_luma(texture(tex, clamp(uv + vec2(0.0, -texel.y), 0.0, 1.0)).rgb);
  float br = fb_luma(texture(tex, clamp(uv + vec2(texel.x, -texel.y), 0.0, 1.0)).rgb);
  float gx = -tl + tr - 2.0 * ml + 2.0 * mr - bl + br;
  float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
  return clamp(sqrt(gx * gx + gy * gy), 0.0, 1.0);
}`,
  },
  fb_ascii_sample: {
    code: `float fb_ascii_sample(sampler2D atlas, float glyphCount, float val, float cellSize, vec2 fragPx, vec2 res, float inv) {
  float t = clamp(val, 0.0, 1.0);
  if (inv > 0.5) t = 1.0 - t;
  float gi = clamp(floor(t * (glyphCount - 1.0) + 0.5), 0.0, glyphCount - 1.0);
  float rawCs = (cellSize > 0.0 && cellSize < 1.0) ? cellSize * min(res.x, res.y) : cellSize;
  float cs = clamp(rawCs, 2.0, 256.0);
  vec2 cell = fract(fragPx / cs);
  vec2 auv = vec2((gi + clamp(cell.x, 0.01, 0.99)) / max(glyphCount, 1.0), clamp(1.0 - cell.y, 0.01, 0.99));
  return texture(atlas, auv).r;
}`,
  },
  fb_ascii_sample_at: {
    deps: ['fb_ascii_sample'],
    code: `float fb_ascii_sample_at(sampler2D atlas, float glyphCount, float val, float cellSize, float au, float av, vec2 res, float inv) {
  return fb_ascii_sample(atlas, glyphCount, val, cellSize, vec2(au * res.x, (1.0 - av) * res.y), res, inv);
}`,
  },
  fb_bayer4: {
    code: `float fb_bayer4(ivec2 px) {
  const float m[16] = float[16](
    0.0, 0.5, 0.125, 0.625,
    0.75, 0.25, 0.875, 0.375,
    0.1875, 0.6875, 0.0625, 0.5625,
    0.9375, 0.4375, 0.8125, 0.3125
  );
  return m[(px.y & 3) * 4 + (px.x & 3)];
}`,
  },
  fb_blue_noise: {
    code: `float fb_blue_noise(vec2 px) {
  return fract(52.9829189 * fract(dot(floor(px), vec2(0.06711056, 0.00583715))));
}`,
  },
  fb_dither_apply: {
    code: `vec4 fb_dither_apply(vec4 c, float levels, float strength, float threshold) {
  float lv = max(2.0, floor(levels + 0.5));
  float st = clamp(strength, 0.0, 2.0);
  float offset = (threshold - 0.5) * (st / (lv - 1.0));
  vec3 q = floor(clamp(c.rgb + offset, 0.0, 1.0) * (lv - 1.0) + 0.5) / (lv - 1.0);
  return vec4(q, c.a);
}`,
  },
  fb_grad_map2: {
    deps: ['fb_luma'],
    code: `vec4 fb_grad_map2(vec4 c, vec3 c0, vec3 c1) {
  float t = clamp(fb_luma(c.rgb), 0.0, 1.0);
  return vec4(mix(c0, c1, t), c.a);
}`,
  },
  fb_grad_map3: {
    deps: ['fb_luma'],
    code: `vec4 fb_grad_map3(vec4 c, vec3 c0, vec3 c1, vec3 c2) {
  float t = clamp(fb_luma(c.rgb), 0.0, 1.0);
  vec3 col = t < 0.5 ? mix(c0, c1, t * 2.0) : mix(c1, c2, (t - 0.5) * 2.0);
  return vec4(col, c.a);
}`,
  },
  fb_grad_map4: {
    deps: ['fb_luma'],
    code: `vec4 fb_grad_map4(vec4 c, vec3 c0, vec3 c1, vec3 c2, vec3 c3) {
  float t = clamp(fb_luma(c.rgb), 0.0, 1.0) * 3.0;
  vec3 col = t < 1.0 ? mix(c0, c1, t)
    : t < 2.0 ? mix(c1, c2, t - 1.0)
    : mix(c2, c3, t - 2.0);
  return vec4(col, c.a);
}`,
  },
  fb_chroma_ab: {
    code: `vec4 fb_chroma_ab(sampler2D tex, vec2 uv, vec2 res, float amount, float angle) {
  float scale = (abs(amount) > 0.0 && abs(amount) < 0.25) ? amount * min(res.x, res.y) : amount;
  vec2 dir = vec2(cos(angle), sin(angle)) * (scale / max(res, 1.0));
  float r = texture(tex, clamp(uv + dir, 0.0, 1.0)).r;
  vec4 c = texture(tex, clamp(uv, 0.0, 1.0));
  float b = texture(tex, clamp(uv - dir, 0.0, 1.0)).b;
  return vec4(r, c.g, b, c.a);
}`,
  },
  fb_morph_1d: {
    code: `vec4 fb_morph_1d(sampler2D tex, vec2 uv, vec2 texel, int radius, bool isMax, bool horizontal) {
  int r = clamp(radius, 1, 8);
  vec4 acc = texture(tex, clamp(uv, 0.0, 1.0));
  vec3 best = acc.rgb;
  vec2 stepUv = horizontal ? vec2(texel.x, 0.0) : vec2(0.0, texel.y);
  for (int i = 1; i <= 8; i++) {
    if (i > r) break;
    vec3 a = texture(tex, clamp(uv - float(i) * stepUv, 0.0, 1.0)).rgb;
    vec3 b = texture(tex, clamp(uv + float(i) * stepUv, 0.0, 1.0)).rgb;
    best = isMax ? max(best, max(a, b)) : min(best, min(a, b));
  }
  return vec4(best, acc.a);
}`,
  },
  fb_morph_2d: {
    code: `vec4 fb_morph_2d(sampler2D tex, vec2 uv, vec2 texel, int radius, bool isMax) {
  int r = clamp(radius, 1, 8);
  vec4 acc = texture(tex, clamp(uv, 0.0, 1.0));
  vec3 best = acc.rgb;
  for (int dy = -8; dy <= 8; dy++) {
    if (abs(dy) > r) continue;
    for (int dx = -8; dx <= 8; dx++) {
      if (abs(dx) > r) continue;
      if (dx == 0 && dy == 0) continue;
      vec3 s = texture(tex, clamp(uv + vec2(float(dx), float(dy)) * texel, 0.0, 1.0)).rgb;
      best = isMax ? max(best, s) : min(best, s);
    }
  }
  return vec4(best, acc.a);
}`,
  },
  fb_med9: {
    code: `float fb_med9(float v[9]) {
  for (int i = 0; i < 5; i++) {
    int minIdx = i;
    for (int j = i + 1; j < 9; j++) {
      if (v[j] < v[minIdx]) minIdx = j;
    }
    float tmp = v[i]; v[i] = v[minIdx]; v[minIdx] = tmp;
  }
  return v[4];
}`,
  },
  fb_median3: {
    deps: ['fb_med9'],
    code: `vec4 fb_median3(sampler2D tex, vec2 uv, vec2 texel) {
  float rr[9]; float gg[9]; float bb[9];
  int k = 0;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec3 c = texture(tex, clamp(uv + vec2(float(dx), float(dy)) * texel, 0.0, 1.0)).rgb;
      rr[k] = c.r; gg[k] = c.g; bb[k] = c.b; k++;
    }
  }
  return vec4(fb_med9(rr), fb_med9(gg), fb_med9(bb), texture(tex, clamp(uv, 0.0, 1.0)).a);
}`,
  },
  fb_med25: {
    code: `float fb_med25(float v[25]) {
  for (int i = 0; i < 13; i++) {
    int minIdx = i;
    for (int j = i + 1; j < 25; j++) {
      if (v[j] < v[minIdx]) minIdx = j;
    }
    float tmp = v[i]; v[i] = v[minIdx]; v[minIdx] = tmp;
  }
  return v[12];
}`,
  },
  fb_median5: {
    deps: ['fb_med25'],
    code: `vec4 fb_median5(sampler2D tex, vec2 uv, vec2 texel) {
  float rr[25]; float gg[25]; float bb[25];
  int k = 0;
  for (int dy = -2; dy <= 2; dy++) {
    for (int dx = -2; dx <= 2; dx++) {
      vec3 c = texture(tex, clamp(uv + vec2(float(dx), float(dy)) * texel, 0.0, 1.0)).rgb;
      rr[k] = c.r; gg[k] = c.g; bb[k] = c.b; k++;
    }
  }
  return vec4(fb_med25(rr), fb_med25(gg), fb_med25(bb), texture(tex, clamp(uv, 0.0, 1.0)).a);
}`,
  },
  fb_bilateral: {
    code: `vec4 fb_bilateral(sampler2D tex, vec2 uv, vec2 texel, int radius, float sigmaSpace, float sigmaColor) {
  int r = clamp(radius, 1, 4);
  float ss = max(0.2, sigmaSpace);
  float sc = max(0.02, sigmaColor);
  float invS2 = 0.5 / (ss * ss);
  float invC2 = 0.5 / (sc * sc);
  vec4 center = texture(tex, clamp(uv, 0.0, 1.0));
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int dy = -4; dy <= 4; dy++) {
    if (abs(dy) > r) continue;
    for (int dx = -4; dx <= 4; dx++) {
      if (abs(dx) > r) continue;
      vec3 s = texture(tex, clamp(uv + vec2(float(dx), float(dy)) * texel, 0.0, 1.0)).rgb;
      vec3 d = s - center.rgb;
      float dist2 = float(dx * dx + dy * dy);
      float w = exp(-dist2 * invS2 - dot(d, d) * invC2);
      acc += s * w;
      wsum += w;
    }
  }
  return vec4(wsum > 1e-6 ? acc / wsum : center.rgb, center.a);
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
    code: `vec3 fb_thin_film(float thicknessNm, float cosTheta, float ior) {
  float c = clamp(abs(cosTheta), 0.0, 1.0);
  float n = max(1.0, ior);
  float sin2 = max(0.0, 1.0 - c * c) / (n * n);
  float cosT = sqrt(max(0.0, 1.0 - sin2));
  float opd = 2.0 * n * max(0.0, thicknessNm) * cosT;
  return vec3(
    0.5 - 0.5 * cos(6.28318530718 * opd / 650.0),
    0.5 - 0.5 * cos(6.28318530718 * opd / 532.0),
    0.5 - 0.5 * cos(6.28318530718 * opd / 450.0)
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
  fb_dispersion: {
    deps: ['fb_spectrum'],
    code: `vec4 fb_dispersion(sampler2D tex, vec2 uv, vec2 res, float amount, float angle) {
  float scale = amount * min(res.x, res.y);
  vec2 dir = vec2(cos(angle), sin(angle)) * (scale / max(res, vec2(1.0)));
  vec3 acc = vec3(0.0); vec3 wsum = vec3(0.0);
  float bands[5] = float[5](450.0, 500.0, 550.0, 600.0, 660.0);
  for (int i = 0; i < 5; i++) {
    float sh = (float(i) / 4.0 - 0.5) * 2.0;
    vec3 w = fb_spectrum(bands[i]);
    vec3 s = texture(tex, clamp(uv + dir * sh, 0.0, 1.0)).rgb;
    acc += s * w; wsum += w;
  }
  return vec4(acc / max(wsum, vec3(1e-5)), texture(tex, clamp(uv, 0.0, 1.0)).a);
}`,
  },
  fb_refract_post: {
    deps: ['fb_luma'],
    code: `vec4 fb_refract_post(sampler2D tex, sampler2D htex, vec2 uv, vec2 res, float strength) {
  vec2 tx = 1.0 / max(res, vec2(1.0));
  float gx = fb_luma(texture(htex, clamp(uv + vec2(tx.x, 0.0), 0.0, 1.0)).rgb) - fb_luma(texture(htex, clamp(uv - vec2(tx.x, 0.0), 0.0, 1.0)).rgb);
  float gy = fb_luma(texture(htex, clamp(uv + vec2(0.0, tx.y), 0.0, 1.0)).rgb) - fb_luma(texture(htex, clamp(uv - vec2(0.0, tx.y), 0.0, 1.0)).rgb);
  vec2 off = -vec2(gx, gy) * strength * 2.5 * min(res.x, res.y) * tx;
  return texture(tex, clamp(uv + off, 0.0, 1.0));
}`,
  },
  fb_bokeh: {
    code: `vec4 fb_bokeh(sampler2D tex, vec2 uv, vec2 res, float radius, float blades) {
  int r = int(clamp(floor(radius + 0.5), 1.0, 8.0));
  float nb = clamp(floor(blades + 0.5), 3.0, 12.0);
  float sector = 6.28318530718 / nb;
  float halfS = sector * 0.5;
  float cosH = cos(halfS);
  vec2 tx = 1.0 / max(res, vec2(1.0));
  vec3 acc = vec3(0.0); float cnt = 0.0;
  for (int dy = -8; dy <= 8; dy++) {
    if (abs(dy) > r) continue;
    for (int dx = -8; dx <= 8; dx++) {
      if (abs(dx) > r) continue;
      float d = length(vec2(float(dx), float(dy)));
      if (d > 0.0) {
        float a = atan(float(dy), float(dx));
        float rel = mod(mod(a, sector) + sector, sector) - halfS;
        float polyR = (float(r) * cosH) / max(0.2, cos(rel));
        if (d > polyR) continue;
      }
      acc += texture(tex, clamp(uv + vec2(float(dx), float(dy)) * tx, 0.0, 1.0)).rgb;
      cnt += 1.0;
    }
  }
  return vec4(acc / max(cnt, 1.0), texture(tex, clamp(uv, 0.0, 1.0)).a);
}`,
  },
  fb_ht_dot: {
    code: `float fb_ht_dot(vec2 px, float cell, float deg, float ink) {
  float a = deg * 0.0174532925;
  float ca = cos(a); float sa = sin(a);
  vec2 rot = vec2(px.x * ca - px.y * sa, px.x * sa + px.y * ca) / max(cell, 2.0);
  vec2 f = fract(rot) - 0.5;
  float rad = sqrt(clamp(ink, 0.0, 1.0)) * 0.55;
  return length(f) <= rad ? 1.0 : 0.0;
}`,
  },
  fb_halftone_cmyk: {
    deps: ['fb_rgb_to_cmyk', 'fb_ht_dot'],
    code: `vec4 fb_halftone_cmyk(sampler2D tex, vec2 uv, vec2 fragPx, float cell, float baseDeg) {
  vec4 c = texture(tex, clamp(uv, 0.0, 1.0));
  vec4 k4 = fb_rgb_to_cmyk(clamp(c.rgb, 0.0, 1.0));
  float dc = fb_ht_dot(fragPx, cell, 15.0 + baseDeg, k4.x);
  float dm = fb_ht_dot(fragPx, cell, 75.0 + baseDeg, k4.y);
  float dy = fb_ht_dot(fragPx, cell, 0.0 + baseDeg, k4.z);
  float dk = fb_ht_dot(fragPx, cell, 45.0 + baseDeg, k4.w);
  return vec4(vec3(1.0 - dc, 1.0 - dm, 1.0 - dy) * (1.0 - dk), c.a);
}`,
  },
};

function emitUsedPostHelpers(src: string): string {
  const needed = new Set<string>();
  const requireFn = (name: string) => {
    if (needed.has(name)) return;
    const def = POST_HELPER_DEFS[name];
    if (!def) return;
    needed.add(name);
    def.deps?.forEach(requireFn);
  };
  for (const name of Object.keys(POST_HELPER_DEFS)) {
    if (src.includes(`${name}(`)) requireFn(name);
  }
  const emitted = new Set<string>();
  const out: string[] = [];
  const emitFn = (name: string) => {
    if (emitted.has(name) || !needed.has(name)) return;
    const def = POST_HELPER_DEFS[name];
    if (!def) return;
    def.deps?.forEach(emitFn);
    emitted.add(name);
    out.push(def.code);
  };
  for (const name of Object.keys(POST_HELPER_DEFS)) emitFn(name);
  return out.join('\n');
}

/**
 * Generates an inline GLSL function computing a convolution over `texName`.
 * Small kernels are unrolled for maximum register throughput; large kernels
 * (>9 taps 1D or >25 taps 2D) read from an RGBA32F `DataTexture` via `texelFetch`
 * so shaders stay compact and compile fast in WebGL2.
 */
function buildConvolveFunction(
  fnName: string,
  kernel: FbmslArrayValue,
  edgeMode: number,
  axis: 'both' | 'x' | 'y',
  registerKernelTex: (w: number, h: number, data: Float32Array) => number
): string {
  const texelExpr = 'vec2 fb_texel = 1.0 / max(u_res, 1.0);';
  if (kernel.dims.length === 1 || axis !== 'both') {
    const data = kernel.data;
    const len = data.length;
    const half = Math.floor(len / 2);
    const useTex = (axis !== 'both' && len > 9) || (axis === 'both' && len > 5);
    if (useTex) {
      const packed = new Float32Array(len * 4);
      for (let i = 0; i < len; i++) packed[i * 4] = data[i];
      const texId = registerKernelTex(len, 1, packed);
      const lines: string[] = [];
      lines.push(`vec4 ${fnName}(sampler2D tex, vec2 uv) {`);
      lines.push(`  ${texelExpr}`);
      lines.push('  vec4 acc = vec4(0.0);');
      if (axis === 'x') {
        lines.push(`  for (int i = 0; i < ${len}; i++) {`);
        lines.push(`    float w = texelFetch(u_kernel_${texId}, ivec2(i, 0), 0).r;`);
        lines.push(`    acc += fb_sample_edge(tex, uv + vec2(float(i - ${half}) * fb_texel.x, 0.0), ${edgeMode}) * w;`);
        lines.push('  }');
      } else if (axis === 'y') {
        lines.push(`  for (int i = 0; i < ${len}; i++) {`);
        lines.push(`    float w = texelFetch(u_kernel_${texId}, ivec2(i, 0), 0).r;`);
        lines.push(`    acc += fb_sample_edge(tex, uv + vec2(0.0, float(i - ${half}) * fb_texel.y), ${edgeMode}) * w;`);
        lines.push('  }');
      } else {
        lines.push(`  for (int ky = 0; ky < ${len}; ky++) {`);
        lines.push(`    float wy = texelFetch(u_kernel_${texId}, ivec2(ky, 0), 0).r;`);
        lines.push(`    for (int kx = 0; kx < ${len}; kx++) {`);
        lines.push(`      float wx = texelFetch(u_kernel_${texId}, ivec2(kx, 0), 0).r;`);
        lines.push(`      acc += fb_sample_edge(tex, uv + vec2(float(kx - ${half}) * fb_texel.x, float(ky - ${half}) * fb_texel.y), ${edgeMode}) * (wy * wx);`);
        lines.push('    }');
        lines.push('  }');
      }
      lines.push('  return vec4(acc.rgb, texture(tex, clamp(uv, 0.0, 1.0)).a);');
      lines.push('}');
      return lines.join('\n');
    }
    const lines: string[] = [];
    lines.push(`vec4 ${fnName}(sampler2D tex, vec2 uv) {`);
    lines.push(`  ${texelExpr}`);
    lines.push('  vec4 acc = vec4(0.0);');
    if (axis === 'x') {
      for (let i = 0; i < data.length; i++) {
        const w = data[i];
        if (Math.abs(w) < 1e-7) continue;
        lines.push(`  acc += fb_sample_edge(tex, uv + vec2(${gf(i - half)} * fb_texel.x, 0.0), ${edgeMode}) * ${gf(w)};`);
      }
    } else if (axis === 'y') {
      for (let i = 0; i < data.length; i++) {
        const w = data[i];
        if (Math.abs(w) < 1e-7) continue;
        lines.push(`  acc += fb_sample_edge(tex, uv + vec2(0.0, ${gf(i - half)} * fb_texel.y), ${edgeMode}) * ${gf(w)};`);
      }
    } else {
      for (let ky = 0; ky < data.length; ky++) {
        for (let kx = 0; kx < data.length; kx++) {
          const w = data[ky] * data[kx];
          if (Math.abs(w) < 1e-6) continue;
          lines.push(
            `  acc += fb_sample_edge(tex, uv + vec2(${gf(kx - half)} * fb_texel.x, ${gf(ky - half)} * fb_texel.y), ${edgeMode}) * ${gf(w)};`
          );
        }
      }
    }
    lines.push('  return vec4(acc.rgb, texture(tex, clamp(uv, 0.0, 1.0)).a);');
    lines.push('}');
    return lines.join('\n');
  }

  const [rows, cols] = kernel.dims;
  const halfR = Math.floor(rows / 2);
  const halfC = Math.floor(cols / 2);
  if (rows * cols > 25) {
    const packed = new Float32Array(rows * cols * 4);
    for (let i = 0; i < rows * cols; i++) packed[i * 4] = kernel.data[i];
    const texId = registerKernelTex(cols, rows, packed);
    const lines: string[] = [];
    lines.push(`vec4 ${fnName}(sampler2D tex, vec2 uv) {`);
    lines.push(`  ${texelExpr}`);
    lines.push('  vec4 acc = vec4(0.0);');
    lines.push(`  for (int r = 0; r < ${rows}; r++) {`);
    lines.push(`    for (int c = 0; c < ${cols}; c++) {`);
    lines.push(`      float w = texelFetch(u_kernel_${texId}, ivec2(c, r), 0).r;`);
    lines.push(`      acc += fb_sample_edge(tex, uv + vec2(float(c - ${halfC}) * fb_texel.x, float(-(r - ${halfR})) * fb_texel.y), ${edgeMode}) * w;`);
    lines.push('    }');
    lines.push('  }');
    lines.push('  return vec4(acc.rgb, texture(tex, clamp(uv, 0.0, 1.0)).a);');
    lines.push('}');
    return lines.join('\n');
  }
  const lines: string[] = [];
  lines.push(`vec4 ${fnName}(sampler2D tex, vec2 uv) {`);
  lines.push(`  ${texelExpr}`);
  lines.push('  vec4 acc = vec4(0.0);');
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const w = kernel.data[r * cols + c];
      if (Math.abs(w) < 1e-7) continue;
      // GLSL uv.y is bottom-up, kernel row 0 is top -> negate dy
      lines.push(
        `  acc += fb_sample_edge(tex, uv + vec2(${gf(c - halfC)} * fb_texel.x, ${gf(-(r - halfR))} * fb_texel.y), ${edgeMode}) * ${gf(w)};`
      );
    }
  }
  lines.push('  return vec4(acc.rgb, texture(tex, clamp(uv, 0.0, 1.0)).a);');
  lines.push('}');
  return lines.join('\n');
}

function isVisualPostStage(item: FbmslPostStage, mode: FbmslProgram['render']['mode']): boolean {
  if (item.kind === 'mask' || item.kind === 'kernel') return false;
  if (mode === 'audio') return false;
  const ops = item.kind === 'stage' ? item.operations ?? [] : item.op ? [item.op] : [];
  const checkExpr = (e: FbmslExpr): boolean => {
    if (e.type === 'ident') return e.name === 'sig' || e.name === 'audio_in';
    if (e.type === 'call') {
      if (['convolve_audio', 'lowpass', 'highpass', 'bandpass', 'delay_echo'].includes(e.name)) return true;
      return e.args.some(checkExpr);
    }
    if (e.type === 'unary') return checkExpr(e.operand);
    if (e.type === 'binary') return checkExpr(e.left) || checkExpr(e.right);
    if (e.type === 'ternary') return checkExpr(e.condition) || checkExpr(e.consequent) || checkExpr(e.alternate);
    if (e.type === 'array') return e.elements.some(checkExpr);
    if (e.type === 'index') return checkExpr(e.target) || checkExpr(e.index);
    if (e.type === 'member') return checkExpr(e.object);
    if (e.type === 'compose') return e.steps.some((s) => checkExpr(s.expr));
    return false;
  };
  const usesAudioOnly = ops.some((op) => op.kind !== 'break' && op.kind !== 'continue' && checkExpr(op.expr));
  return !usesAudioOnly;
}

function exprIsVecLike(expr: FbmslExpr, vecVars: Set<string>): boolean {
  if (expr.type === 'ident') {
    return expr.name === 'in' || expr.name === 'prev' || expr.name === 'orig' || expr.name === 'src' || expr.name === 'out' || vecVars.has(expr.name);
  }
  if (expr.type === 'call') {
    return [
      'rgb', 'rgba', 'gray', 'hsl', 'hsv', 'yuv', 'cmyk', 'hex',
      'convolve', 'convolve_x', 'convolve_y', 'blur', 'motion_blur',
      'dilate', 'erode', 'dilate_x', 'dilate_y', 'erode_x', 'erode_y',
      'median', 'bilateral', 'chroma_ab', 'dispersion', 'refract_post', 'bokeh', 'halftone_cmyk',
      'spectrum', 'thin_film', 'dither', 'blue_dither', 'grad_map', 'lut',
      'vec3', 'vec4',
    ].includes(expr.name) ||
      ((expr.name === 'mix' || expr.name === 'lerp' || expr.name === 'clamp' || expr.name === 'max' || expr.name === 'min' || expr.name === 'pow' || expr.name === 'abs') &&
        expr.args.length > 0 && exprIsVecLike(expr.args[0], vecVars));
  }
  if (expr.type === 'member') return expr.property.length >= 2 && /^[xyzwrgba]{2,4}$/.test(expr.property);
  if (expr.type === 'binary') return exprIsVecLike(expr.left, vecVars) || exprIsVecLike(expr.right, vecVars);
  if (expr.type === 'ternary') return exprIsVecLike(expr.consequent, vecVars) || exprIsVecLike(expr.alternate, vecVars);
  if (expr.type === 'unary') return exprIsVecLike(expr.operand, vecVars);
  return false;
}

const SPATIAL_POST_FNS = new Set([
  'blur', 'motion_blur', 'convolve', 'convolve_x', 'convolve_y', 'convolve_luma',
  'dilate', 'erode', 'dilate_x', 'dilate_y', 'erode_x', 'erode_y',
  'median', 'bilateral', 'edge_mag', 'chroma_ab', 'dispersion',
  'refract_post', 'bokeh', 'halftone_cmyk', 'ascii_mask', 'ascii_mask_at',
]);

function exprUsesSpatialPostOp(expr: FbmslExpr | undefined): boolean {
  if (!expr) return false;
  switch (expr.type) {
    case 'call':
      if (SPATIAL_POST_FNS.has(expr.name)) return true;
      return expr.args.some(exprUsesSpatialPostOp);
    case 'unary':
      return exprUsesSpatialPostOp(expr.operand);
    case 'binary':
      return exprUsesSpatialPostOp(expr.left) || exprUsesSpatialPostOp(expr.right);
    case 'ternary':
      return exprUsesSpatialPostOp(expr.condition) || exprUsesSpatialPostOp(expr.consequent) || exprUsesSpatialPostOp(expr.alternate);
    case 'array':
      return expr.elements.some(exprUsesSpatialPostOp);
    case 'index':
      return exprUsesSpatialPostOp(expr.target) || exprUsesSpatialPostOp(expr.index);
    case 'member':
      return exprUsesSpatialPostOp(expr.object);
    case 'compose':
      return expr.steps.some((s) => exprUsesSpatialPostOp(s.expr));
    default:
      return false;
  }
}

function opsArePointwise(ops: FbmslOperation[]): boolean {
  for (const op of ops) {
    if (op.kind === 'kernel') return false;
    if (op.kind === 'if') {
      if (op.branches?.some((br) => exprUsesSpatialPostOp(br.condition) || !opsArePointwise(br.body))) return false;
      if (op.elseBody && !opsArePointwise(op.elseBody)) return false;
      continue;
    }
    if (op.kind === 'for') {
      if (op.body && !opsArePointwise(op.body)) return false;
      continue;
    }
    if (op.kind !== 'break' && op.kind !== 'continue') {
      if (exprUsesSpatialPostOp(op.expr)) return false;
    }
  }
  return true;
}

interface PostStageBundle {
  name: string;
  ops: FbmslOperation[];
  maskExpr?: FbmslExpr;
  maskMode: 'blend' | 'isolate';
  channels?: string[];
}

export function compilePostGlslPasses(
  program: FbmslProgram,
  paramNames: string[]
): PostGlslResult {
  const info = classifyPostBlock(program);
  if (!info.hasVisualPost) {
    return { hasVisualPost: false, passes: [], asciiAtlases: [], kernelTextures: [] };
  }

  const fastMath = Boolean(program.render.fastMath);
  const cs = program.init.identity.colorSpace.toUpperCase();
  const paramUniformMap = new Map<string, string>();
  paramNames.forEach((n, idx) => paramUniformMap.set(n, `u_p${idx}`));

  const constEnv = new Map<string, number | FbmslArrayValue>();
  for (const p of program.init.params) constEnv.set(p.name, p.defaultValue);
  for (const v of program.init.variables) {
    const ev = evalConstArrayOrScalar(v.expr, constEnv);
    if (ev !== null) constEnv.set(v.name, ev);
  }

  const kernels = new Map<string, FbmslArrayValue>();
  const atlasByRamp = new Map<string, GlslAsciiAtlasSpec>();
  const asciiAtlases: GlslAsciiAtlasSpec[] = [];
  const getOrAddAtlas = (rampRaw: string): GlslAsciiAtlasSpec => {
    const built: AsciiAtlas = buildAsciiAtlas(rampRaw);
    const existing = atlasByRamp.get(built.rampKey);
    if (existing) return existing;
    const spec: GlslAsciiAtlasSpec = {
      id: asciiAtlases.length,
      rampKey: built.rampKey,
      glyphCount: built.glyphCount,
      width: built.width,
      height: built.height,
      data: built.data,
    };
    atlasByRamp.set(built.rampKey, spec);
    asciiAtlases.push(spec);
    return spec;
  };

  const kernelTextures: GlslKernelTextureSpec[] = [];
  const kernelTexByKey = new Map<string, number>();
  const getOrAddKernelTexture = (w: number, h: number, data: Float32Array): number => {
    let key = `${w}x${h}:`;
    for (let i = 0; i < w * h; i++) key += `${Math.round(data[i * 4] * 1e6)},`;
    const existing = kernelTexByKey.get(key);
    if (existing !== undefined) return existing;
    const id = kernelTextures.length;
    kernelTextures.push({ id, width: w, height: h, data });
    kernelTexByKey.set(key, id);
    return id;
  };

  const definedMasks: string[] = [];
  const passes: GlslPostPassSpec[] = [];
  const items = program.post?.present ? program.post.items : [];

  const compileStageExprPass = (
    passName: string,
    passKind: 'color' | 'mask',
    maskName: string | undefined,
    ops: FbmslOperation[],
    maskExpr: FbmslExpr | undefined,
    maskMode: 'blend' | 'isolate',
    channels: string[] | undefined,
    isFinalPass: boolean,
    fusedStages?: PostStageBundle[]
  ): GlslPostPassSpec => {
    const convFns: string[] = [];
    let convIdx = 0;
    const usedMasks = new Set<string>();
    const usedAtlases = new Set<number>();
    const usedKernelTextures = new Set<number>();
    let readsOrig = false;
    let usesAudioReactive = false;

    let declaredScalars = new Set<string>();
    let declaredVecs = new Set<string>();
    let declaredSet = new Set<string>();
    const bodyLines: string[] = [];

    const maskUniformIndex = (name: string): number => {
      const idx = definedMasks.indexOf(name);
      if (idx >= 0) usedMasks.add(name);
      return idx;
    };

    const emitVec4 = (expr: FbmslExpr, depth = 0): string => {
      if (exprIsVecLike(expr, declaredVecs)) return emitExprRaw(expr, true, depth);
      const s = emitExprRaw(expr, false, depth);
      return `vec4(vec3(${s}), 1.0)`;
    };

    const emitFloat = (expr: FbmslExpr, depth = 0): string => {
      if (!exprIsVecLike(expr, declaredVecs)) return emitExprRaw(expr, false, depth);
      const v = emitExprRaw(expr, true, depth);
      return `fb_luma((${v}).rgb)`;
    };

    const emitExprRaw = (expr: FbmslExpr, wantVec: boolean, depth = 0): string => {
      if (depth > 40) return wantVec ? 'vec4(0.0)' : '0.0';
      switch (expr.type) {
        case 'number':
          return wantVec ? `vec4(vec3(${gf(expr.value)}), 1.0)` : gf(expr.value);
        case 'string':
          return '0.0';
        case 'ident': {
          const nm = expr.name;
          if (nm in MATH_CONSTANTS) return gf(MATH_CONSTANTS[nm]);
          if (nm === 'in' || nm === 'prev') return wantVec ? 'fb_prev' : 'fb_luma(fb_prev.rgb)';
          if (nm === 'orig' || nm === 'src') {
            readsOrig = true;
            return wantVec ? 'fb_orig' : 'fb_luma(fb_orig.rgb)';
          }
          if (nm === 'out') return wantVec ? 'fb_out' : 'fb_luma(fb_out.rgb)';
          if (definedMasks.includes(nm)) {
            maskUniformIndex(nm);
            const mExpr = `texture(u_mask_${definedMasks.indexOf(nm)}, fb_uv).r`;
            return wantVec ? `vec4(vec3(${mExpr}), 1.0)` : mExpr;
          }
          if (nm === 'R') return 'fb_prev.r';
          if (nm === 'G') return 'fb_prev.g';
          if (nm === 'B') return 'fb_prev.b';
          if (nm === 'A') return 'fb_prev.a';
          if (nm === 'H' || nm === 'S' || nm === 'L' || nm === 'V' || nm === 'Y' || nm === 'U' || nm === 'C' || nm === 'M' || nm === 'K') {
            if (cs === 'HSL') return nm === 'H' ? 'fb_cs.x' : nm === 'S' ? 'fb_cs.y' : 'fb_cs.z';
            if (cs === 'HSV') return nm === 'H' ? 'fb_cs.x' : nm === 'S' ? 'fb_cs.y' : 'fb_cs.z';
            if (cs === 'YUV') return nm === 'Y' ? 'fb_cs.x' : nm === 'U' ? 'fb_cs.y' : 'fb_cs.z';
            if (cs === 'CMYK') return nm === 'C' ? 'fb_cs.x' : nm === 'M' ? 'fb_cs.y' : nm === 'Y' ? 'fb_cs.z' : 'fb_cs.w';
          }
          const pUni = paramUniformMap.get(nm);
          if (pUni) return wantVec ? `vec4(vec3(${pUni}), 1.0)` : pUni;
          if (nm === 'rms' || nm === 'bass' || nm === 'mid' || nm === 'high') {
            usesAudioReactive = true;
            return `u_${nm}`;
          }
          if (['x', 'y', 'u', 'v', 'r', 'theta', 't', 'time', 'frame'].includes(nm)) {
            const id = safeId(nm);
            return wantVec ? `vec4(vec3(${id}), 1.0)` : id;
          }
          if (declaredVecs.has(nm)) return wantVec ? safeId(nm) : `fb_luma(${safeId(nm)}.rgb)`;
          if (declaredScalars.has(nm) || declaredSet.has(nm)) {
            return wantVec ? `vec4(vec3(${safeId(nm)}), 1.0)` : safeId(nm);
          }
          const cv = constEnv.get(nm);
          if (typeof cv === 'number') return wantVec ? `vec4(vec3(${gf(cv)}), 1.0)` : gf(cv);
          return wantVec ? 'vec4(0.0)' : '0.0';
        }
        case 'unary': {
          if (wantVec && exprIsVecLike(expr.operand, declaredVecs)) {
            const v = emitVec4(expr.operand, depth + 1);
            return expr.op === '-' ? `vec4(-(${v}).rgb, (${v}).a)` : `vec4(vec3(equal((${v}).rgb, vec3(0.0))), (${v}).a)`;
          }
          const s = emitFloat(expr.operand, depth + 1);
          return expr.op === '-' ? `(-(${s}))` : `((${s}) == 0.0 ? 1.0 : 0.0)`;
        }
        case 'binary': {
          const isVecOp = exprIsVecLike(expr.left, declaredVecs) || exprIsVecLike(expr.right, declaredVecs);
          if (isVecOp && ['+', '-', '*', '/', '%', '^'].includes(expr.op)) {
            const lv = emitVec4(expr.left, depth + 1);
            const rv = emitVec4(expr.right, depth + 1);
            const lRgb = `(${lv}).rgb`;
            const rRgb = `(${rv}).rgb`;
            const aSrc = exprIsVecLike(expr.left, declaredVecs) ? `(${lv}).a` : `(${rv}).a`;
            if (expr.op === '+') return `vec4(${lRgb} + ${rRgb}, ${aSrc})`;
            if (expr.op === '-') return `vec4(${lRgb} - ${rRgb}, ${aSrc})`;
            if (expr.op === '*') return `vec4(${lRgb} * ${rRgb}, ${aSrc})`;
            if (expr.op === '/') {
              return fastMath
                ? `vec4(${lRgb} / ${rRgb}, ${aSrc})`
                : `vec4(vec3(fb_div(${lRgb}.r, ${rRgb}.r), fb_div(${lRgb}.g, ${rRgb}.g), fb_div(${lRgb}.b, ${rRgb}.b)), ${aSrc})`;
            }
            if (expr.op === '^') {
              return fastMath
                ? `vec4(pow(${lRgb}, ${rRgb}), ${aSrc})`
                : `vec4(vec3(fb_pow(${lRgb}.r, ${rRgb}.r), fb_pow(${lRgb}.g, ${rRgb}.g), fb_pow(${lRgb}.b, ${rRgb}.b)), ${aSrc})`;
            }
            return fastMath
              ? `vec4(mod(${lRgb}, ${rRgb}), ${aSrc})`
              : `vec4(vec3(fb_mod(${lRgb}.r, ${rRgb}.r), fb_mod(${lRgb}.g, ${rRgb}.g), fb_mod(${lRgb}.b, ${rRgb}.b)), ${aSrc})`;
          }
          const l = emitFloat(expr.left, depth + 1);
          const r = emitFloat(expr.right, depth + 1);
          switch (expr.op) {
            case '+': return `((${l}) + (${r}))`;
            case '-': return `((${l}) - (${r}))`;
            case '*': return `((${l}) * (${r}))`;
            case '/':
              if (expr.right.type === 'number' && expr.right.value !== 0 && Number.isFinite(expr.right.value)) {
                return `((${l}) * ${gf(1 / expr.right.value)})`;
              }
              return fastMath ? `((${l}) / (${r}))` : `fb_div(${l}, ${r})`;
            case '%':
              if (expr.right.type === 'number' && expr.right.value === 1) return `fract(${l})`;
              return fastMath ? `mod(${l}, ${r})` : `fb_mod(${l}, ${r})`;
            case '^':
              if (expr.right.type === 'number' && expr.right.value === 2 && (expr.left.type === 'ident' || expr.left.type === 'number')) {
                return `((${l}) * (${l}))`;
              }
              return fastMath ? `pow(${l}, ${r})` : `fb_pow(${l}, ${r})`;
            case '<': return `((${l}) < (${r}) ? 1.0 : 0.0)`;
            case '<=': return `((${l}) <= (${r}) ? 1.0 : 0.0)`;
            case '>': return `((${l}) > (${r}) ? 1.0 : 0.0)`;
            case '>=': return `((${l}) >= (${r}) ? 1.0 : 0.0)`;
            case '==': return `((${l}) == (${r}) ? 1.0 : 0.0)`;
            case '!=': return `((${l}) != (${r}) ? 1.0 : 0.0)`;
            case '&&': return `(((${l}) != 0.0 && (${r}) != 0.0) ? 1.0 : 0.0)`;
            case '||': return `(((${l}) != 0.0 || (${r}) != 0.0) ? 1.0 : 0.0)`;
            default: return '0.0';
          }
        }
        case 'ternary': {
          const c = emitFloat(expr.condition, depth + 1);
          if (wantVec || exprIsVecLike(expr.consequent, declaredVecs) || exprIsVecLike(expr.alternate, declaredVecs)) {
            return `((${c}) != 0.0 ? ${emitVec4(expr.consequent, depth + 1)} : ${emitVec4(expr.alternate, depth + 1)})`;
          }
          return `((${c}) != 0.0 ? ${emitFloat(expr.consequent, depth + 1)} : ${emitFloat(expr.alternate, depth + 1)})`;
        }
        case 'member': {
          const v = emitVec4(expr.object, depth + 1);
          const prop = expr.property;
          if (/^[xyzwrgba]{1,4}$/.test(prop)) {
            const sw = prop.replace(/r/g, 'x').replace(/g/g, 'y').replace(/b/g, 'z').replace(/a/g, 'w');
            if (sw.length === 1) return `(${v}).${sw}`;
            if (sw.length === 2) return `vec4((${v}).${sw}, 0.0, 1.0)`;
            if (sw.length === 3) return `vec4((${v}).${sw}, 1.0)`;
            return `(${v}).${sw}`;
          }
          return `(${v}).r`;
        }
        case 'call': {
          const cn = expr.name;
          if (cn === 'rgb' && expr.args.length >= 3) {
            return `vec4(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)}, ${emitFloat(expr.args[2], depth + 1)}, 1.0)`;
          }
          if ((cn === 'rgba' || cn === 'vec4') && expr.args.length >= 4) {
            return `vec4(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)}, ${emitFloat(expr.args[2], depth + 1)}, ${emitFloat(expr.args[3], depth + 1)})`;
          }
          if (cn === 'spectrum') {
            return `vec4(fb_spectrum(${expr.args[0] ? emitFloat(expr.args[0], depth + 1) : '550.0'}), 1.0)`;
          }
          if (cn === 'thin_film') {
            return `vec4(fb_thin_film(${expr.args[0] ? emitFloat(expr.args[0], depth + 1) : '300.0'}, ${expr.args[1] ? emitFloat(expr.args[1], depth + 1) : '1.0'}, ${expr.args[2] ? emitFloat(expr.args[2], depth + 1) : '1.38'}), 1.0)`;
          }
          if (cn === 'fresnel') {
            return `fb_fresnel(${expr.args[0] ? emitFloat(expr.args[0], depth + 1) : '0.5'}, ${expr.args[1] ? emitFloat(expr.args[1], depth + 1) : '0.04'})`;
          }
          if (cn === 'caustics') {
            return `fb_caustics(${expr.args[0] ? emitFloat(expr.args[0], depth + 1) : 'v_x'}, ${expr.args[1] ? emitFloat(expr.args[1], depth + 1) : 'v_y'}, ${expr.args[2] ? emitFloat(expr.args[2], depth + 1) : 'v_t'}, ${expr.args[3] ? emitFloat(expr.args[3], depth + 1) : '2.0'})`;
          }
          if (cn === 'gray' && expr.args.length >= 1) {
            const g = emitFloat(expr.args[0], depth + 1);
            return `vec4(${g}, ${g}, ${g}, 1.0)`;
          }
          if (cn === 'hsv' && expr.args.length >= 3) {
            return `vec4(fb_hsv_to_rgb(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)}, ${emitFloat(expr.args[2], depth + 1)}), 1.0)`;
          }
          if (cn === 'hsl' && expr.args.length >= 3) {
            return `vec4(fb_hsl_to_rgb(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)}, ${emitFloat(expr.args[2], depth + 1)}), 1.0)`;
          }
          if (cn === 'yuv' && expr.args.length >= 3) {
            return `vec4(fb_yuv_to_rgb(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)}, ${emitFloat(expr.args[2], depth + 1)}), 1.0)`;
          }
          if (cn === 'cmyk' && expr.args.length >= 4) {
            return `vec4(fb_cmyk_to_rgb(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)}, ${emitFloat(expr.args[2], depth + 1)}, ${emitFloat(expr.args[3], depth + 1)}), 1.0)`;
          }
          if (cn === 'luma') {
            if (expr.args.length >= 3) {
              return `fb_luma(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)}, ${emitFloat(expr.args[2], depth + 1)})`;
            }
            const srcV = expr.args[0] ? emitVec4(expr.args[0], depth + 1) : 'fb_prev';
            return `fb_luma((${srcV}).rgb)`;
          }
          if (cn === 'edge_mag') {
            const isOrig = expr.args[0]?.type === 'ident' && (expr.args[0].name === 'orig' || expr.args[0].name === 'src');
            if (isOrig) readsOrig = true;
            const tex = isOrig ? 'u_post_orig' : 'u_post_prev';
            return `fb_edge_mag(${tex}, fb_uv, 1.0 / max(u_res, 1.0))`;
          }
          if (cn === 'blur' || cn === 'motion_blur' || cn === 'convolve' || cn === 'convolve_x' || cn === 'convolve_y' || cn === 'convolve_luma') {
            const isOrig = expr.args[0]?.type === 'ident' && (expr.args[0].name === 'orig' || expr.args[0].name === 'src');
            if (isOrig) readsOrig = true;
            const tex = isOrig ? 'u_post_orig' : 'u_post_prev';
            let kVal: FbmslArrayValue | null = null;
            let eMode = 0;
            let axis: 'both' | 'x' | 'y' = 'both';
            if (cn === 'blur') {
              const rArg = expr.args[1] ? evalConstArrayOrScalar(expr.args[1], constEnv) : 2;
              const sArg = expr.args[2] ? evalConstArrayOrScalar(expr.args[2], constEnv) : undefined;
              const r = typeof rArg === 'number' ? Math.max(1, Math.min(12, Math.round(rArg))) : 2;
              kVal = kGauss(r, typeof sArg === 'number' ? sArg : undefined);
            } else if (cn === 'motion_blur') {
              const lArg = expr.args[1] ? evalConstArrayOrScalar(expr.args[1], constEnv) : 5;
              const aArg = expr.args[2] ? evalConstArrayOrScalar(expr.args[2], constEnv) : 0;
              kVal = kMotion(typeof lArg === 'number' ? lArg : 5, typeof aArg === 'number' ? aArg : 0);
            } else {
              const kv = expr.args[1] ? evalConstArrayOrScalar(expr.args[1], constEnv) : null;
              kVal = isArrayValue(kv) ? kv : (expr.args[1]?.type === 'ident' ? kernels.get(expr.args[1].name) ?? null : null);
              eMode = edgeModeCode(expr.args[2]);
              axis = cn === 'convolve_x' ? 'x' : cn === 'convolve_y' ? 'y' : 'both';
            }
            if (!kVal) kVal = kGauss(1);
            const fnName = `fb_conv_${convIdx++}`;
            convFns.push(
              buildConvolveFunction(fnName, kVal, eMode, axis, (w, h, data) => {
                const id = getOrAddKernelTexture(w, h, data);
                usedKernelTextures.add(id);
                return id;
              })
            );
            const res = `${fnName}(${tex}, fb_uv)`;
            return cn === 'convolve_luma' ? `fb_luma((${res}).rgb)` : res;
          }
          if (cn === 'dilate' || cn === 'erode' || cn === 'dilate_x' || cn === 'dilate_y' || cn === 'erode_x' || cn === 'erode_y') {
            const isOrig = expr.args[0]?.type === 'ident' && (expr.args[0].name === 'orig' || expr.args[0].name === 'src');
            if (isOrig) readsOrig = true;
            const tex = isOrig ? 'u_post_orig' : 'u_post_prev';
            const rExpr = expr.args[1] ? `int(clamp(floor(${emitFloat(expr.args[1], depth + 1)} + 0.5), 1.0, 8.0))` : '1';
            const isMax = cn.startsWith('dilate');
            if (cn.endsWith('_x')) return `fb_morph_1d(${tex}, fb_uv, 1.0 / max(u_res, 1.0), ${rExpr}, ${isMax}, true)`;
            if (cn.endsWith('_y')) return `fb_morph_1d(${tex}, fb_uv, 1.0 / max(u_res, 1.0), ${rExpr}, ${isMax}, false)`;
            return `fb_morph_2d(${tex}, fb_uv, 1.0 / max(u_res, 1.0), ${rExpr}, ${isMax})`;
          }
          if (cn === 'median') {
            const isOrig = expr.args[0]?.type === 'ident' && (expr.args[0].name === 'orig' || expr.args[0].name === 'src');
            if (isOrig) readsOrig = true;
            const tex = isOrig ? 'u_post_orig' : 'u_post_prev';
            const rArg = expr.args[1] ? evalConstArrayOrScalar(expr.args[1], constEnv) : 1;
            const r = typeof rArg === 'number' ? Math.round(rArg) : 1;
            return r >= 2
              ? `fb_median5(${tex}, fb_uv, 1.0 / max(u_res, 1.0))`
              : `fb_median3(${tex}, fb_uv, 1.0 / max(u_res, 1.0))`;
          }
          if (cn === 'bilateral') {
            const isOrig = expr.args[0]?.type === 'ident' && (expr.args[0].name === 'orig' || expr.args[0].name === 'src');
            if (isOrig) readsOrig = true;
            const tex = isOrig ? 'u_post_orig' : 'u_post_prev';
            const rExpr = expr.args[1] ? `int(clamp(floor(${emitFloat(expr.args[1], depth + 1)} + 0.5), 1.0, 4.0))` : '2';
            const ss = expr.args[2] ? emitFloat(expr.args[2], depth + 1) : '2.0';
            const sc = expr.args[3] ? emitFloat(expr.args[3], depth + 1) : '0.18';
            return `fb_bilateral(${tex}, fb_uv, 1.0 / max(u_res, 1.0), ${rExpr}, ${ss}, ${sc})`;
          }
          if (cn === 'chroma_ab') {
            const isOrig = expr.args[0]?.type === 'ident' && (expr.args[0].name === 'orig' || expr.args[0].name === 'src');
            if (isOrig) readsOrig = true;
            const tex = isOrig ? 'u_post_orig' : 'u_post_prev';
            const amt = expr.args[1] ? emitFloat(expr.args[1], depth + 1) : '0.004';
            const ang = expr.args[2] ? emitFloat(expr.args[2], depth + 1) : '0.0';
            return `fb_chroma_ab(${tex}, fb_uv, u_res, ${amt}, ${ang})`;
          }
          if (cn === 'dispersion') {
            const isOrig = expr.args[0]?.type === 'ident' && (expr.args[0].name === 'orig' || expr.args[0].name === 'src');
            if (isOrig) readsOrig = true;
            const tex = isOrig ? 'u_post_orig' : 'u_post_prev';
            const amt = expr.args[1] ? emitFloat(expr.args[1], depth + 1) : '0.008';
            const ang = expr.args[2] ? emitFloat(expr.args[2], depth + 1) : '0.0';
            return `fb_dispersion(${tex}, fb_uv, u_res, ${amt}, ${ang})`;
          }
          if (cn === 'refract_post') {
            const isOrig = expr.args[0]?.type === 'ident' && (expr.args[0].name === 'orig' || expr.args[0].name === 'src');
            const hOrig = expr.args[1]?.type === 'ident' && (expr.args[1].name === 'orig' || expr.args[1].name === 'src');
            if (isOrig || hOrig) readsOrig = true;
            const tex = isOrig ? 'u_post_orig' : 'u_post_prev';
            const htex = hOrig ? 'u_post_orig' : 'u_post_prev';
            const str = expr.args[2] ? emitFloat(expr.args[2], depth + 1) : '0.03';
            return `fb_refract_post(${tex}, ${htex}, fb_uv, u_res, ${str})`;
          }
          if (cn === 'bokeh') {
            const isOrig = expr.args[0]?.type === 'ident' && (expr.args[0].name === 'orig' || expr.args[0].name === 'src');
            if (isOrig) readsOrig = true;
            const tex = isOrig ? 'u_post_orig' : 'u_post_prev';
            const rad = expr.args[1] ? emitFloat(expr.args[1], depth + 1) : '4.0';
            const blades = expr.args[2] ? emitFloat(expr.args[2], depth + 1) : '6.0';
            return `fb_bokeh(${tex}, fb_uv, u_res, ${rad}, ${blades})`;
          }
          if (cn === 'halftone_cmyk') {
            const isOrig = expr.args[0]?.type === 'ident' && (expr.args[0].name === 'orig' || expr.args[0].name === 'src');
            if (isOrig) readsOrig = true;
            const tex = isOrig ? 'u_post_orig' : 'u_post_prev';
            const cell = expr.args[1] ? emitFloat(expr.args[1], depth + 1) : '8.0';
            const ang = expr.args[2] ? emitFloat(expr.args[2], depth + 1) : '0.0';
            return `fb_halftone_cmyk(${tex}, fb_uv, gl_FragCoord.xy, ${cell}, ${ang})`;
          }
          if (cn === 'dither' || cn === 'blue_dither') {
            const srcV = expr.args[0] ? emitVec4(expr.args[0], depth + 1) : 'fb_prev';
            const lv = expr.args[1] ? emitFloat(expr.args[1], depth + 1) : '4.0';
            const st = expr.args[2] ? emitFloat(expr.args[2], depth + 1) : '1.0';
            const thr = cn === 'blue_dither' ? 'fb_blue_noise(gl_FragCoord.xy)' : 'fb_bayer4(ivec2(gl_FragCoord.xy))';
            return `fb_dither_apply(${srcV}, ${lv}, ${st}, ${thr})`;
          }
          if (cn === 'grad_map' || cn === 'lut') {
            const srcV = expr.args[0] ? emitVec4(expr.args[0], depth + 1) : 'fb_prev';
            const c0 = expr.args[1] ? `(${emitVec4(expr.args[1], depth + 1)}).rgb` : 'vec3(0.0)';
            const c1 = expr.args[2] ? `(${emitVec4(expr.args[2], depth + 1)}).rgb` : 'vec3(1.0)';
            if (expr.args.length >= 5) {
              const c2 = `(${emitVec4(expr.args[3], depth + 1)}).rgb`;
              const c3 = `(${emitVec4(expr.args[4], depth + 1)}).rgb`;
              return `fb_grad_map4(${srcV}, ${c0}, ${c1}, ${c2}, ${c3})`;
            }
            if (expr.args.length >= 4) {
              const c2 = `(${emitVec4(expr.args[3], depth + 1)}).rgb`;
              return `fb_grad_map3(${srcV}, ${c0}, ${c1}, ${c2})`;
            }
            return `fb_grad_map2(${srcV}, ${c0}, ${c1})`;
          }
          if (cn === 'ascii_mask') {
            const ramp = expr.args[0]?.type === 'string' ? expr.args[0].value : 'minimal';
            const atlas = getOrAddAtlas(ramp);
            usedAtlases.add(atlas.id);
            const val = expr.args[1] ? emitFloat(expr.args[1], depth + 1) : 'fb_luma(fb_prev.rgb)';
            const cell = expr.args[2] ? emitFloat(expr.args[2], depth + 1) : '8.0';
            const inv = expr.args[3] ? emitFloat(expr.args[3], depth + 1) : '0.0';
            return `fb_ascii_sample(u_ascii_${atlas.id}, ${gf(atlas.glyphCount)}, ${val}, ${cell}, gl_FragCoord.xy, u_res, ${inv})`;
          }
          if (cn === 'ascii_mask_at') {
            const ramp = expr.args[0]?.type === 'string' ? expr.args[0].value : 'minimal';
            const atlas = getOrAddAtlas(ramp);
            usedAtlases.add(atlas.id);
            const val = expr.args[1] ? emitFloat(expr.args[1], depth + 1) : 'fb_luma(fb_prev.rgb)';
            const cell = expr.args[2] ? emitFloat(expr.args[2], depth + 1) : '8.0';
            const au = expr.args[3] ? emitFloat(expr.args[3], depth + 1) : 'v_u';
            const av = expr.args[4] ? emitFloat(expr.args[4], depth + 1) : 'v_v';
            const inv = expr.args[5] ? emitFloat(expr.args[5], depth + 1) : '0.0';
            return `fb_ascii_sample_at(u_ascii_${atlas.id}, ${gf(atlas.glyphCount)}, ${val}, ${cell}, ${au}, ${av}, u_res, ${inv})`;
          }
          if (cn === 'mix' || cn === 'lerp') {
            if (expr.args.length >= 3 && (exprIsVecLike(expr.args[0], declaredVecs) || exprIsVecLike(expr.args[1], declaredVecs))) {
              return `mix(${emitVec4(expr.args[0], depth + 1)}, ${emitVec4(expr.args[1], depth + 1)}, ${emitFloat(expr.args[2], depth + 1)})`;
            }
            return `mix(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)}, ${emitFloat(expr.args[2], depth + 1)})`;
          }
          if (cn === 'clamp' && expr.args.length >= 3) {
            if (exprIsVecLike(expr.args[0], declaredVecs)) {
              const v = emitVec4(expr.args[0], depth + 1);
              return `vec4(clamp((${v}).rgb, ${emitFloat(expr.args[1], depth + 1)}, ${emitFloat(expr.args[2], depth + 1)}), (${v}).a)`;
            }
            return `clamp(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)}, ${emitFloat(expr.args[2], depth + 1)})`;
          }
          if (cn === 'min' && expr.args.length >= 2) {
            if (exprIsVecLike(expr.args[0], declaredVecs) || exprIsVecLike(expr.args[1], declaredVecs)) {
              return `min(${emitVec4(expr.args[0], depth + 1)}, ${emitVec4(expr.args[1], depth + 1)})`;
            }
            return `min(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)})`;
          }
          if (cn === 'max' && expr.args.length >= 2) {
            if (exprIsVecLike(expr.args[0], declaredVecs) || exprIsVecLike(expr.args[1], declaredVecs)) {
              return `max(${emitVec4(expr.args[0], depth + 1)}, ${emitVec4(expr.args[1], depth + 1)})`;
            }
            return `max(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)})`;
          }
          if (cn === 'pow' && expr.args.length >= 2) {
            if (exprIsVecLike(expr.args[0], declaredVecs)) {
              const v = emitVec4(expr.args[0], depth + 1);
              const e = emitFloat(expr.args[1], depth + 1);
              return fastMath
                ? `vec4(pow((${v}).rgb, vec3(${e})), (${v}).a)`
                : `vec4(fb_pow((${v}).r, ${e}), fb_pow((${v}).g, ${e}), fb_pow((${v}).b, ${e}), (${v}).a)`;
            }
            return fastMath
              ? `pow(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)})`
              : `fb_pow(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)})`;
          }
          if (cn === 'abs' && expr.args.length >= 1) {
            if (exprIsVecLike(expr.args[0], declaredVecs)) {
              const v = emitVec4(expr.args[0], depth + 1);
              return `vec4(abs((${v}).rgb), (${v}).a)`;
            }
            return `abs(${emitFloat(expr.args[0], depth + 1)})`;
          }
          if (cn === 'smoothstep' && expr.args.length >= 3) {
            return `fb_smoothstep(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)}, ${emitFloat(expr.args[2], depth + 1)})`;
          }
          if (cn === 'step' && expr.args.length >= 2) {
            return `step(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)})`;
          }
          if (cn === 'saturate') {
            return `fb_saturate(${emitFloat(expr.args[0], depth + 1)}, ${expr.args[1] ? emitFloat(expr.args[1], depth + 1) : '1.5'})`;
          }
          if (cn === 'limiter') {
            return `fb_limiter(${emitFloat(expr.args[0], depth + 1)}, ${expr.args[1] ? emitFloat(expr.args[1], depth + 1) : '0.92'})`;
          }
          if (cn === 'mod' && expr.args.length >= 2) {
            return fastMath
              ? `mod(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)})`
              : `fb_mod(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)})`;
          }
          if (cn === 'hypot' && expr.args.length >= 2) {
            return `length(vec2(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)}))`;
          }
          if (cn === 'atan2' && expr.args.length >= 2) {
            return `atan(${emitFloat(expr.args[0], depth + 1)}, ${emitFloat(expr.args[1], depth + 1)})`;
          }
          // Constant reductions/kernel helpers folded at compile time
          const folded = evalConstArrayOrScalar(expr, constEnv);
          if (typeof folded === 'number') return gf(folded);
          // Standard single-arg GLSL math
          if (['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sqrt', 'exp', 'log', 'floor', 'ceil', 'round', 'fract', 'sign', 'tanh'].includes(cn)) {
            const arg = expr.args[0] ? emitFloat(expr.args[0], depth + 1) : '0.0';
            if (cn === 'sqrt') return fastMath ? `sqrt(${arg})` : `sqrt(max(${arg}, 0.0))`;
            if (cn === 'log') return fastMath ? `log(${arg})` : `log(max(${arg}, 1e-9))`;
            if (cn === 'exp') return fastMath ? `exp(${arg})` : `exp(clamp(${arg}, -40.0, 40.0))`;
            return `${cn}(${arg})`;
          }
          return '0.0';
        }
        default:
          return '0.0';
      }
    };

    const emitOps = (list: FbmslOperation[], indent: string): void => {
      for (const op of list) {
        if (op.kind === 'kernel' && op.target) {
          const ev = evalConstArrayOrScalar(op.expr, constEnv);
          if (isArrayValue(ev)) {
            kernels.set(op.target, ev);
            constEnv.set(op.target, ev);
          }
          continue;
        }
        if (op.kind === 'if' && op.branches) {
          for (let bi = 0; bi < op.branches.length; bi++) {
            const br = op.branches[bi];
            const cond = emitFloat(br.condition);
            bodyLines.push(`${indent}${bi === 0 ? 'if' : '} else if'} ((${cond}) != 0.0) {`);
            emitOps(br.body, indent + '  ');
          }
          if (op.elseBody && op.elseBody.length > 0) {
            bodyLines.push(`${indent}} else {`);
            emitOps(op.elseBody, indent + '  ');
          }
          bodyLines.push(`${indent}}`);
          continue;
        }
        if (op.kind === 'output') {
          const val = emitVec4(op.expr);
          bodyLines.push(`${indent}fb_out = ${val};`);
          bodyLines.push(`${indent}fb_has_out = true;`);
          continue;
        }
        if (op.kind === 'mask' && op.target) {
          const val = `fb_clamp01(${emitFloat(op.expr)})`;
          const id = safeId(op.target);
          if (!declaredSet.has(op.target)) {
            declaredSet.add(op.target);
            declaredScalars.add(op.target);
            bodyLines.push(`${indent}float ${id} = ${val};`);
          } else {
            bodyLines.push(`${indent}${id} = ${val};`);
          }
          continue;
        }
        // Check direct RGB / CS channel mutations
        if (op.target === 'R' || op.target === 'G' || op.target === 'B' || op.target === 'A') {
          const comp = op.target.toLowerCase();
          bodyLines.push(`${indent}fb_out.${comp} = ${emitFloat(op.expr)};`);
          bodyLines.push(`${indent}fb_has_out = true;`);
          continue;
        }
        if (op.target === 'out') {
          bodyLines.push(`${indent}fb_out = ${emitVec4(op.expr)};`);
          bodyLines.push(`${indent}fb_has_out = true;`);
          continue;
        }
        const isVec = exprIsVecLike(op.expr, declaredVecs);
        const id = safeId(op.target);
        if (isVec) {
          const val = emitVec4(op.expr);
          if (!declaredVecs.has(op.target)) {
            declaredVecs.add(op.target);
            declaredSet.add(op.target);
            bodyLines.push(`${indent}vec4 ${id} = ${val};`);
          } else {
            bodyLines.push(`${indent}${id} = ${val};`);
          }
        } else {
          const val = emitFloat(op.expr);
          if (!declaredScalars.has(op.target)) {
            declaredScalars.add(op.target);
            declaredSet.add(op.target);
            bodyLines.push(`${indent}float ${id} = ${val};`);
          } else {
            bodyLines.push(`${indent}${id} = ${val};`);
          }
        }
      }
    };

    const emitStageSuffix = (
      stChannels: string[] | undefined,
      stMaskExpr: FbmslExpr | undefined,
      stMaskMode: 'blend' | 'isolate',
      indent: string
    ) => {
      // Channel targeting filter
      const targetChs = (stChannels ?? []).map((c) => c.toUpperCase()).filter((c) => c && c !== 'ALL');
      if (targetChs.length > 0) {
        const rgbOnly = targetChs.every((c) => ['R', 'G', 'B', 'A'].includes(c));
        if (rgbOnly) {
          bodyLines.push(`${indent}{`);
          bodyLines.push(`${indent}  vec4 fb_filt = fb_prev;`);
          if (targetChs.includes('R')) bodyLines.push(`${indent}  fb_filt.r = fb_out.r;`);
          if (targetChs.includes('G')) bodyLines.push(`${indent}  fb_filt.g = fb_out.g;`);
          if (targetChs.includes('B')) bodyLines.push(`${indent}  fb_filt.b = fb_out.b;`);
          if (targetChs.includes('A')) bodyLines.push(`${indent}  fb_filt.a = fb_out.a;`);
          bodyLines.push(`${indent}  fb_out = fb_filt;`);
          bodyLines.push(`${indent}}`);
        } else if (cs === 'HSL') {
          bodyLines.push(`${indent}{ vec3 p = fb_rgb_to_hsl(fb_prev.rgb); vec3 n = fb_rgb_to_hsl(fb_out.rgb);`);
          bodyLines.push(`${indent}  vec3 m = vec3(${targetChs.includes('H') ? 'n.x' : 'p.x'}, ${targetChs.includes('S') ? 'n.y' : 'p.y'}, ${targetChs.includes('L') ? 'n.z' : 'p.z'});`);
          bodyLines.push(`${indent}  fb_out = vec4(fb_hsl_to_rgb(m.x, m.y, m.z), fb_prev.a); }`);
        } else if (cs === 'HSV') {
          bodyLines.push(`${indent}{ vec3 p = fb_rgb_to_hsv(fb_prev.rgb); vec3 n = fb_rgb_to_hsv(fb_out.rgb);`);
          bodyLines.push(`${indent}  vec3 m = vec3(${targetChs.includes('H') ? 'n.x' : 'p.x'}, ${targetChs.includes('S') ? 'n.y' : 'p.y'}, ${targetChs.includes('V') ? 'n.z' : 'p.z'});`);
          bodyLines.push(`${indent}  fb_out = vec4(fb_hsv_to_rgb(m.x, m.y, m.z), fb_prev.a); }`);
        } else if (cs === 'YUV') {
          bodyLines.push(`${indent}{ vec3 p = fb_rgb_to_yuv(fb_prev.rgb); vec3 n = fb_rgb_to_yuv(fb_out.rgb);`);
          bodyLines.push(`${indent}  vec3 m = vec3(${targetChs.includes('Y') ? 'n.x' : 'p.x'}, ${targetChs.includes('U') ? 'n.y' : 'p.y'}, ${targetChs.includes('V') ? 'n.z' : 'p.z'});`);
          bodyLines.push(`${indent}  fb_out = vec4(fb_yuv_to_rgb(m.x, m.y, m.z), fb_prev.a); }`);
        }
      }
      if (stMaskExpr) {
        const mVal = `fb_clamp01(${emitFloat(stMaskExpr)})`;
        if (stMaskMode === 'isolate') {
          bodyLines.push(`${indent}float fb_mask_w = ${mVal};`);
          bodyLines.push(`${indent}fb_out = vec4(fb_out.rgb * fb_mask_w, fb_prev.a);`);
        } else {
          bodyLines.push(`${indent}float fb_mask_w = ${mVal};`);
          bodyLines.push(`${indent}fb_out = mix(fb_prev, fb_out, fb_mask_w);`);
        }
      }
    };

    const csDeclFor = (tag: string, indent: string): string =>
      cs === 'HSL' ? `${indent}${tag} = fb_rgb_to_hsl(fb_prev.rgb);`
      : cs === 'HSV' ? `${indent}${tag} = fb_rgb_to_hsv(fb_prev.rgb);`
      : cs === 'YUV' ? `${indent}${tag} = fb_rgb_to_yuv(fb_prev.rgb);`
      : cs === 'CMYK' ? `${indent}${tag} = fb_rgb_to_cmyk(fb_prev.rgb);`
      : `${indent}${tag} = fb_prev.rgb;`;

    if (passKind === 'mask' && ops.length === 1) {
      const mVal = emitFloat(ops[0].expr);
      bodyLines.push(`  float fb_m = fb_clamp01(${mVal});`);
      bodyLines.push('  fragColor = vec4(fb_m, fb_m, fb_m, 1.0);');
    } else if (fusedStages && fusedStages.length > 1) {
      for (let si = 0; si < fusedStages.length; si++) {
        const st = fusedStages[si];
        declaredScalars = new Set<string>();
        declaredVecs = new Set<string>();
        declaredSet = new Set<string>();
        const startLineIdx = bodyLines.length;
        bodyLines.push(`  { // fused stage: ${st.name}`);
        const csPlaceholderIdx = bodyLines.length;
        bodyLines.push('');
        emitOps(st.ops, '    ');
        emitStageSuffix(st.channels, st.maskExpr, st.maskMode, '    ');
        const stText = bodyLines.slice(startLineIdx).join('\n');
        if (/\bfb_cs\b/.test(stText)) {
          bodyLines[csPlaceholderIdx] = csDeclFor(cs === 'CMYK' ? 'vec4 fb_cs' : 'vec3 fb_cs', '    ');
        } else {
          bodyLines.splice(csPlaceholderIdx, 1);
        }
        if (si < fusedStages.length - 1) {
          bodyLines.push('    fb_prev = fb_out;');
        }
        bodyLines.push('  }');
      }
      if (isFinalPass) {
        bodyLines.push('  fragColor = vec4(clamp(fb_out.rgb, 0.0, 1.0), clamp(fb_out.a, 0.0, 1.0));');
      } else {
        bodyLines.push('  fragColor = vec4(fb_out.rgb, clamp(fb_out.a, 0.0, 1.0));');
      }
    } else {
      emitOps(ops, '  ');
      emitStageSuffix(channels, maskExpr, maskMode, '  ');
      if (isFinalPass) {
        bodyLines.push('  fragColor = vec4(clamp(fb_out.rgb, 0.0, 1.0), clamp(fb_out.a, 0.0, 1.0));');
      } else {
        bodyLines.push('  fragColor = vec4(fb_out.rgb, clamp(fb_out.a, 0.0, 1.0));');
      }
    }

    const maskUniformDecls = Array.from(usedMasks).map((mn) => `uniform sampler2D u_mask_${definedMasks.indexOf(mn)};`);
    const atlasUniformDecls = Array.from(usedAtlases).map((id) => `uniform sampler2D u_ascii_${id};`);
    const kernelUniformDecls = Array.from(usedKernelTextures).map((id) => `uniform sampler2D u_kernel_${id};`);
    const bodyText = bodyLines.join('\n');
    const usesCs = !(fusedStages && fusedStages.length > 1) && /\bfb_cs\b/.test(bodyText);
    const csInitLine = !usesCs
      ? ''
      : cs === 'HSL' ? '  vec3 fb_cs = fb_rgb_to_hsl(fb_prev.rgb);'
      : cs === 'HSV' ? '  vec3 fb_cs = fb_rgb_to_hsv(fb_prev.rgb);'
      : cs === 'YUV' ? '  vec3 fb_cs = fb_rgb_to_yuv(fb_prev.rgb);'
      : cs === 'CMYK' ? '  vec4 fb_cs = fb_rgb_to_cmyk(fb_prev.rgb);'
      : '  vec3 fb_cs = fb_prev.rgb;';

    const usesR = /\bv_r\b/.test(bodyText);
    const usesTheta = /\bv_theta\b/.test(bodyText);
    const usesX = usesR || usesTheta || /\bv_x\b/.test(bodyText);
    const usesY = usesR || usesTheta || /\bv_y\b/.test(bodyText);
    const usesTimeAlias = /\bv_time\b/.test(bodyText);
    const usesFrame = /\bv_frame\b/.test(bodyText);
    const usesT = usesTimeAlias || usesFrame || /\bv_t\b/.test(bodyText);
    const usesOrig = readsOrig && /\bfb_orig\b/.test(bodyText);
    const usesHasOut = /\bfb_has_out\b/.test(bodyText);
    const convBlock = convFns.join('\n');
    const prunedHelpers = emitUsedPostHelpers(`${csInitLine}\n${convBlock}\n${bodyText}`);

    const prelude: string[] = [
      '  vec2 fragPx = gl_FragCoord.xy - 0.5;',
      '  float v_u = u_res.x > 1.0 ? fragPx.x / (u_res.x - 1.0) : 0.0;',
      '  float v_v = u_res.y > 1.0 ? 1.0 - (fragPx.y / (u_res.y - 1.0)) : 0.0;',
      '  vec2 fb_uv = vec2(v_u, 1.0 - v_v);',
    ];
    if (usesX) prelude.push('  float fb_scaleX = u_res.x >= u_res.y ? u_res.x / max(u_res.y, 1.0) : 1.0;');
    if (usesY) prelude.push('  float fb_scaleY = u_res.y > u_res.x ? u_res.y / max(u_res.x, 1.0) : 1.0;');
    if (usesX || usesY) prelude.push('  float fb_zoom = max(u_viewZoom, 1e-4);');
    if (usesX) prelude.push('  float v_x = ((2.0 * v_u - 1.0) * fb_scaleX) / fb_zoom + u_viewCenter.x + u_offsets.x;');
    if (usesY) prelude.push('  float v_y = ((1.0 - 2.0 * v_v) * fb_scaleY) / fb_zoom + u_viewCenter.y + u_offsets.y;');
    if (usesT) prelude.push('  float v_t = u_time + u_offsets.z;');
    if (usesTimeAlias) prelude.push('  float v_time = v_t;');
    if (usesFrame) prelude.push('  float v_frame = floor(v_t * u_fps) + u_offsets.w;');
    if (usesR) prelude.push('  float v_r = length(vec2(v_x, v_y));');
    if (usesTheta) prelude.push('  float v_theta = atan(v_y, v_x);');
    prelude.push('  vec4 fb_prev = texture(u_post_prev, clamp(fb_uv, 0.0, 1.0));');
    if (usesOrig) prelude.push('  vec4 fb_orig = texture(u_post_orig, clamp(fb_uv, 0.0, 1.0));');
    if (passKind !== 'mask' || ops.length !== 1) prelude.push('  vec4 fb_out = fb_prev;');
    if (usesHasOut) prelude.push('  bool fb_has_out = false;');
    if (csInitLine) prelude.push(csInitLine);

    const allSrcForUniforms = `${prelude.join('\n')}\n${convBlock}\n${bodyText}`;
    const stdUniforms: string[] = ['uniform vec2 u_res;'];
    if (/\bu_time\b/.test(allSrcForUniforms)) stdUniforms.push('uniform float u_time;');
    if (/\bu_fps\b/.test(allSrcForUniforms)) stdUniforms.push('uniform float u_fps;');
    if (/\bu_offsets\b/.test(allSrcForUniforms)) stdUniforms.push('uniform vec4 u_offsets;');
    if (/\bu_viewZoom\b/.test(allSrcForUniforms)) stdUniforms.push('uniform float u_viewZoom;');
    if (/\bu_viewCenter\b/.test(allSrcForUniforms)) stdUniforms.push('uniform vec2 u_viewCenter;');
    stdUniforms.push('uniform sampler2D u_post_prev;');
    if (readsOrig) stdUniforms.push('uniform sampler2D u_post_orig;');

    const extraUniforms = [
      ...maskUniformDecls,
      ...atlasUniformDecls,
      ...kernelUniformDecls,
      ...(usesAudioReactive ? ['uniform float u_rms;', 'uniform float u_bass;', 'uniform float u_mid;', 'uniform float u_high;'] : []),
      ...paramNames.map((_, idx) => `uniform float u_p${idx};`),
    ].join('\n');

    const fragmentShader = `#version 300 es
precision highp float;

${stdUniforms.join('\n')}
${extraUniforms ? `${extraUniforms}\n` : ''}
out vec4 fragColor;
${prunedHelpers ? `${prunedHelpers}\n` : ''}${convBlock ? `${convBlock}\n` : ''}
void main() {
${prelude.join('\n')}

${bodyText}
}
`;

    return {
      name: passName,
      isMain: isFinalPass,
      fragmentShader,
      paramNames,
      inputBuffers: [],
      usesFeedback: false,
      usesAudioReactive,
      usesImageInput: false,
      postMeta: {
        isPost: true,
        passKind,
        maskName,
        readsPrev: true,
        readsOrig,
        inputMasks: Array.from(usedMasks),
        asciiAtlasIds: Array.from(usedAtlases),
        kernelTextureIds: Array.from(usedKernelTextures),
      },
    };
  };

  // Emit process-exported masks as lightweight mask passes reading from u_post_prev (dry render)
  for (const pm of program.process.masks ?? []) {
    const fakeOp: FbmslOperation = {
      kind: 'mask',
      target: pm.name,
      coords: [],
      expr: pm.expr,
      dependencies: [],
      references: [],
      orderIndex: 0,
      executionStrategy: 'pointwise-simd',
      span: pm.span,
    };
    const p = compileStageExprPass(`mask_${pm.name}`, 'mask', pm.name, [fakeOp], undefined, 'blend', undefined, false);
    definedMasks.push(pm.name);
    passes.push(p);
  }

  // Count visual color stages to mark the final pass
  const visualItems = items.filter((it) => {
    if (it.kind === 'kernel') return true;
    if (it.kind === 'mask') return true;
    return isVisualPostStage(it, program.render.mode);
  });
  let lastColorIdx = -1;
  visualItems.forEach((it, idx) => {
    if (it.kind === 'stage' || it.kind === 'op') lastColorIdx = idx;
  });

  let pendingPointwise: PostStageBundle[] = [];
  const flushPendingPointwise = (isFinalFlush: boolean) => {
    if (pendingPointwise.length === 0) return;
    if (pendingPointwise.length === 1) {
      const only = pendingPointwise[0];
      passes.push(
        compileStageExprPass(
          only.name,
          'color',
          undefined,
          only.ops,
          only.maskExpr,
          only.maskMode,
          only.channels,
          isFinalFlush
        )
      );
    } else {
      const fusedName = pendingPointwise.map((s) => s.name).join('_');
      passes.push(
        compileStageExprPass(
          `fused_${fusedName}`,
          'color',
          undefined,
          [],
          undefined,
          'blend',
          undefined,
          isFinalFlush,
          pendingPointwise
        )
      );
    }
    pendingPointwise = [];
  };

  visualItems.forEach((item, idx) => {
    if (item.kind === 'kernel' && item.kernel) {
      flushPendingPointwise(false);
      const ev = evalConstArrayOrScalar(item.kernel.expr, constEnv);
      if (isArrayValue(ev)) {
        kernels.set(item.kernel.name, ev);
        constEnv.set(item.kernel.name, ev);
      }
      return;
    }
    if (item.kind === 'mask' && item.mask) {
      flushPendingPointwise(false);
      const fakeOp: FbmslOperation = {
        kind: 'mask',
        target: item.mask.name,
        coords: [],
        expr: item.mask.expr,
        dependencies: [],
        references: [],
        orderIndex: 0,
        executionStrategy: 'pointwise-simd',
        span: item.mask.span,
      };
      const p = compileStageExprPass(`mask_${item.mask.name}`, 'mask', item.mask.name, [fakeOp], undefined, 'blend', undefined, false);
      definedMasks.push(item.mask.name);
      passes.push(p);
      return;
    }
    const isFinal = idx === lastColorIdx;
    const ops = item.kind === 'stage' ? item.operations ?? [] : item.op ? [item.op] : [];
    if (ops.length === 0) return;

    // Fuse consecutive pointwise color stages into a single fullscreen pass!
    if (opsArePointwise(ops) && !exprUsesSpatialPostOp(item.maskExpr)) {
      pendingPointwise.push({
        name: item.name || `post_${idx}`,
        ops,
        maskExpr: item.maskExpr,
        maskMode: item.maskMode ?? 'blend',
        channels: item.channels,
      });
      if (isFinal) flushPendingPointwise(true);
      return;
    }
    flushPendingPointwise(false);

    // Auto-expand pure single-op `out = blur(in, r, s)`, 1D `out = convolve(in, k)`,
    // and `out = dilate(in, r)` / `erode(in, r)` into 2 separable ping-pong passes!
    const singleOp = ops.length === 1 ? ops[0] : null;
    if (
      singleOp &&
      singleOp.expr.type === 'call' &&
      (singleOp.expr.name === 'dilate' || singleOp.expr.name === 'erode') &&
      (singleOp.kind === 'output' || singleOp.target === 'out')
    ) {
      const fnBase = singleOp.expr.name;
      const srcIdent = singleOp.expr.args[0] ?? { type: 'ident' as const, name: 'in', span: singleOp.span };
      const rArg = singleOp.expr.args[1];
      const opH: FbmslOperation = {
        ...singleOp,
        expr: {
          type: 'call',
          name: `${fnBase}_x`,
          args: rArg ? [srcIdent, rArg] : [srcIdent],
          span: singleOp.span,
        },
      };
      const opV: FbmslOperation = {
        ...singleOp,
        expr: {
          type: 'call',
          name: `${fnBase}_y`,
          args: rArg ? [{ type: 'ident', name: 'in', span: singleOp.span }, rArg] : [{ type: 'ident', name: 'in', span: singleOp.span }],
          span: singleOp.span,
        },
      };
      const pH = compileStageExprPass(`${item.name || fnBase}_h`, 'color', undefined, [opH], undefined, 'blend', item.channels, false);
      const pV = compileStageExprPass(`${item.name || fnBase}_v`, 'color', undefined, [opV], item.maskExpr, item.maskMode ?? 'blend', item.channels, isFinal);
      passes.push(pH, pV);
      return;
    }
    if (
      singleOp &&
      singleOp.expr.type === 'call' &&
      (singleOp.expr.name === 'blur' || singleOp.expr.name === 'convolve') &&
      (singleOp.kind === 'output' || singleOp.target === 'out')
    ) {
      let sepKernel: FbmslArrayValue | null = null;
      if (singleOp.expr.name === 'blur') {
        const rArg = singleOp.expr.args[1] ? evalConstArrayOrScalar(singleOp.expr.args[1], constEnv) : 2;
        const sArg = singleOp.expr.args[2] ? evalConstArrayOrScalar(singleOp.expr.args[2], constEnv) : undefined;
        const r = typeof rArg === 'number' ? Math.max(1, Math.min(12, Math.round(rArg))) : 2;
        sepKernel = kGauss(r, typeof sArg === 'number' ? sArg : undefined);
      } else {
        const kv = singleOp.expr.args[1] ? evalConstArrayOrScalar(singleOp.expr.args[1], constEnv) : null;
        const candidate = isArrayValue(kv) ? kv : (singleOp.expr.args[1]?.type === 'ident' ? kernels.get(singleOp.expr.args[1].name) ?? null : null);
        if (candidate && candidate.dims.length === 1) sepKernel = candidate;
      }
      if (sepKernel && sepKernel.dims.length === 1) {
        const srcIdent = singleOp.expr.args[0] ?? { type: 'ident' as const, name: 'in', span: singleOp.span };
        const edgeArg = singleOp.expr.args[2];
        const opH: FbmslOperation = {
          ...singleOp,
          expr: {
            type: 'call',
            name: 'convolve_x',
            args: [
              srcIdent,
              { type: 'array', elements: sepKernel.data.map((n) => ({ type: 'number', value: n, span: singleOp.span })), span: singleOp.span },
              ...(edgeArg ? [edgeArg] : []),
            ],
            span: singleOp.span,
          },
        };
        const opV: FbmslOperation = {
          ...singleOp,
          expr: {
            type: 'call',
            name: 'convolve_y',
            args: [
              { type: 'ident', name: 'in', span: singleOp.span },
              { type: 'array', elements: sepKernel.data.map((n) => ({ type: 'number', value: n, span: singleOp.span })), span: singleOp.span },
              ...(edgeArg ? [edgeArg] : []),
            ],
            span: singleOp.span,
          },
        };
        const pH = compileStageExprPass(`${item.name || 'sep'}_h`, 'color', undefined, [opH], undefined, 'blend', item.channels, false);
        const pV = compileStageExprPass(`${item.name || 'sep'}_v`, 'color', undefined, [opV], item.maskExpr, item.maskMode ?? 'blend', item.channels, isFinal);
        passes.push(pH, pV);
        return;
      }
    }

    const pass = compileStageExprPass(
      item.name || `post_${idx}`,
      'color',
      undefined,
      ops,
      item.maskExpr,
      item.maskMode ?? 'blend',
      item.channels,
      isFinal
    );
    passes.push(pass);
  });
  flushPendingPointwise(true);

  // Mark only the very last color pass as isMain
  const hasAnyColor = passes.some((p) => p.postMeta.passKind === 'color');
  if (!hasAnyColor) {
    return { hasVisualPost: false, passes: [], asciiAtlases: [], kernelTextures: [] };
  }
  return {
    hasVisualPost: true,
    passes,
    asciiAtlases,
    kernelTextures,
  };
}
