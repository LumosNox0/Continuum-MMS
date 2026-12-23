export interface StdlibFnDoc {
  name: string;
  signature: string;
  category: 'Trigonometry' | 'Algebra' | 'Vector' | 'Shaping' | 'Synthesis' | 'Noise' | 'Output' | 'Palette';
  description: string;
}

export const MATH_CONSTANTS: Record<string, number> = {
  PI: Math.PI,
  TAU: Math.PI * 2,
  E: Math.E,
  PHI: (1 + Math.sqrt(5)) / 2,
};

function fract(x: number): number {
  return x - Math.floor(x);
}

function hash1(x: number): number {
  const s = Math.sin(x * 127.1 + 311.7) * 43758.5453123;
  return fract(s);
}

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return fract(s);
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const bx = ix * 127.1;
  const by = iy * 311.7;
  let s = Math.sin(bx + by) * 43758.5453123;
  const a = s - Math.floor(s);
  s = Math.sin(bx + 127.1 + by) * 43758.5453123;
  const b = s - Math.floor(s);
  s = Math.sin(bx + by + 311.7) * 43758.5453123;
  const c = s - Math.floor(s);
  s = Math.sin(bx + 127.1 + by + 311.7) * 43758.5453123;
  const d = s - Math.floor(s);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, octaves = 4): number {
  const count = octaves < 1 ? 1 : octaves > 8 ? 8 : Math.round(octaves);
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < count; i++) {
    value += amp * valueNoise(x * freq, y * freq);
    norm += amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return norm > 0 ? value / norm : 0;
}

export function safeMod(a: number, b: number): number {
  if (b === 0 || !Number.isFinite(a) || !Number.isFinite(b)) return 0;
  const absB = Math.abs(b);
  const r = ((a % absB) + absB) % absB;
  if (r >= absB || r < 0) return 0;
  return r;
}

export function safePow(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  if (a < 0) {
    if (Number.isInteger(b)) {
      const res = Math.pow(a, b);
      return Number.isFinite(res) ? res : 0;
    }
    return 0;
  }
  const res = Math.pow(a, b);
  return Number.isFinite(res) ? res : 0;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function triWave(x: number): number {
  const p = fract(x / (Math.PI * 2));
  return 1 - 4 * Math.abs(Math.round(p - 0.25) - (p - 0.25));
}

function sawWave(x: number): number {
  return 2 * fract(x / (Math.PI * 2)) - 1;
}

function squareWave(x: number): number {
  return Math.sin(x) >= 0 ? 1 : -1;
}

function pulseWave(x: number, duty = 0.5): number {
  const p = fract(x / (Math.PI * 2));
  return p < clamp(duty, 0.01, 0.99) ? 1 : -1;
}

function envAdsr(t: number, a = 0.02, d = 0.2, s = 0.5, r = 0.4, dur = 2.0): number {
  const safeDur = Math.max(0.001, dur);
  let attack = Math.max(0.001, a);
  let decay = Math.max(0.001, d);
  let release = Math.max(0.001, r);
  const sustain = clamp(s, 0, 1);
  const totalEnv = attack + decay + release;
  if (totalEnv > safeDur) {
    const scale = safeDur / totalEnv;
    attack = Math.max(0.0005, attack * scale);
    decay = Math.max(0.0005, decay * scale);
    release = Math.max(0.0005, release * scale);
  }
  const releaseStart = Math.max(attack + decay, safeDur - release);
  if (t < 0 || t >= safeDur) return 0;
  if (t < attack) return t / attack;
  if (t < attack + decay) {
    return 1 - (1 - sustain) * ((t - attack) / decay);
  }
  if (t < releaseStart) return sustain;
  return sustain * clamp(1 - (t - releaseStart) / release, 0, 1);
}

export function parseHexColor(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3 && /^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16) / 255,
      parseInt(clean[1] + clean[1], 16) / 255,
      parseInt(clean[2] + clean[2], 16) / 255,
    ];
  }
  if (clean.length === 6 && /^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16) / 255,
      parseInt(clean.slice(2, 4), 16) / 255,
      parseInt(clean.slice(4, 6), 16) / 255,
    ];
  }
  return null;
}

export function samplePaletteStops(
  stops: Array<{ pos: number; r: number; g: number; b: number }>,
  tRaw: number
): [number, number, number] {
  if (!stops || stops.length === 0) return [0, 0, 0];
  if (stops.length === 1) return [stops[0].r, stops[0].g, stops[0].b];
  const t = clamp(Number.isFinite(tRaw) ? tRaw : 0, 0, 1);
  if (t <= stops[0].pos) return [stops[0].r, stops[0].g, stops[0].b];
  const last = stops[stops.length - 1];
  if (t >= last.pos) return [last.r, last.g, last.b];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (t >= a.pos && t <= b.pos) {
      const span = b.pos - a.pos;
      const u = span > 1e-9 ? clamp((t - a.pos) / span, 0, 1) : 0;
      return [a.r + (b.r - a.r) * u, a.g + (b.g - a.g) * u, a.b + (b.b - a.b) * u];
    }
  }
  return [last.r, last.g, last.b];
}

export type ScalarFn = (...args: number[]) => number;

export const SCALAR_FUNCTIONS: Record<string, { minArgs: number; maxArgs: number; fn: ScalarFn }> = {
  sin: { minArgs: 1, maxArgs: 1, fn: (x) => Math.sin(x) },
  cos: { minArgs: 1, maxArgs: 1, fn: (x) => Math.cos(x) },
  tan: { minArgs: 1, maxArgs: 1, fn: (x) => Math.tan(x) },
  asin: { minArgs: 1, maxArgs: 1, fn: (x) => Math.asin(clamp(x, -1, 1)) },
  acos: { minArgs: 1, maxArgs: 1, fn: (x) => Math.acos(clamp(x, -1, 1)) },
  atan: { minArgs: 1, maxArgs: 1, fn: (x) => Math.atan(x) },
  atan2: { minArgs: 2, maxArgs: 2, fn: (y, x) => Math.atan2(y, x) },
  sinh: { minArgs: 1, maxArgs: 1, fn: (x) => Math.sinh(x) },
  cosh: { minArgs: 1, maxArgs: 1, fn: (x) => Math.cosh(x) },
  tanh: { minArgs: 1, maxArgs: 1, fn: (x) => Math.tanh(x) },
  abs: { minArgs: 1, maxArgs: 1, fn: (x) => Math.abs(x) },
  sign: { minArgs: 1, maxArgs: 1, fn: (x) => Math.sign(x) },
  floor: { minArgs: 1, maxArgs: 1, fn: (x) => Math.floor(x) },
  ceil: { minArgs: 1, maxArgs: 1, fn: (x) => Math.ceil(x) },
  round: { minArgs: 1, maxArgs: 1, fn: (x) => Math.round(x) },
  fract: { minArgs: 1, maxArgs: 1, fn: fract },
  mod: { minArgs: 2, maxArgs: 2, fn: safeMod },
  min: { minArgs: 2, maxArgs: 4, fn: (...a) => Math.min(...a) },
  max: { minArgs: 2, maxArgs: 4, fn: (...a) => Math.max(...a) },
  clamp: { minArgs: 3, maxArgs: 3, fn: clamp },
  sqrt: { minArgs: 1, maxArgs: 1, fn: (x) => Math.sqrt(Math.max(0, x)) },
  pow: { minArgs: 2, maxArgs: 2, fn: safePow },
  exp: { minArgs: 1, maxArgs: 1, fn: (x) => Math.exp(clamp(x, -40, 40)) },
  log: { minArgs: 1, maxArgs: 1, fn: (x) => Math.log(Math.max(1e-9, x)) },
  hypot: { minArgs: 2, maxArgs: 2, fn: (a, b) => Math.hypot(a, b) },
  dot2: { minArgs: 4, maxArgs: 4, fn: (x1, y1, x2, y2) => x1 * x2 + y1 * y2 },
  dot3: { minArgs: 6, maxArgs: 6, fn: (x1, y1, z1, x2, y2, z2) => x1 * x2 + y1 * y2 + z1 * z2 },
  len2: { minArgs: 2, maxArgs: 2, fn: (x, y) => Math.hypot(x, y) },
  len3: { minArgs: 3, maxArgs: 3, fn: (x, y, z) => Math.hypot(x, y, z) },
  dist2: { minArgs: 4, maxArgs: 4, fn: (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1) },
  dist3: { minArgs: 6, maxArgs: 6, fn: (x1, y1, z1, x2, y2, z2) => Math.hypot(x2 - x1, y2 - y1, z2 - z1) },
  norm2x: { minArgs: 2, maxArgs: 2, fn: (x, y) => { const l = Math.hypot(x, y); return l > 1e-12 ? x / l : 0; } },
  norm2y: { minArgs: 2, maxArgs: 2, fn: (x, y) => { const l = Math.hypot(x, y); return l > 1e-12 ? y / l : 0; } },
  norm3x: { minArgs: 3, maxArgs: 3, fn: (x, y, z) => { const l = Math.hypot(x, y, z); return l > 1e-12 ? x / l : 0; } },
  norm3y: { minArgs: 3, maxArgs: 3, fn: (x, y, z) => { const l = Math.hypot(x, y, z); return l > 1e-12 ? y / l : 0; } },
  norm3z: { minArgs: 3, maxArgs: 3, fn: (x, y, z) => { const l = Math.hypot(x, y, z); return l > 1e-12 ? z / l : 0; } },
  cross3x: { minArgs: 6, maxArgs: 6, fn: (_ax, ay, az, _bx, by, bz) => ay * bz - az * by },
  cross3y: { minArgs: 6, maxArgs: 6, fn: (ax, _ay, az, bx, _by, bz) => az * bx - ax * bz },
  cross3z: { minArgs: 6, maxArgs: 6, fn: (ax, ay, _az, bx, by, _bz) => ax * by - ay * bx },
  reflect2x: { minArgs: 4, maxArgs: 4, fn: (ix, iy, nx, ny) => ix - 2 * (ix * nx + iy * ny) * nx },
  reflect2y: { minArgs: 4, maxArgs: 4, fn: (ix, iy, nx, ny) => iy - 2 * (ix * nx + iy * ny) * ny },
  mix: { minArgs: 3, maxArgs: 3, fn: (a, b, t) => a + (b - a) * t },
  lerp: { minArgs: 3, maxArgs: 3, fn: (a, b, t) => a + (b - a) * t },
  step: { minArgs: 2, maxArgs: 2, fn: (edge, x) => (x < edge ? 0 : 1) },
  smoothstep: { minArgs: 3, maxArgs: 3, fn: smoothstep },
  tri: { minArgs: 1, maxArgs: 1, fn: triWave },
  saw: { minArgs: 1, maxArgs: 1, fn: sawWave },
  square: { minArgs: 1, maxArgs: 1, fn: squareWave },
  pulse: { minArgs: 1, maxArgs: 2, fn: pulseWave },
  env: { minArgs: 1, maxArgs: 6, fn: envAdsr },
  hash: { minArgs: 1, maxArgs: 2, fn: (x, y) => (y === undefined ? hash1(x) : hash2(x, y)) },
  noise: { minArgs: 2, maxArgs: 2, fn: valueNoise },
  fbm: { minArgs: 2, maxArgs: 3, fn: fbm },
};

export const OUTPUT_CONSTRUCTORS: Record<string, { arity: number[]; domain: 'field' | 'curve' | 'vector' }> = {
  rgb: { arity: [3], domain: 'field' },
  rgba: { arity: [4], domain: 'field' },
  hsl: { arity: [3], domain: 'field' },
  hsv: { arity: [3], domain: 'field' },
  yuv: { arity: [3], domain: 'field' },
  cmyk: { arity: [4], domain: 'field' },
  hex: { arity: [1], domain: 'field' },
  gray: { arity: [1], domain: 'field' },
  vec2: { arity: [2], domain: 'curve' },
  vec3: { arity: [3], domain: 'vector' },
  polar: { arity: [2], domain: 'curve' },
};

export const DOMAIN_BUILTINS: Record<'field' | 'audio' | 'curve' | 'av', string[]> = {
  field: ['x', 'y', 'u', 'v', 't', 'r', 'theta'],
  audio: ['t', 'i', 'sr', 'dur'],
  curve: ['u', 's', 't'],
  av: ['x', 'y', 'u', 'v', 't', 'r', 'theta', 'i', 'sr', 'dur'],
};

export const STDLIB_DOCS: StdlibFnDoc[] = [
  { name: 'sin', signature: 'sin(x)', category: 'Trigonometry', description: 'Sine in radians.' },
  { name: 'cos', signature: 'cos(x)', category: 'Trigonometry', description: 'Cosine in radians.' },
  { name: 'atan2', signature: 'atan2(y, x)', category: 'Trigonometry', description: 'Signed angle in [-PI, PI].' },
  { name: 'tanh', signature: 'tanh(x)', category: 'Trigonometry', description: 'Hyperbolic tangent soft-clipper.' },
  { name: 'hypot', signature: 'hypot(a, b)', category: 'Algebra', description: 'Euclidean distance sqrt(a^2 + b^2).' },
  { name: 'clamp', signature: 'clamp(x, lo, hi)', category: 'Algebra', description: 'Restrict value to [lo, hi].' },
  { name: 'pow', signature: 'pow(a, b)', category: 'Algebra', description: 'Raise non-negative base a to power b.' },
  { name: 'mod', signature: 'mod(a, b)', category: 'Algebra', description: 'Positive modulo wrap.' },
  { name: 'mix', signature: 'mix(a, b, t)', category: 'Shaping', description: 'Linear interpolation (alias: lerp).' },
  { name: 'smoothstep', signature: 'smoothstep(e0, e1, x)', category: 'Shaping', description: 'Hermite smooth transition.' },
  { name: 'fract', signature: 'fract(x)', category: 'Shaping', description: 'Fractional part x - floor(x).' },
  { name: 'tri', signature: 'tri(phase)', category: 'Synthesis', description: 'Triangle oscillator in [-1, 1].' },
  { name: 'saw', signature: 'saw(phase)', category: 'Synthesis', description: 'Sawtooth oscillator in [-1, 1].' },
  { name: 'square', signature: 'square(phase)', category: 'Synthesis', description: 'Square oscillator in [-1, 1].' },
  { name: 'pulse', signature: 'pulse(phase, duty)', category: 'Synthesis', description: 'Pulse wave with variable duty cycle.' },
  { name: 'env', signature: 'env(t, a, d, s, r, dur)', category: 'Synthesis', description: 'ADSR amplitude envelope in [0, 1].' },
  { name: 'noise', signature: 'noise(x, y)', category: 'Noise', description: 'Smooth 2D value noise in [0, 1].' },
  { name: 'fbm', signature: 'fbm(x, y, octaves)', category: 'Noise', description: 'Fractal Brownian Motion in [0, 1].' },
  { name: 'hash', signature: 'hash(x, y?)', category: 'Noise', description: 'Deterministic pseudo-random hash in [0, 1].' },
  { name: 'rgb', signature: 'rgb(r, g, b)', category: 'Output', description: 'Field RGB color output in [0, 1].' },
  { name: 'rgba', signature: 'rgba(r, g, b, a)', category: 'Output', description: 'Field RGBA color output in [0, 1].' },
  { name: 'hsl', signature: 'hsl(h, s, l)', category: 'Output', description: 'Field HSL color output (h wraps 0..1).' },
  { name: 'hsv', signature: 'hsv(h, s, v)', category: 'Output', description: 'Field HSV color output (h wraps 0..1).' },
  { name: 'yuv', signature: 'yuv(y, u, v)', category: 'Output', description: 'Field YUV color output.' },
  { name: 'cmyk', signature: 'cmyk(c, m, y, k)', category: 'Output', description: 'Field CMYK subtractive color output in [0, 1].' },
  { name: 'hex', signature: 'hex(v)', category: 'Output', description: 'Field packed 24-bit RGB color output (e.g. hex(0xff8000)).' },
  { name: 'gray', signature: 'gray(v)', category: 'Output', description: 'Field grayscale output in [0, 1].' },
  { name: 'vec2', signature: 'vec2(x, y)', category: 'Output', description: '2D vector / Cartesian curve coordinate.' },
  { name: 'vec3', signature: 'vec3(x, y, z)', category: 'Vector', description: '3D vector constructor (access with .x, .y, .z).' },
  { name: 'polar', signature: 'polar(r, angle)', category: 'Output', description: 'Polar curve coordinate.' },
  { name: 'dot2', signature: 'dot2(x1, y1, x2, y2)', category: 'Vector', description: '2D dot product.' },
  { name: 'dot3', signature: 'dot3(x1, y1, z1, x2, y2, z2)', category: 'Vector', description: '3D dot product.' },
  { name: 'len2', signature: 'len2(x, y)', category: 'Vector', description: '2D vector magnitude.' },
  { name: 'len3', signature: 'len3(x, y, z)', category: 'Vector', description: '3D vector magnitude.' },
  { name: 'dist2', signature: 'dist2(x1, y1, x2, y2)', category: 'Vector', description: '2D Euclidean distance.' },
  { name: 'dist3', signature: 'dist3(x1, y1, z1, x2, y2, z2)', category: 'Vector', description: '3D Euclidean distance.' },
  { name: 'norm2x', signature: 'norm2x(x, y)', category: 'Vector', description: 'Normalized 2D vector X component (also norm2y).' },
  { name: 'norm3x', signature: 'norm3x(x, y, z)', category: 'Vector', description: 'Normalized 3D vector X component (also norm3y, norm3z).' },
  { name: 'cross3x', signature: 'cross3x(ax, ay, az, bx, by, bz)', category: 'Vector', description: '3D cross product X component (also cross3y, cross3z).' },
  { name: 'reflect2x', signature: 'reflect2x(ix, iy, nx, ny)', category: 'Vector', description: 'Reflected 2D vector X component (also reflect2y).' },
  { name: 'palette', signature: 'palette(name, t)', category: 'Palette', description: 'Sample a named color gradient in [0, 1] (alias: gradient).' },
  { name: 'gradient', signature: 'gradient(name, t)', category: 'Palette', description: 'Sample a named color gradient (access .r/.g/.b or palette_r/g/b).' },
  { name: 'prev_frame', signature: 'prev_frame(x, y)', category: 'Output', description: 'Sample previous GPU frame at world coordinates (x, y) for feedback trails.' },
  { name: 'prev_frame_uv', signature: 'prev_frame_uv(u, v)', category: 'Output', description: 'Sample previous GPU frame at normalized UV coordinates (u, v).' },
  { name: 'sample_img', signature: 'sample_img(u, v)', category: 'Output', description: 'Sample uploaded image texture at UV coordinates (u, v) (.r/.g/.b/.a).' },
];

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 1) + 1) % 1;
  const sat = clamp(s, 0, 1);
  const lig = clamp(l, 0, 1);
  if (sat === 0) return [lig, lig, lig];
  const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
  const p = 2 * lig - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [hue2rgb(hue + 1 / 3), hue2rgb(hue), hue2rgb(hue - 1 / 3)];
}

export function cmykToRgb(c: number, m: number, y: number, k: number): [number, number, number] {
  const cc = clamp(c, 0, 1);
  const mm = clamp(m, 0, 1);
  const yy = clamp(y, 0, 1);
  const kk = clamp(k, 0, 1);
  const invK = 1 - kk;
  return [(1 - cc) * invK, (1 - mm) * invK, (1 - yy) * invK];
}

export function hexToRgb(h: number): [number, number, number] {
  const safe = Number.isFinite(h) ? h : 0;
  const v = Math.max(0, Math.min(0xffffff, Math.floor(safe)));
  const r = Math.floor(v / 65536);
  const rem = v - r * 65536;
  const g = Math.floor(rem / 256);
  const b = rem - g * 256;
  return [r / 255, g / 255, b / 255];
}
