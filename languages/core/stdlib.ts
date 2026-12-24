export interface StdlibFnDoc {
  name: string;
  signature: string;
  category: 'Trigonometry' | 'Algebra' | 'Vector' | 'SDF' | 'Shaping' | 'Synthesis' | 'Noise' | 'Output' | 'Palette';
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
  // 3D SDF & domain primitives
  sd_sphere: { minArgs: 4, maxArgs: 4, fn: (x, y, z, r) => Math.hypot(x, y, z) - r },
  sd_box: {
    minArgs: 6,
    maxArgs: 6,
    fn: (x, y, z, bx, by, bz) => {
      const qx = Math.abs(x) - bx;
      const qy = Math.abs(y) - by;
      const qz = Math.abs(z) - bz;
      const outD = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0));
      const inD = Math.min(Math.max(qx, qy, qz), 0);
      return outD + inD;
    },
  },
  sd_round_box: {
    minArgs: 7,
    maxArgs: 7,
    fn: (x, y, z, bx, by, bz, r) => {
      const qx = Math.abs(x) - bx;
      const qy = Math.abs(y) - by;
      const qz = Math.abs(z) - bz;
      const outD = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0));
      const inD = Math.min(Math.max(qx, qy, qz), 0);
      return outD + inD - r;
    },
  },
  sd_torus: {
    minArgs: 5,
    maxArgs: 5,
    fn: (x, y, z, maj, min) => {
      const qx = Math.hypot(x, z) - maj;
      return Math.hypot(qx, y) - min;
    },
  },
  sd_cylinder: {
    minArgs: 5,
    maxArgs: 5,
    fn: (x, y, z, r, h) => {
      const dx = Math.abs(Math.hypot(x, z)) - r;
      const dy = Math.abs(y) - h;
      return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
    },
  },
  sd_octahedron: {
    minArgs: 4,
    maxArgs: 4,
    fn: (x, y, z, s) => {
      const ax = Math.abs(x);
      const ay = Math.abs(y);
      const az = Math.abs(z);
      const m = ax + ay + az - s;
      let qx: number;
      let qy: number;
      let qz: number;
      if (3 * ax < m) {
        qx = ax;
        qy = ay;
        qz = az;
      } else if (3 * ay < m) {
        qx = ay;
        qy = az;
        qz = ax;
      } else if (3 * az < m) {
        qx = az;
        qy = ax;
        qz = ay;
      } else {
        return m * 0.57735027;
      }
      const k = clamp(0.5 * (qz - qy + s), 0, s);
      return Math.hypot(qx, qy - s + k, qz - k);
    },
  },
  sd_capsule: {
    minArgs: 10,
    maxArgs: 10,
    fn: (px, py, pz, ax, ay, az, bx, by, bz, r) => {
      const pax = px - ax;
      const pay = py - ay;
      const paz = pz - az;
      const bax = bx - ax;
      const bay = by - ay;
      const baz = bz - az;
      const baba = bax * bax + bay * bay + baz * baz;
      const h = baba > 1e-12 ? clamp((pax * bax + pay * bay + paz * baz) / baba, 0, 1) : 0;
      return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - r;
    },
  },
  sd_plane: {
    minArgs: 7,
    maxArgs: 7,
    fn: (px, py, pz, nx, ny, nz, h) => {
      const l = Math.hypot(nx, ny, nz);
      if (l < 1e-12) return py + h;
      return (px * nx + py * ny + pz * nz) / l + h;
    },
  },
  smin: {
    minArgs: 3,
    maxArgs: 3,
    fn: (a, b, k) => {
      const kk = Math.max(k, 1e-5);
      const h = clamp(0.5 + (0.5 * (b - a)) / kk, 0, 1);
      return b * (1 - h) + a * h - kk * h * (1 - h);
    },
  },
  smax: {
    minArgs: 3,
    maxArgs: 3,
    fn: (a, b, k) => {
      const kk = Math.max(k, 1e-5);
      const h = clamp(0.5 - (0.5 * (b - a)) / kk, 0, 1);
      return b * (1 - h) + a * h + kk * h * (1 - h);
    },
  },
  s_sub: {
    minArgs: 3,
    maxArgs: 3,
    fn: (d1, d2, k) => {
      const kk = Math.max(k, 1e-5);
      const h = clamp(0.5 - (0.5 * (d1 + d2)) / kk, 0, 1);
      return d1 * (1 - h) + -d2 * h + kk * h * (1 - h);
    },
  },
  op_rep: {
    minArgs: 2,
    maxArgs: 2,
    fn: (x, c) => {
      const ac = Math.abs(c);
      if (ac < 1e-6) return x;
      return safeMod(x + 0.5 * ac, ac) - 0.5 * ac;
    },
  },
  rot2x: { minArgs: 3, maxArgs: 3, fn: (x, y, a) => x * Math.cos(a) - y * Math.sin(a) },
  rot2y: { minArgs: 3, maxArgs: 3, fn: (x, y, a) => x * Math.sin(a) + y * Math.cos(a) },
  // Audio DSP & synthesis primitives
  midi_hz: { minArgs: 1, maxArgs: 1, fn: (note) => 440 * Math.pow(2, (clamp(note, -24, 148) - 69) / 12) },
  db_lin: { minArgs: 1, maxArgs: 1, fn: (db) => Math.pow(10, clamp(db, -120, 48) / 20) },
  lin_db: { minArgs: 1, maxArgs: 1, fn: (amp) => 20 * Math.log10(Math.max(Math.abs(amp), 1e-6)) },
  soft_clip: {
    minArgs: 1,
    maxArgs: 2,
    fn: (x, drive = 1.5) => {
      const d = Math.max(Math.abs(drive), 1e-4);
      const norm = Math.tanh(d);
      return Math.tanh(x * d) / (norm > 1e-4 ? norm : 1);
    },
  },
  fold: {
    minArgs: 1,
    maxArgs: 2,
    fn: (x, gain = 1.0) => {
      const v = x * gain;
      const t = safeMod(v + 1, 4);
      return t <= 2 ? t - 1 : 3 - t;
    },
  },
  bitcrush: {
    minArgs: 1,
    maxArgs: 2,
    fn: (x, bits = 8) => {
      const levels = Math.pow(2, clamp(bits, 1, 16) - 1);
      return Math.round(clamp(x, -1, 1) * levels) / levels;
    },
  },
  quantize: {
    minArgs: 2,
    maxArgs: 2,
    fn: (x, steps) => {
      const s = Math.max(Math.abs(steps), 1e-6);
      return Math.round(x * s) / s;
    },
  },
  cheby: { minArgs: 2, maxArgs: 2, fn: (x, n) => Math.cos(n * Math.acos(clamp(x, -1, 1))) },
  phasor: { minArgs: 2, maxArgs: 2, fn: (freq, t) => fract(freq * t) },
  fm_osc: {
    minArgs: 3,
    maxArgs: 4,
    fn: (t, fc, fm, idx = 1.0) => Math.sin(Math.PI * 2 * fc * t + idx * Math.sin(Math.PI * 2 * fm * t)),
  },
  env_ar: {
    minArgs: 1,
    maxArgs: 3,
    fn: (t, a = 0.01, r = 0.25) => {
      if (t < 0) return 0;
      const atk = Math.max(a, 1e-4);
      const rel = Math.max(r, 1e-4);
      if (t < atk) return t / atk;
      return Math.exp(-(t - atk) / rel);
    },
  },
  euclid: {
    minArgs: 3,
    maxArgs: 3,
    fn: (stepIdx, pulses, steps) => {
      const n = Math.max(1, Math.floor(Math.abs(steps)));
      const k = clamp(Math.floor(Math.abs(pulses)), 0, n);
      if (k === 0) return 0;
      if (k >= n) return 1;
      const s = Math.floor(safeMod(stepIdx, n));
      return Math.floor((s * k) / n) !== Math.floor(((s - 1) * k) / n) ? 1 : 0;
    },
  },
  pan_l: { minArgs: 1, maxArgs: 1, fn: (p) => Math.cos((clamp(p, -1, 1) * 0.5 + 0.5) * Math.PI * 0.5) },
  pan_r: { minArgs: 1, maxArgs: 1, fn: (p) => Math.sin((clamp(p, -1, 1) * 0.5 + 0.5) * Math.PI * 0.5) },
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
  stroke: { arity: [3, 6, 7], domain: 'curve' },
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
  { name: 'sample_buf', signature: 'sample_buf(buf, x, y)', category: 'Output', description: 'Sample a named multi-pass GPU buffer at world coordinates (x, y).' },
  { name: 'sample_buf_uv', signature: 'sample_buf_uv(buf, u, v)', category: 'Output', description: 'Sample a named multi-pass GPU buffer at normalized UV coordinates (u, v).' },
  { name: 'sd_sphere', signature: 'sd_sphere(x, y, z, r)', category: 'SDF', description: 'Signed distance to a sphere of radius r centered at origin.' },
  { name: 'sd_box', signature: 'sd_box(x, y, z, bx, by, bz)', category: 'SDF', description: 'Exact signed distance to an axis-aligned box with half-extents (bx, by, bz).' },
  { name: 'sd_round_box', signature: 'sd_round_box(x, y, z, bx, by, bz, r)', category: 'SDF', description: 'Signed distance to a rounded box with corner radius r.' },
  { name: 'sd_torus', signature: 'sd_torus(x, y, z, maj, min)', category: 'SDF', description: 'Signed distance to a torus in the XZ plane.' },
  { name: 'sd_cylinder', signature: 'sd_cylinder(x, y, z, r, h)', category: 'SDF', description: 'Signed distance to a capped vertical cylinder.' },
  { name: 'sd_octahedron', signature: 'sd_octahedron(x, y, z, s)', category: 'SDF', description: 'Exact signed distance to a regular octahedron of size s.' },
  { name: 'sd_capsule', signature: 'sd_capsule(x, y, z, ax, ay, az, bx, by, bz, r)', category: 'SDF', description: 'Signed distance to a 3D capsule segment from A to B.' },
  { name: 'sd_plane', signature: 'sd_plane(x, y, z, nx, ny, nz, h)', category: 'SDF', description: 'Signed distance to a plane with normal (nx, ny, nz) and offset h.' },
  { name: 'smin', signature: 'smin(a, b, k)', category: 'SDF', description: 'Polynomial smooth minimum (soft union) with blend radius k.' },
  { name: 'smax', signature: 'smax(a, b, k)', category: 'SDF', description: 'Polynomial smooth maximum (soft intersection) with blend radius k.' },
  { name: 's_sub', signature: 's_sub(d1, d2, k)', category: 'SDF', description: 'Smooth CSG subtraction of d2 from d1.' },
  { name: 'op_rep', signature: 'op_rep(x, c)', category: 'SDF', description: 'Infinite domain repetition with cell period c.' },
  { name: 'rot2x', signature: 'rot2x(x, y, a)', category: 'SDF', description: '2D rotation X component by angle a radians (pair with rot2y).' },
  { name: 'rot2y', signature: 'rot2y(x, y, a)', category: 'SDF', description: '2D rotation Y component by angle a radians (pair with rot2x).' },
  { name: 'midi_hz', signature: 'midi_hz(note)', category: 'Synthesis', description: 'Convert MIDI note number (69 = A4) to frequency in Hz.' },
  { name: 'db_lin', signature: 'db_lin(db)', category: 'Synthesis', description: 'Convert decibels to linear amplitude gain.' },
  { name: 'lin_db', signature: 'lin_db(amp)', category: 'Synthesis', description: 'Convert linear amplitude to decibels.' },
  { name: 'soft_clip', signature: 'soft_clip(x, drive)', category: 'Synthesis', description: 'Normalized tanh soft-clipper waveshaper.' },
  { name: 'fold', signature: 'fold(x, gain)', category: 'Synthesis', description: 'Symmetric triangle wavefolder in [-1, 1].' },
  { name: 'bitcrush', signature: 'bitcrush(x, bits)', category: 'Synthesis', description: 'Bit-depth quantizer for lo-fi synthesis.' },
  { name: 'quantize', signature: 'quantize(x, steps)', category: 'Synthesis', description: 'Snap scalar x to discrete grid steps.' },
  { name: 'cheby', signature: 'cheby(x, n)', category: 'Synthesis', description: 'Chebyshev harmonic waveshaper of order n.' },
  { name: 'phasor', signature: 'phasor(freq, t)', category: 'Synthesis', description: 'Normalized [0, 1) phase ramp oscillator.' },
  { name: 'fm_osc', signature: 'fm_osc(t, fc, fm, idx)', category: 'Synthesis', description: '2-operator FM sine oscillator.' },
  { name: 'env_ar', signature: 'env_ar(t, attack, release)', category: 'Synthesis', description: 'Percussive linear-attack exponential-release envelope.' },
  { name: 'euclid', signature: 'euclid(step, pulses, steps)', category: 'Synthesis', description: 'Euclidean rhythm gate (0 or 1).' },
  { name: 'pan_l', signature: 'pan_l(pan)', category: 'Synthesis', description: 'Constant-power left stereo pan gain for pan in [-1, 1].' },
  { name: 'pan_r', signature: 'pan_r(pan)', category: 'Synthesis', description: 'Constant-power right stereo pan gain for pan in [-1, 1].' },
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
