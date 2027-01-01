import { causticsField, fresnelSchlick } from './optics';

export interface StdlibFnDoc {
  name: string;
  signature: string;
  category: 'Trigonometry' | 'Algebra' | 'Vector' | 'SDF' | 'Shaping' | 'Synthesis' | 'Noise' | 'Output' | 'Palette' | 'Post';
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

function whiteNoiseInt(k: number): number {
  let h = (k | 0) ^ 0x27d4eb2d;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = h ^ (h >>> 16);
  return (h >>> 0) * (2 / 4294967296) - 1;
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

function hash3(x: number, y: number, z: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
  return fract(s);
}

function randSeeded(x: number, y = 0, seed = 0): number {
  return hash3(x + seed * 17.3, y - seed * 29.1, seed * 43.7);
}

function randRange(lo: number, hi: number, x: number, y = 0, seed = 0): number {
  return lo + (hi - lo) * randSeeded(x, y, seed);
}

function valueNoise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);
  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;
  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;
  return nxy0 + (nxy1 - nxy0) * uz;
}

function gradDot2(ix: number, iy: number, dx: number, dy: number): number {
  const a = hash2(ix, iy) * Math.PI * 2;
  return Math.cos(a) * dx + Math.sin(a) * dy;
}

function perlin2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const n00 = gradDot2(ix, iy, fx, fy);
  const n10 = gradDot2(ix + 1, iy, fx - 1, fy);
  const n01 = gradDot2(ix, iy + 1, fx, fy - 1);
  const n11 = gradDot2(ix + 1, iy + 1, fx - 1, fy - 1);
  const nx0 = n00 + (n10 - n00) * ux;
  const nx1 = n01 + (n11 - n01) * ux;
  return Math.max(-1, Math.min(1, (nx0 + (nx1 - nx0) * uy) * 1.4142));
}

function gradDot3(ix: number, iy: number, iz: number, dx: number, dy: number, dz: number): number {
  const h1 = hash3(ix, iy, iz) * 2 - 1;
  const h2 = hash3(ix + 13.7, iy + 29.3, iz + 53.1) * 2 - 1;
  const h3 = hash3(ix - 41.2, iy + 7.9, iz - 19.4) * 2 - 1;
  const len = Math.sqrt(h1 * h1 + h2 * h2 + h3 * h3);
  const inv = 1 / (len > 1e-6 ? len : 1e-6);
  return (h1 * dx + h2 * dy + h3 * dz) * inv;
}

function perlin3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const c000 = gradDot3(ix, iy, iz, fx, fy, fz);
  const c100 = gradDot3(ix + 1, iy, iz, fx - 1, fy, fz);
  const c010 = gradDot3(ix, iy + 1, iz, fx, fy - 1, fz);
  const c110 = gradDot3(ix + 1, iy + 1, iz, fx - 1, fy - 1, fz);
  const c001 = gradDot3(ix, iy, iz + 1, fx, fy, fz - 1);
  const c101 = gradDot3(ix + 1, iy, iz + 1, fx - 1, fy, fz - 1);
  const c011 = gradDot3(ix, iy + 1, iz + 1, fx, fy - 1, fz - 1);
  const c111 = gradDot3(ix + 1, iy + 1, iz + 1, fx - 1, fy - 1, fz - 1);
  const x00 = c000 + (c100 - c000) * ux;
  const x10 = c010 + (c110 - c010) * ux;
  const x01 = c001 + (c101 - c001) * ux;
  const x11 = c011 + (c111 - c011) * ux;
  const y0 = x00 + (x10 - x00) * uy;
  const y1 = x01 + (x11 - x01) * uy;
  return Math.max(-1, Math.min(1, (y0 + (y1 - y0) * uz) * 1.15));
}

function simplex2(x: number, y: number): number {
  const K1 = 0.366025404; // (sqrt(3)-1)/2
  const K2 = 0.211324865; // (3-sqrt(3))/6
  const s = (x + y) * K1;
  const ix = Math.floor(x + s);
  const iy = Math.floor(y + s);
  const t = (ix + iy) * K2;
  const ax = x - ix + t;
  const ay = y - iy + t;
  const ox = ax > ay ? 1 : 0;
  const oy = ax > ay ? 0 : 1;
  const bx = ax - ox + K2;
  const by = ay - oy + K2;
  const cx = ax - 1 + 2 * K2;
  const cy = ay - 1 + 2 * K2;
  let val = 0;
  let m = 0.5 - ax * ax - ay * ay;
  if (m > 0) { const m2 = m * m; val += m2 * m2 * gradDot2(ix, iy, ax, ay); }
  m = 0.5 - bx * bx - by * by;
  if (m > 0) { const m2 = m * m; val += m2 * m2 * gradDot2(ix + ox, iy + oy, bx, by); }
  m = 0.5 - cx * cx - cy * cy;
  if (m > 0) { const m2 = m * m; val += m2 * m2 * gradDot2(ix + 1, iy + 1, cx, cy); }
  return Math.max(-1, Math.min(1, 70 * val));
}

function simplex3(x: number, y: number, z: number): number {
  const F3 = 1 / 3;
  const G3 = 1 / 6;
  const s = (x + y + z) * F3;
  const ix = Math.floor(x + s);
  const iy = Math.floor(y + s);
  const iz = Math.floor(z + s);
  const t = (ix + iy + iz) * G3;
  const x0 = x - ix + t;
  const y0 = y - iy + t;
  const z0 = z - iz + t;
  let i1 = 0, j1 = 0, k1 = 0, i2 = 0, j2 = 0, k2 = 0;
  if (x0 >= y0) {
    if (y0 >= z0) { i1 = 1; i2 = 1; j2 = 1; }
    else if (x0 >= z0) { i1 = 1; i2 = 1; k2 = 1; }
    else { k1 = 1; i2 = 1; k2 = 1; }
  } else {
    if (y0 < z0) { k1 = 1; j2 = 1; k2 = 1; }
    else if (x0 < z0) { j1 = 1; j2 = 1; k2 = 1; }
    else { j1 = 1; i2 = 1; j2 = 1; }
  }
  const x1 = x0 - i1 + G3, y1 = y0 - j1 + G3, z1 = z0 - k1 + G3;
  const x2 = x0 - i2 + 2 * G3, y2 = y0 - j2 + 2 * G3, z2 = z0 - k2 + 2 * G3;
  const x3 = x0 - 0.5, y3 = y0 - 0.5, z3 = z0 - 0.5;
  let v = 0;
  let m = 0.6 - x0 * x0 - y0 * y0 - z0 * z0;
  if (m > 0) { const m2 = m * m; v += m2 * m2 * gradDot3(ix, iy, iz, x0, y0, z0); }
  m = 0.6 - x1 * x1 - y1 * y1 - z1 * z1;
  if (m > 0) { const m2 = m * m; v += m2 * m2 * gradDot3(ix + i1, iy + j1, iz + k1, x1, y1, z1); }
  m = 0.6 - x2 * x2 - y2 * y2 - z2 * z2;
  if (m > 0) { const m2 = m * m; v += m2 * m2 * gradDot3(ix + i2, iy + j2, iz + k2, x2, y2, z2); }
  m = 0.6 - x3 * x3 - y3 * y3 - z3 * z3;
  if (m > 0) { const m2 = m * m; v += m2 * m2 * gradDot3(ix + 1, iy + 1, iz + 1, x3, y3, z3); }
  return Math.max(-1, Math.min(1, 32 * v));
}

function fbm3(x: number, y: number, z: number, octaves = 4): number {
  const count = octaves < 1 ? 1 : octaves > 8 ? 8 : Math.round(octaves);
  let value = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < count; i++) {
    value += amp * valueNoise3(x * freq, y * freq, z * freq);
    norm += amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return norm > 0 ? value / norm : 0;
}

function ridgedNoise(x: number, y: number, octaves = 4): number {
  const count = octaves < 1 ? 1 : octaves > 8 ? 8 : Math.round(octaves);
  let value = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < count; i++) {
    const n = 1 - Math.abs(perlin2(x * freq, y * freq));
    value += amp * n * n;
    norm += amp;
    freq *= 2.05;
    amp *= 0.5;
  }
  return norm > 0 ? value / norm : 0;
}

function turbulenceNoise(x: number, y: number, octaves = 4): number {
  const count = octaves < 1 ? 1 : octaves > 8 ? 8 : Math.round(octaves);
  let value = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < count; i++) {
    value += amp * Math.abs(perlin2(x * freq, y * freq));
    norm += amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return norm > 0 ? value / norm : 0;
}

function voronoiEval(x: number, y: number, jitter = 1.0): { f1: number; f2: number; id: number } {
  const j = Math.max(0, Math.min(1, jitter));
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  let f1Sq = 64.0;
  let f2Sq = 64.0;
  let id = 0.0;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = ix + ox;
      const cy = iy + oy;
      const dx = ox + 0.5 + (hash2(cx, cy) - 0.5) * j - fx;
      const dy = oy + 0.5 + (hash2(cx + 17.3, cy - 31.7) - 0.5) * j - fy;
      const d2 = dx * dx + dy * dy;
      if (d2 < f1Sq) {
        f2Sq = f1Sq;
        f1Sq = d2;
        id = hash2(cx - 11.1, cy + 43.9);
      } else if (d2 < f2Sq) {
        f2Sq = d2;
      }
    }
  }
  return { f1: Math.sqrt(f1Sq), f2: Math.sqrt(f2Sq), id };
}

function warpNoise(x: number, y: number, strength = 1.2, octaves = 4): number {
  const qx = fbm(x + 1.7, y + 9.2, octaves);
  const qy = fbm(x + 8.3, y + 2.8, octaves);
  return fbm(x + qx * strength, y + qy * strength, octaves);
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

const MUSICAL_SCALES: ReadonlyArray<ReadonlyArray<number>> = [
  [0, 2, 4, 5, 7, 9, 11], // 0: major
  [0, 2, 3, 5, 7, 8, 10], // 1: minor
  [0, 1, 3, 5, 7, 8, 10], // 2: phrygian
  [0, 2, 3, 5, 7, 9, 10], // 3: dorian
  [0, 3, 5, 7, 10],       // 4: minor pentatonic
  [0, 2, 3, 5, 7, 8, 11], // 5: harmonic minor
  [0, 2, 3, 7, 8],        // 6: hirajoshi
];

const MUSICAL_CHORDS: ReadonlyArray<ReadonlyArray<number>> = [
  [0, 4, 7],         // 0: maj
  [0, 3, 7],         // 1: min
  [0, 4, 7, 11],     // 2: maj7
  [0, 3, 7, 10],     // 3: min7
  [0, 3, 7, 10, 14], // 4: min9
  [0, 4, 7, 10],     // 5: dom7
  [0, 3, 6],         // 6: dim
  [0, 5, 7],         // 7: sus4
  [0, 7, 12],        // 8: power
];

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
  hypot: { minArgs: 2, maxArgs: 2, fn: (a, b) => Math.sqrt(a * a + b * b) },
  dot2: { minArgs: 4, maxArgs: 4, fn: (x1, y1, x2, y2) => x1 * x2 + y1 * y2 },
  dot3: { minArgs: 6, maxArgs: 6, fn: (x1, y1, z1, x2, y2, z2) => x1 * x2 + y1 * y2 + z1 * z2 },
  len2: { minArgs: 2, maxArgs: 2, fn: (x, y) => Math.sqrt(x * x + y * y) },
  len3: { minArgs: 3, maxArgs: 3, fn: (x, y, z) => Math.sqrt(x * x + y * y + z * z) },
  dist2: { minArgs: 4, maxArgs: 4, fn: (x1, y1, x2, y2) => { const dx = x2 - x1; const dy = y2 - y1; return Math.sqrt(dx * dx + dy * dy); } },
  dist3: { minArgs: 6, maxArgs: 6, fn: (x1, y1, z1, x2, y2, z2) => { const dx = x2 - x1; const dy = y2 - y1; const dz = z2 - z1; return Math.sqrt(dx * dx + dy * dy + dz * dz); } },
  norm2x: { minArgs: 2, maxArgs: 2, fn: (x, y) => { const l = Math.sqrt(x * x + y * y); return l > 1e-12 ? x / l : 0; } },
  norm2y: { minArgs: 2, maxArgs: 2, fn: (x, y) => { const l = Math.sqrt(x * x + y * y); return l > 1e-12 ? y / l : 0; } },
  norm3x: { minArgs: 3, maxArgs: 3, fn: (x, y, z) => { const l = Math.sqrt(x * x + y * y + z * z); return l > 1e-12 ? x / l : 0; } },
  norm3y: { minArgs: 3, maxArgs: 3, fn: (x, y, z) => { const l = Math.sqrt(x * x + y * y + z * z); return l > 1e-12 ? y / l : 0; } },
  norm3z: { minArgs: 3, maxArgs: 3, fn: (x, y, z) => { const l = Math.sqrt(x * x + y * y + z * z); return l > 1e-12 ? z / l : 0; } },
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
  hash3: { minArgs: 3, maxArgs: 3, fn: hash3 },
  rand: { minArgs: 1, maxArgs: 3, fn: (x, y = 0, seed = 0) => randSeeded(x, y, seed) },
  rand_range: { minArgs: 3, maxArgs: 5, fn: (lo, hi, x, y = 0, seed = 0) => randRange(lo, hi, x, y, seed) },
  noise: { minArgs: 2, maxArgs: 2, fn: valueNoise },
  noise3: { minArgs: 3, maxArgs: 3, fn: valueNoise3 },
  perlin: { minArgs: 2, maxArgs: 2, fn: perlin2 },
  perlin3: { minArgs: 3, maxArgs: 3, fn: perlin3 },
  simplex: { minArgs: 2, maxArgs: 2, fn: simplex2 },
  simplex3: { minArgs: 3, maxArgs: 3, fn: simplex3 },
  fbm: { minArgs: 2, maxArgs: 3, fn: fbm },
  fbm3: { minArgs: 3, maxArgs: 4, fn: fbm3 },
  ridged: { minArgs: 2, maxArgs: 3, fn: ridgedNoise },
  turbulence: { minArgs: 2, maxArgs: 3, fn: turbulenceNoise },
  voronoi: { minArgs: 2, maxArgs: 3, fn: (x, y, jitter = 1) => voronoiEval(x, y, jitter).f1 },
  worley: { minArgs: 2, maxArgs: 3, fn: (x, y, jitter = 1) => voronoiEval(x, y, jitter).f1 },
  voronoi_edge: {
    minArgs: 2,
    maxArgs: 3,
    fn: (x, y, jitter = 1) => {
      const v = voronoiEval(x, y, jitter);
      return v.f2 - v.f1;
    },
  },
  voronoi_id: { minArgs: 2, maxArgs: 3, fn: (x, y, jitter = 1) => voronoiEval(x, y, jitter).id },
  warp_noise: { minArgs: 2, maxArgs: 4, fn: (x, y, s = 1.2, oct = 4) => warpNoise(x, y, s, oct) },
  luma: { minArgs: 1, maxArgs: 3, fn: (a, b, c) => (b === undefined ? a : 0.2126 * a + 0.7152 * b + 0.0722 * (c ?? a)) },
  saturate: {
    minArgs: 1,
    maxArgs: 2,
    fn: (x, drive = 1.5) => {
      const d = Math.max(0.1, drive);
      const n = Math.tanh(d);
      return n > 1e-6 ? Math.tanh(x * d) / n : x;
    },
  },
  limiter: {
    minArgs: 1,
    maxArgs: 2,
    fn: (x, ceil = 0.92) => {
      const c = clamp(ceil, 0.05, 1);
      if (Math.abs(x) <= c) return x;
      return Math.sign(x) * (c + (1 - c) * Math.tanh((Math.abs(x) - c) / Math.max(0.05, 1 - c)));
    },
  },
  // Pure-math acoustic formant & vocal-tract synthesis primitives (Rodet FOF)
  fof: {
    minArgs: 3,
    maxArgs: 4,
    fn: (tau, freq, bw, att = 0.0012) => {
      if (tau < 0 || tau > 0.06) return 0;
      const safeAtt = Math.max(0.00015, att);
      const env = tau < safeAtt ? 0.5 * (1 - Math.cos((Math.PI * tau) / safeAtt)) : 1;
      const decay = Math.exp(-Math.PI * Math.max(20, bw) * tau);
      return env * decay * Math.sin(Math.PI * 2 * Math.max(40, freq) * tau);
    },
  },
  formant_bank: {
    minArgs: 5,
    maxArgs: 12,
    fn: (
      phase,
      f0,
      f1,
      f2,
      f3,
      bw1 = 80,
      bw2 = 110,
      bw3 = 160,
      a1 = 1.0,
      a2 = 0.65,
      a3 = 0.34,
      attScale = 1.0
    ) => {
      const safeF0 = Math.max(45, Math.min(480, f0));
      const invF0 = 1 / safeF0;
      const p = phase - Math.floor(phase);
      const b1 = Math.PI * Math.max(30, bw1);
      const b2 = Math.PI * Math.max(40, bw2);
      const b3 = Math.PI * Math.max(50, bw3);
      const f1Safe = Math.max(120, f1);
      const f2Safe = Math.max(400, f2);
      const f3Safe = Math.max(1000, f3);
      // Higher vocal-tract formants scaled anatomically with F3
      const f4 = Math.max(3100, Math.min(4100, f3Safe * 1.36));
      const f5 = Math.max(4100, Math.min(5200, f3Safe * 1.74));
      const b4 = Math.PI * 300;
      const b5 = Math.PI * 440;
      const w1 = Math.PI * 2 * f1Safe;
      const w2 = Math.PI * 2 * f2Safe;
      const w3 = Math.PI * 2 * f3Safe;
      const w4 = Math.PI * 2 * f4;
      const w5 = Math.PI * 2 * f5;
      // Soft glottal excitation skirts prevent buzzy impulse clicking on each pitch cycle
      const attDur = Math.max(0.0007, Math.min(0.0045, 0.00165 * Math.max(0.45, attScale)));
      const attDurF1 = attDur * 1.35;
      // Gentle natural spectral tilt (-4 dB/oct above F1) keeps vowels warm & intelligible instead of screechy
      const tilt2 = Math.pow(Math.max(1, f2Safe / Math.max(320, f1Safe)), -0.32);
      const tilt3 = Math.pow(Math.max(1, f3Safe / Math.max(320, f1Safe)), -0.44);
      const g1 = a1;
      const g2 = a2 * tilt2 * 1.12;
      const g3 = a3 * tilt3 * 1.05;
      // Alternating/staggered onset phases emulate cascade vocal-tract coupling and reduce spikiness
      const invF0p = p * invF0;
      let d1 = Math.exp(-b1 * invF0p);
      let d2 = Math.exp(-b2 * invF0p);
      let d3 = Math.exp(-b3 * invF0p);
      let d4 = Math.exp(-b4 * invF0p);
      let d5 = d4 > 0.001 ? Math.exp(-b5 * invF0p) : 0;
      const e1 = Math.exp(-b1 * invF0);
      const e2 = Math.exp(-b2 * invF0);
      const e3 = Math.exp(-b3 * invF0);
      const e4 = d4 > 0.001 ? Math.exp(-b4 * invF0) : 0;
      const e5 = d5 > 0.001 ? Math.exp(-b5 * invF0) : 0;

      // Exact phasor recurrence for k = 0..4 replaces ~20 Math.sin calls/sample with multiplies
      const ph1 = w1 * invF0p;
      const ph2 = w2 * invF0p + 0.55;
      const ph3 = w3 * invF0p + 1.25;
      const st1 = w1 * invF0;
      const st2 = w2 * invF0;
      const st3 = w3 * invF0;
      let s1 = Math.sin(ph1), c1 = Math.cos(ph1);
      const ss1 = Math.sin(st1), cs1 = Math.cos(st1);
      let s2 = Math.sin(ph2), c2 = Math.cos(ph2);
      const ss2 = Math.sin(st2), cs2 = Math.cos(st2);
      let s3 = Math.sin(ph3), c3 = Math.cos(ph3);
      const ss3 = Math.sin(st3), cs3 = Math.cos(st3);

      let acc = 0;
      let tau = invF0p;
      for (let k = 0; k < 5; k++) {
        if (tau > 0.048 || (k > 0 && d1 < 0.004 && d2 < 0.004 && d3 < 0.004)) break;
        const tailFade = tau > 0.036 ? 1 - (tau - 0.036) / 0.012 : 1;
        const attLo = tau < attDurF1 ? 0.5 * (1 - Math.cos((Math.PI * tau) / attDurF1)) : 1;
        const low = g1 * attLo * d1 * s1;
        let hi = g2 * d2 * s2 + g3 * d3 * s3;
        if (d4 > 0.001) {
          hi += 0.052 * d4 * Math.sin(w4 * tau + 2.0);
          if (d5 > 0.001) {
            hi += 0.018 * d5 * Math.sin(w5 * tau + 2.7);
          }
        }
        const attHi = tau < attDur ? 0.5 * (1 - Math.cos((Math.PI * tau) / attDur)) : 1;
        acc += tailFade * (low + attHi * hi);
        d1 *= e1; d2 *= e2; d3 *= e3; d4 *= e4; d5 *= e5;
        let ns = s1 * cs1 + c1 * ss1; c1 = c1 * cs1 - s1 * ss1; s1 = ns;
        ns = s2 * cs2 + c2 * ss2; c2 = c2 * cs2 - s2 * ss2; s2 = ns;
        ns = s3 * cs3 + c3 * ss3; c3 = c3 * cs3 - s3 * ss3; s3 = ns;
        tau += invF0;
      }
      // Smooth LF-inspired chest fundamental via exact double/triple-angle identities
      const ang = Math.PI * 2 * p;
      const sa = Math.sin(ang);
      const ca = Math.cos(ang);
      const s2a = 2 * sa * ca;
      const c2a = ca * ca - sa * sa;
      const s3a = s2a * ca + c2a * sa;
      const c3a = c2a * ca - s2a * sa;
      const chest =
        0.24 * sa +
        0.055 * (s2a * 0.9004471023526769 - c2a * 0.43496553411123023) -
        0.01 * (s3a * 0.6599831458849821 - c3a * 0.7512804051402927);
      return (acc * 0.44 + chest) * 0.82;
    },
  },
  band_noise: {
    minArgs: 2,
    maxArgs: 3,
    fn: (t, freq, bw = 900) => {
      // Rice quadrature band-limited white noise (zero periodic FM buzz, shared lattice I/Q for speed)
      const f = Math.max(120, Math.min(10000, freq));
      const b = Math.max(80, Math.min(6000, bw));
      const x = t * Math.max(140, b * 0.96);
      const i = Math.floor(x);
      const fr = x - i;
      const u = fr * fr * (3 - 2 * fr);
      const k0 = Math.imul(i, 374761393);
      const k1 = (k0 + 374761393) | 0;
      const ai = whiteNoiseInt(k0 + 0x3c6ef372);
      const bi = whiteNoiseInt(k1 + 0x3c6ef372);
      const aq = whiteNoiseInt(k0 + 0x6a09e667);
      const bq = whiteNoiseInt(k1 + 0x6a09e667);
      const nI = ai + (bi - ai) * u;
      const nQ = aq + (bq - aq) * u;
      const ang = (Math.PI * 2) * f * t;
      return (nI * Math.cos(ang) - nQ * Math.sin(ang)) * 0.48;
    },
  },
  // Live A/V audio visualization scope primitives (backed by GPU audio textures & CPU scope sampler)
  audio_env_max: { minArgs: 1, maxArgs: 1, fn: () => 0 },
  audio_env_min: { minArgs: 1, maxArgs: 1, fn: () => 0 },
  audio_dry_max: { minArgs: 1, maxArgs: 1, fn: () => 0 },
  audio_dry_min: { minArgs: 1, maxArgs: 1, fn: () => 0 },
  audio_wave: { minArgs: 1, maxArgs: 1, fn: () => 0 },
  audio_wave_dry: { minArgs: 1, maxArgs: 1, fn: () => 0 },
  audio_fft: { minArgs: 1, maxArgs: 1, fn: () => 0 },
  audio_fft_dry: { minArgs: 1, maxArgs: 1, fn: () => 0 },
  audio_stft: { minArgs: 2, maxArgs: 2, fn: () => 0 },
  audio_view: { minArgs: 2, maxArgs: 3, fn: () => 0 },
  // 3D SDF & domain primitives
  sd_sphere: { minArgs: 4, maxArgs: 4, fn: (x, y, z, r) => Math.sqrt(x * x + y * y + z * z) - r },
  sd_box: {
    minArgs: 6,
    maxArgs: 6,
    fn: (x, y, z, bx, by, bz) => {
      const qx = Math.abs(x) - bx;
      const qy = Math.abs(y) - by;
      const qz = Math.abs(z) - bz;
      const ox = qx > 0 ? qx : 0;
      const oy = qy > 0 ? qy : 0;
      const oz = qz > 0 ? qz : 0;
      return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0);
    },
  },
  sd_round_box: {
    minArgs: 7,
    maxArgs: 7,
    fn: (x, y, z, bx, by, bz, r) => {
      const qx = Math.abs(x) - bx;
      const qy = Math.abs(y) - by;
      const qz = Math.abs(z) - bz;
      const ox = qx > 0 ? qx : 0;
      const oy = qy > 0 ? qy : 0;
      const oz = qz > 0 ? qz : 0;
      return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
    },
  },
  sd_torus: {
    minArgs: 5,
    maxArgs: 5,
    fn: (x, y, z, maj, min) => {
      const qx = Math.sqrt(x * x + z * z) - maj;
      return Math.sqrt(qx * qx + y * y) - min;
    },
  },
  sd_cylinder: {
    minArgs: 5,
    maxArgs: 5,
    fn: (x, y, z, r, h) => {
      const dx = Math.sqrt(x * x + z * z) - r;
      const dy = Math.abs(y) - h;
      const ox = dx > 0 ? dx : 0;
      const oy = dy > 0 ? dy : 0;
      return Math.min(Math.max(dx, dy), 0) + Math.sqrt(ox * ox + oy * oy);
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
      const dy = qy - s + k;
      const dz = qz - k;
      return Math.sqrt(qx * qx + dy * dy + dz * dz);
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
      const dx = pax - bax * h;
      const dy = pay - bay * h;
      const dz = paz - baz * h;
      return Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
    },
  },
  sd_plane: {
    minArgs: 7,
    maxArgs: 7,
    fn: (px, py, pz, nx, ny, nz, h) => {
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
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
  remap: {
    minArgs: 3,
    maxArgs: 5,
    fn: (x, inMin, inMax, outMin = 0, outMax = 1) => {
      const span = inMax - inMin;
      const t = Math.abs(span) < 1e-9 ? 0 : (x - inMin) / span;
      return outMin + (outMax - outMin) * t;
    },
  },
  fresnel: { minArgs: 1, maxArgs: 2, fn: (cosTheta, f0 = 0.04) => fresnelSchlick(cosTheta, f0) },
  caustics: { minArgs: 3, maxArgs: 4, fn: (x, y, t, scale = 2.0) => causticsField(x, y, t, scale) },
  curve_audio: {
    minArgs: 2,
    maxArgs: 3,
    fn: (x, y, pan = 0) => {
      const p = clamp(pan, -1, 1) * 0.5 + 0.5;
      return clamp(x * (1 - p) + y * p, -1, 1);
    },
  },
  // Richer synthesis & musical arrangement primitives
  acid_saw: {
    minArgs: 1,
    maxArgs: 3,
    fn: (phase, cutoff = 0.45, res = 0.65) => {
      const p = fract(phase / (Math.PI * 2));
      const base = 2 * p - 1;
      const c = clamp(cutoff, 0.05, 1.0);
      const q = clamp(res, 0, 1.0);
      // Resonant ringing harmonic peak shaped by filter cutoff & Q
      const harm = 1 + c * 11;
      const ring = Math.sin(Math.PI * 2 * p * harm) * Math.exp(-p * (3.2 - q * 1.9)) * q * 0.95;
      return Math.tanh((base * (0.45 + c * 0.65) + ring) * (1.2 + q * 0.8));
    },
  },
  karplus: {
    minArgs: 2,
    maxArgs: 4,
    fn: (tau, freq, damping = 0.55, brightness = 0.7) => {
      if (tau < 0 || tau > 4.0) return 0;
      const f = Math.max(30, Math.min(4000, freq));
      const d = clamp(damping, 0.05, 1.0);
      const b = clamp(brightness, 0.05, 1.0);
      // Deterministic physical plucked string harmonic stack (faster high-harmonic damping)
      const atk = 1 - Math.exp(-tau * 900);
      let acc = 0;
      for (let h = 1; h <= 6; h++) {
        const stretch = 1 + 0.00045 * h * h;
        const decay = Math.exp(-tau * (1.2 + d * 3.8 + h * (1.1 + (1 - b) * 2.6)));
        const amp = Math.pow(h, -(1.15 - b * 0.42));
        acc += Math.sin(Math.PI * 2 * f * h * stretch * tau + h * 0.37) * decay * amp;
      }
      // Subtle pick transient burst at attack
      const pick = Math.exp(-tau * 220) * whiteNoiseInt(Math.floor(tau * 18000)) * 0.28 * b;
      return (acc * 0.42 + pick) * atk;
    },
  },
  section_at: {
    minArgs: 2,
    maxArgs: 3,
    fn: (t, bpm, barsPerSection = 4) => {
      const safeBpm = Math.max(30, Math.min(300, bpm));
      const barSec = (60 / safeBpm) * 4;
      const len = Math.max(1, barsPerSection) * barSec;
      return Math.floor(Math.max(0, t) / len);
    },
  },
  scale_note: {
    minArgs: 2,
    maxArgs: 3,
    fn: (scaleIdx, degree, rootMidi = 60) => {
      const sc = MUSICAL_SCALES[Math.abs(Math.round(scaleIdx)) % MUSICAL_SCALES.length];
      const d = Math.round(degree);
      const oct = Math.floor(d / sc.length);
      const step = ((d % sc.length) + sc.length) % sc.length;
      return rootMidi + oct * 12 + sc[step];
    },
  },
  chord_hz: {
    minArgs: 2,
    maxArgs: 3,
    fn: (chordIdx, voiceIdx, rootMidi = 60) => {
      const ch = MUSICAL_CHORDS[Math.abs(Math.round(chordIdx)) % MUSICAL_CHORDS.length];
      const v = Math.floor(voiceIdx);
      const oct = Math.floor(v / ch.length);
      const step = ((v % ch.length) + ch.length) % ch.length;
      const midi = rootMidi + oct * 12 + ch[step];
      return 440 * Math.pow(2, (clamp(midi, -24, 148) - 69) / 12);
    },
  },
  sample_audio: { minArgs: 1, maxArgs: 3, fn: () => 0 },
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
  vec4: { arity: [4], domain: 'vector' },
  spectrum: { arity: [1], domain: 'field' },
  thin_film: { arity: [2, 3], domain: 'field' },
  polar: { arity: [2], domain: 'curve' },
  stroke: { arity: [3, 6, 7], domain: 'curve' },
  stereo: { arity: [2], domain: 'vector' },
  pan: { arity: [2], domain: 'vector' },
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
  { name: 'noise3', signature: 'noise3(x, y, z)', category: 'Noise', description: 'Smooth 3D value noise in [0, 1].' },
  { name: 'perlin', signature: 'perlin(x, y)', category: 'Noise', description: '2D gradient Perlin noise in [-1, 1].' },
  { name: 'perlin3', signature: 'perlin3(x, y, z)', category: 'Noise', description: '3D gradient Perlin noise in [-1, 1].' },
  { name: 'simplex', signature: 'simplex(x, y)', category: 'Noise', description: '2D simplex noise in [-1, 1].' },
  { name: 'simplex3', signature: 'simplex3(x, y, z)', category: 'Noise', description: '3D simplex noise in [-1, 1].' },
  { name: 'fbm', signature: 'fbm(x, y, octaves?)', category: 'Noise', description: '2D Fractal Brownian Motion in [0, 1].' },
  { name: 'fbm3', signature: 'fbm3(x, y, z, octaves?)', category: 'Noise', description: '3D Fractal Brownian Motion in [0, 1].' },
  { name: 'ridged', signature: 'ridged(x, y, octaves?)', category: 'Noise', description: 'Ridged multifractal noise in [0, 1] for mountains, veins, and lightning.' },
  { name: 'turbulence', signature: 'turbulence(x, y, octaves?)', category: 'Noise', description: 'Absolute-value turbulent fBM in [0, 1] for fire, smoke, and marble.' },
  { name: 'warp_noise', signature: 'warp_noise(x, y, strength?, octaves?)', category: 'Noise', description: 'Domain-warped fBM noise in [0, 1].' },
  { name: 'voronoi', signature: 'voronoi(x, y, jitter?)', category: 'Noise', description: '2D Voronoi / Worley cellular F1 distance.' },
  { name: 'worley', signature: 'worley(x, y, jitter?)', category: 'Noise', description: 'Alias for voronoi(x, y, jitter?) cellular distance.' },
  { name: 'voronoi_edge', signature: 'voronoi_edge(x, y, jitter?)', category: 'Noise', description: '2D Voronoi F2 − F1 edge distance (0 on cell borders).' },
  { name: 'voronoi_id', signature: 'voronoi_id(x, y, jitter?)', category: 'Noise', description: 'Deterministic per-cell Voronoi ID hash in [0, 1].' },
  { name: 'hash', signature: 'hash(x, y?)', category: 'Noise', description: 'Deterministic 1D/2D pseudo-random hash in [0, 1].' },
  { name: 'hash3', signature: 'hash3(x, y, z)', category: 'Noise', description: 'Deterministic 3D pseudo-random hash in [0, 1].' },
  { name: 'rand', signature: 'rand(x, y?, seed?)', category: 'Noise', description: 'Seeded deterministic random value in [0, 1].' },
  { name: 'rand_range', signature: 'rand_range(lo, hi, x, y?, seed?)', category: 'Noise', description: 'Seeded deterministic random value mapped to [lo, hi].' },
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
  // Post-processing, masks, convolution kernels, array math, ASCII masks & audio DSP
  { name: 'convolve', signature: 'convolve(src, kernel, edge?)', category: 'Post', description: 'Convolve a visual buffer with a 1D (auto-separable) or 2D kernel. Edge: "clamp", "wrap", "mirror", or "zero".' },
  { name: 'convolve_x', signature: 'convolve_x(src, k1d, edge?)', category: 'Post', description: 'Horizontal 1D convolution pass.' },
  { name: 'convolve_y', signature: 'convolve_y(src, k1d, edge?)', category: 'Post', description: 'Vertical 1D convolution pass.' },
  { name: 'convolve_luma', signature: 'convolve_luma(src, kernel, edge?)', category: 'Post', description: 'Convolve luminance channel of src with a 1D/2D kernel (ideal for Sobel/Laplacian edge masks).' },
  { name: 'blur', signature: 'blur(src, radius, sigma?)', category: 'Post', description: 'Fast separable Gaussian blur pass (radius 1..12, texture-backed on GPU).' },
  { name: 'motion_blur', signature: 'motion_blur(src, length, angle)', category: 'Post', description: 'Directional motion blur along angle (radians, length up to 21).' },
  { name: 'dilate', signature: 'dilate(src, radius?)', category: 'Post', description: 'Morphological maximum dilation (separable H+V on GPU, radius 1..8).' },
  { name: 'erode', signature: 'erode(src, radius?)', category: 'Post', description: 'Morphological minimum erosion (separable H+V on GPU, radius 1..8).' },
  { name: 'median', signature: 'median(src, radius?)', category: 'Post', description: 'Edge-preserving median denoise filter (3×3 for radius=1, 5×5 for radius=2).' },
  { name: 'bilateral', signature: 'bilateral(src, radius?, sigmaSpace?, sigmaColor?)', category: 'Post', description: 'Edge-preserving bilateral smoothing filter.' },
  { name: 'chroma_ab', signature: 'chroma_ab(src, amount?, angle?)', category: 'Post', description: 'Directional RGB chromatic aberration (amount relative to min dimension).' },
  { name: 'dither', signature: 'dither(src, levels?, strength?)', category: 'Post', description: 'Ordered 4×4 Bayer dithering quantization.' },
  { name: 'blue_dither', signature: 'blue_dither(src, levels?, strength?)', category: 'Post', description: 'High-frequency interleaved-gradient blue-noise dithering.' },
  { name: 'grad_map', signature: 'grad_map(src, c0, c1, c2?, c3?)', category: 'Post', description: 'Smooth 2–4 stop luminance colour-grading lookup table (alias: lut).' },
  { name: 'lut', signature: 'lut(src, c0, c1, c2?, c3?)', category: 'Post', description: 'Alias for grad_map multi-stop colour-grading lookup.' },
  { name: 'fof', signature: 'fof(tau, freq, bw, att?)', category: 'Synthesis', description: 'Single damped FOF formant wavelet with soft glottal attack skirt.' },
  { name: 'formant_bank', signature: 'formant_bank(phase, f0, f1, f2, f3, bw1?, bw2?, bw3?, a1?, a2?, a3?, attScale?)', category: 'Synthesis', description: 'Pitch-synchronous 5-formant vocal-tract synthesizer (Rodet FOF) with LF-like chest pulse.' },
  { name: 'band_noise', signature: 'band_noise(t, freq, bw?)', category: 'Synthesis', description: 'Stateless band-limited acoustic noise for aspiration and fricatives.' },
  { name: 'audio_env_max', signature: 'audio_env_max(u)', category: 'Synthesis', description: 'A/V full-timeline wet waveform upper envelope at normalized time u in [0, 1].' },
  { name: 'audio_env_min', signature: 'audio_env_min(u)', category: 'Synthesis', description: 'A/V full-timeline wet waveform lower envelope at normalized time u in [0, 1].' },
  { name: 'audio_dry_max', signature: 'audio_dry_max(u)', category: 'Synthesis', description: 'A/V full-timeline dry (pre-post) upper envelope at normalized time u in [0, 1].' },
  { name: 'audio_dry_min', signature: 'audio_dry_min(u)', category: 'Synthesis', description: 'A/V full-timeline dry (pre-post) lower envelope at normalized time u in [0, 1].' },
  { name: 'audio_wave', signature: 'audio_wave(u)', category: 'Synthesis', description: 'A/V live wet oscilloscope sample at playhead window position u in [0, 1].' },
  { name: 'audio_wave_dry', signature: 'audio_wave_dry(u)', category: 'Synthesis', description: 'A/V live dry oscilloscope sample at playhead window position u in [0, 1].' },
  { name: 'audio_fft', signature: 'audio_fft(u)', category: 'Synthesis', description: 'A/V live wet log-frequency FFT magnitude [0, 1] at u in [0, 1].' },
  { name: 'audio_fft_dry', signature: 'audio_fft_dry(u)', category: 'Synthesis', description: 'A/V live dry log-frequency FFT magnitude [0, 1] at u in [0, 1].' },
  { name: 'audio_stft', signature: 'audio_stft(u, v)', category: 'Synthesis', description: 'A/V full-timeline STFT spectrogram magnitude [0, 1] at time u, log-freq v.' },
  { name: 'audio_view', signature: 'audio_view(u, v, style?)', category: 'Output', description: 'Renders the signature audio-only visual inside an A/V program. style: 0=waveform, 1=STFT spectrogram, 2=split wave+STFT.' },
  { name: 'edge_mag', signature: 'edge_mag(src)', category: 'Post', description: 'Sobel edge gradient magnitude in [0, 1+].' },
  { name: 'luma', signature: 'luma(r, g, b) | luma(src)', category: 'Post', description: 'Rec.709 perceived luminance.' },
  { name: 'ascii_mask', signature: 'ascii_mask(ramp, value, size?, invert?)', category: 'Post', description: 'Procedural ASCII glyph coverage mask ("dense", "blocks", "minimal", "edges", "dots", or custom string). size in (0, 1) scales relative to min(W, H); size >= 1 is literal pixels (2..256).' },
  { name: 'ascii_mask_at', signature: 'ascii_mask_at(ramp, value, size, u, v, invert?)', category: 'Post', description: 'Coordinate-sampled procedural ASCII glyph mask. size in (0, 1) scales relative to min(W, H); size >= 1 is literal pixels (2..256).' },
  { name: 'k_box', signature: 'k_box(size)', category: 'Post', description: 'Normalized size×size box blur kernel.' },
  { name: 'k_gauss', signature: 'k_gauss(radius, sigma?)', category: 'Post', description: 'Normalized 1D separable Gaussian kernel.' },
  { name: 'k_gauss2d', signature: 'k_gauss2d(radius, sigma?)', category: 'Post', description: 'Normalized 2D Gaussian kernel.' },
  { name: 'k_motion', signature: 'k_motion(length, angle)', category: 'Post', description: 'Normalized directional motion blur kernel.' },
  { name: 'k_sobel_x', signature: 'k_sobel_x()', category: 'Post', description: '3×3 horizontal Sobel gradient kernel.' },
  { name: 'k_sobel_y', signature: 'k_sobel_y()', category: 'Post', description: '3×3 vertical Sobel gradient kernel.' },
  { name: 'k_laplacian', signature: 'k_laplacian()', category: 'Post', description: '3×3 isotropic Laplacian edge kernel.' },
  { name: 'k_sharpen', signature: 'k_sharpen(amount?)', category: 'Post', description: '3×3 unsharp-style sharpening kernel.' },
  { name: 'k_emboss', signature: 'k_emboss()', category: 'Post', description: '3×3 directional emboss kernel.' },
  { name: 'norm', signature: 'norm(arr)', category: 'Post', description: 'Normalize 1D/2D array by sum (or sum of absolutes if zero-sum).' },
  { name: 'sum', signature: 'sum(arr)', category: 'Post', description: 'Sum of all elements in a 1D or 2D array.' },
  { name: 'mean', signature: 'mean(arr)', category: 'Post', description: 'Mean value of a 1D or 2D array.' },
  { name: 'dot', signature: 'dot(a, b)', category: 'Post', description: 'Dot product of two fixed-shape arrays.' },
  { name: 'min_val', signature: 'min_val(arr)', category: 'Post', description: 'Minimum element value in a 1D or 2D array.' },
  { name: 'max_val', signature: 'max_val(arr)', category: 'Post', description: 'Maximum element value in a 1D or 2D array.' },
  { name: 'transpose', signature: 'transpose(mat)', category: 'Post', description: 'Transpose a 1D or 2D array.' },
  { name: 'outer', signature: 'outer(a, b)', category: 'Post', description: 'Outer product creating a 2D kernel from two 1D arrays.' },
  { name: 'flatten', signature: 'flatten(arr)', category: 'Post', description: 'Flatten a 2D array into a 1D row-major array.' },
  { name: 'rows', signature: 'rows(arr)', category: 'Post', description: 'Row count of a 1D/2D array.' },
  { name: 'cols', signature: 'cols(arr)', category: 'Post', description: 'Column count of a 1D/2D array.' },
  { name: 'len', signature: 'len(arr)', category: 'Post', description: 'Total element count of a 1D/2D array.' },
  { name: 'convolve_audio', signature: 'convolve_audio(sig, kernel)', category: 'Post', description: '1D FIR audio convolution filter.' },
  { name: 'lowpass', signature: 'lowpass(sig, cutoffHz)', category: 'Post', description: 'One-pole low-pass audio post filter.' },
  { name: 'highpass', signature: 'highpass(sig, cutoffHz)', category: 'Post', description: 'One-pole high-pass audio post filter.' },
  { name: 'bandpass', signature: 'bandpass(sig, centerHz, q?)', category: 'Post', description: 'Resonant band-pass audio post filter.' },
  { name: 'delay_echo', signature: 'delay_echo(sig, delaySec, feedback, mix?)', category: 'Post', description: 'Feedback delay/echo audio post effect.' },
  { name: 'delay_wrap', signature: 'delay_wrap(sig, delaySec, feedback?, mix?)', category: 'Post', description: 'Loop-wrapped circular feedback delay for seamless loops.' },
  { name: 'delay_sync', signature: 'delay_sync(sig, division, bpm?, feedback?, mix?, wrap?)', category: 'Post', description: 'Tempo-synced delay ("1/4", "1/8d", "1/8t", "1/16") with optional wrap.' },
  { name: 'ping_pong', signature: 'ping_pong(sig, delaySec, feedback?, mix?, wrap?)', category: 'Post', description: 'True stereo L/R bouncing feedback delay.' },
  { name: 'reverb', signature: 'reverb(sig, roomSize?, damping?, mix?, wrap?)', category: 'Post', description: 'Algorithmic stereo reverb (4 damped combs + 2 allpasses).' },
  { name: 'chorus', signature: 'chorus(sig, rateHz?, depthMs?, mix?)', category: 'Post', description: 'Lush modulated stereo chorus effect.' },
  { name: 'flanger', signature: 'flanger(sig, rateHz?, depthMs?, feedback?, mix?)', category: 'Post', description: 'Short modulated comb flanger.' },
  { name: 'phaser', signature: 'phaser(sig, rateHz?, feedback?, mix?)', category: 'Post', description: '4-stage LFO-swept allpass phaser.' },
  { name: 'sidechain', signature: 'sidechain(sig, bpm?, depth?, releaseMs?)', category: 'Post', description: 'Tempo-synced rhythmic sidechain ducking compressor.' },
  { name: 'stereo_width', signature: 'stereo_width(sig, width?)', category: 'Post', description: 'Mid/Side stereo widener (0=mono, 1=normal, >1=wide).' },
  { name: 'ladder_lp', signature: 'ladder_lp(sig, cutoffHz?, resonance?, modHz?, modDepth?)', category: 'Post', description: '4-pole resonant 303/ladder lowpass filter with LFO modulation.' },
  { name: 'svf_lp', signature: 'svf_lp(sig, cutoffHz?, q?, modHz?, modDepth?)', category: 'Post', description: 'Resonant state-variable lowpass filter with optional cutoff sweep.' },
  { name: 'seam_crossfade', signature: 'seam_crossfade(sig, fadeMs?)', category: 'Post', description: 'Equal-power loop-seam crossfade for click-free loops.' },
  { name: 'saturate', signature: 'saturate(sig, drive?)', category: 'Post', description: 'Normalized tanh harmonic saturation waveshaper.' },
  { name: 'limiter', signature: 'limiter(sig, ceiling?)', category: 'Post', description: 'Soft-knee peak limiter.' },
  { name: 'stereo', signature: 'stereo(left, right)', category: 'Output', description: 'Emit true stereo L/R audio sample pair.' },
  { name: 'pan', signature: 'pan(sig, pos)', category: 'Synthesis', description: 'Equal-power stereo panner (-1 = left, 0 = center, +1 = right).' },
  { name: 'acid_saw', signature: 'acid_saw(phase, cutoff?, res?)', category: 'Synthesis', description: 'Resonant 303/ladder-flavored sawtooth oscillator.' },
  { name: 'karplus', signature: 'karplus(tau, freq, damping?, brightness?)', category: 'Synthesis', description: 'Deterministic Karplus-Strong plucked string synthesizer.' },
  { name: 'scale_note', signature: 'scale_note(scale, degree, rootMidi?)', category: 'Synthesis', description: 'MIDI note from scale index (0=maj,1=min,2=phrygian,3=dorian,4=pent,5=harmMin,6=hirajoshi).' },
  { name: 'chord_hz', signature: 'chord_hz(chord, voiceIdx, rootMidi?)', category: 'Synthesis', description: 'Frequency (Hz) for chord voicing (0=maj,1=min,2=maj7,3=min7,4=min9,5=dom7,6=dim,7=sus4,8=power).' },
  { name: 'section_at', signature: 'section_at(t, bpm, barsPerSection?)', category: 'Synthesis', description: 'Current integer arrangement section index for multi-bar songs.' },
  { name: 'sample_audio', signature: 'sample_audio(t, pitch?, loop?)', category: 'Synthesis', description: 'Sample loaded WAV/MP3 audio track with pitch shift & optional loop.' },
  // Optics & physical transport
  { name: 'spectrum', signature: 'spectrum(nm)', category: 'Palette', description: 'Visible wavelength [380..780 nm] to RGB spectral color.' },
  { name: 'thin_film', signature: 'thin_film(thicknessNm, cosTheta, ior?)', category: 'Palette', description: 'Optical thin-film interference RGB color (soap bubbles, oil slicks).' },
  { name: 'fresnel', signature: 'fresnel(cosTheta, f0?)', category: 'Shaping', description: 'Schlick Fresnel reflectance approximation.' },
  { name: 'caustics', signature: 'caustics(x, y, t, scale?)', category: 'Noise', description: 'Multi-wave refractive caustics shimmer field in [0, 1].' },
  { name: 'dispersion', signature: 'dispersion(src, amount?, angle?)', category: 'Post', description: '5-band spectral prism dispersion weighted by spectrum(nm).' },
  { name: 'refract_post', signature: 'refract_post(src, height, strength?)', category: 'Post', description: 'Refracts src along the luminance gradient of height.' },
  { name: 'bokeh', signature: 'bokeh(src, radius?, blades?)', category: 'Post', description: 'Polygonal aperture bokeh blur (default 6-blade hexagon).' },
  { name: 'halftone_cmyk', signature: 'halftone_cmyk(src, cell?, angle?)', category: 'Post', description: 'Rotated 4-screen CMYK halftone print raster.' },
  // Autodiff & vector calculus (compile-time expanded)
  { name: 'deriv', signature: 'deriv(expr, var)', category: 'Algebra', description: 'Exact symbolic derivative d(expr)/d(var) with finite-difference fallback for noise.' },
  { name: 'ddx', signature: 'ddx(expr)', category: 'Algebra', description: 'Partial derivative of expr with respect to x.' },
  { name: 'ddy', signature: 'ddy(expr)', category: 'Algebra', description: 'Partial derivative of expr with respect to y.' },
  { name: 'grad', signature: 'grad(expr, v1?, v2?, v3?)', category: 'Vector', description: 'Analytical gradient vector vec2(df/dx, df/dy) or vec3(...).' },
  { name: 'div', signature: 'div(fx, fy, fz?)', category: 'Vector', description: 'Divergence d(fx)/dx + d(fy)/dy (+ d(fz)/dz).' },
  { name: 'curl', signature: 'curl(expr)', category: 'Vector', description: 'Divergence-free 2D curl-noise flow vector vec2(df/dy, -df/dx).' },
  { name: 'lap', signature: 'lap(expr)', category: 'Algebra', description: '2D Laplacian d²f/dx² + d²f/dy².' },
  { name: 'remap', signature: 'remap(x, inMin, inMax, outMin?, outMax?)', category: 'Shaping', description: 'Linearly remap x from [inMin, inMax] to [outMin, outMax].' },
  { name: 'vec4', signature: 'vec4(x, y, z, w)', category: 'Vector', description: '4D vector constructor with full .xyzw/.rgba swizzling.' },
  // Cross-domain audio/geometry & history
  { name: 'sonify', signature: 'sonify(src, row?)', category: 'Synthesis', description: 'Sample horizontal luminance scanline of a visual buffer into [-1, 1] audio.' },
  { name: 'sonify_col', signature: 'sonify_col(src, col?)', category: 'Synthesis', description: 'Sample vertical luminance scanline into [-1, 1] audio.' },
  { name: 'wavetable', signature: 'wavetable(src, phase, row?)', category: 'Synthesis', description: 'Oscillate across a visual scanline row as a looping wavetable.' },
  { name: 'curve_audio', signature: 'curve_audio(x, y, pan?)', category: 'Synthesis', description: 'Cross-mix 2D curve coordinates into bounded audio signal.' },
  { name: 'history', signature: 'history(k, x?, y?)', category: 'Output', description: 'Read k frames ago (1..16) from the temporal ring buffer.' },
  { name: 'history_uv', signature: 'history_uv(k, u?, v?)', category: 'Output', description: 'Read k frames ago at normalized UV coordinates.' },
  { name: 'optical_flow', signature: 'optical_flow(u, v)', category: 'Vector', description: 'Local motion vector estimated between current frame and history(1).' },
  { name: 'flow_warp', signature: 'flow_warp(u, v, strength?)', category: 'Output', description: 'Warp previous frame along estimated optical flow.' },
  // Tracker / micro-score patterns
  { name: 'pat', signature: 'pat(pattern, t?, bpm?, decay?)', category: 'Synthesis', description: 'TidalCycles-lite decaying trigger envelope (shorthand: pat "x . o x").' },
  { name: 'pat_gate', signature: 'pat_gate(pattern, t?, bpm?)', category: 'Synthesis', description: 'Step gate (0/1) compiled from inline pattern string.' },
  { name: 'pat_note', signature: 'pat_note(pattern, t?, bpm?)', category: 'Synthesis', description: 'Pitch in Hz from musical note tokens (e.g. "c3 e3 [g3 b3]").' },
  { name: 'pat_vel', signature: 'pat_vel(pattern, t?, bpm?)', category: 'Synthesis', description: 'Step velocity [0, 1] from inline pattern string.' },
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
