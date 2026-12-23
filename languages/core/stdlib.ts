export interface StdlibFnDoc {
  name: string;
  signature: string;
  category: 'Trigonometry' | 'Algebra' | 'Shaping' | 'Synthesis' | 'Noise' | 'Output';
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

function safeMod(a: number, b: number): number {
  if (b === 0) return 0;
  return ((a % b) + b) % b;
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
  const attack = Math.max(0.001, a);
  const decay = Math.max(0.001, d);
  const release = Math.max(0.001, r);
  const sustain = clamp(s, 0, 1);
  const releaseStart = Math.max(attack + decay, dur - release);
  if (t < 0) return 0;
  if (t < attack) return t / attack;
  if (t < attack + decay) {
    return 1 - (1 - sustain) * ((t - attack) / decay);
  }
  if (t < releaseStart) return sustain;
  if (t < dur) {
    return sustain * (1 - (t - releaseStart) / release);
  }
  return 0;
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
  pow: { minArgs: 2, maxArgs: 2, fn: (a, b) => Math.pow(Math.max(0, a), b) },
  exp: { minArgs: 1, maxArgs: 1, fn: (x) => Math.exp(clamp(x, -40, 40)) },
  log: { minArgs: 1, maxArgs: 1, fn: (x) => Math.log(Math.max(1e-9, x)) },
  hypot: { minArgs: 2, maxArgs: 2, fn: (a, b) => Math.hypot(a, b) },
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

export const OUTPUT_CONSTRUCTORS: Record<string, { arity: number[]; domain: 'field' | 'curve' }> = {
  rgb: { arity: [3], domain: 'field' },
  hsl: { arity: [3], domain: 'field' },
  gray: { arity: [1], domain: 'field' },
  vec2: { arity: [2], domain: 'curve' },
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
  { name: 'hsl', signature: 'hsl(h, s, l)', category: 'Output', description: 'Field HSL color output (h wraps 0..1).' },
  { name: 'gray', signature: 'gray(v)', category: 'Output', description: 'Field grayscale output in [0, 1].' },
  { name: 'vec2', signature: 'vec2(x, y)', category: 'Output', description: 'Cartesian curve coordinate.' },
  { name: 'polar', signature: 'polar(r, angle)', category: 'Output', description: 'Polar curve coordinate.' },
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
