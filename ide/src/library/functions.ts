import { FbmslVariant } from '@languages/core/types';

export type FunctionCategory =
  | 'Algebraic'
  | 'Trigonometric'
  | 'Exponential & Log'
  | 'Spatial & Geometric'
  | 'Colour Space'
  | 'Image Processing'
  | 'Temporal & Animation'
  | 'Signal Processing';

export interface LibraryFunctionEntry {
  name: string;
  category: FunctionCategory;
  source: 'built-in' | 'plugin';
  pluginModule?: string;
  signature: string;
  arguments: string;
  returnType: string;
  description: string;
  constraints?: string;
  exampleMsls: string;
  exampleMslc: string;
}

export class FunctionLibraryRegistry {
  private readonly entries = new Map<string, LibraryFunctionEntry>();

  register(entry: LibraryFunctionEntry): void {
    this.entries.set(`${entry.source}:${entry.name}`, entry);
  }

  list(): LibraryFunctionEntry[] {
    return Array.from(this.entries.values());
  }

  listByCategory(category: FunctionCategory): LibraryFunctionEntry[] {
    return this.list().filter((e) => e.category === category);
  }

  categories(): FunctionCategory[] {
    const order: FunctionCategory[] = [
      'Algebraic',
      'Trigonometric',
      'Exponential & Log',
      'Spatial & Geometric',
      'Colour Space',
      'Image Processing',
      'Temporal & Animation',
      'Signal Processing',
    ];
    return order.filter((c) => this.list().some((e) => e.category === c));
  }

  formatInsertion(entry: LibraryFunctionEntry, variant: FbmslVariant): string {
    return variant === 'msls' ? entry.exampleMsls : entry.exampleMslc;
  }
}

export const defaultFunctionLibrary = new FunctionLibraryRegistry();

const BUILTIN_ENTRIES: LibraryFunctionEntry[] = [
  // Algebraic
  {
    name: 'abs',
    category: 'Algebraic',
    source: 'built-in',
    signature: 'abs(x)',
    arguments: 'x: scalar',
    returnType: 'scalar',
    description: 'Absolute magnitude |x|.',
    exampleMsls: 'abs(x)',
    exampleMslc: 'abs(x)',
  },
  {
    name: 'clamp',
    category: 'Algebraic',
    source: 'built-in',
    signature: 'clamp(x, lo, hi)',
    arguments: 'x, lo, hi: scalar',
    returnType: 'scalar',
    description: 'Restricts x to the closed interval [lo, hi].',
    constraints: 'lo <= hi',
    exampleMsls: 'clamp(x, 0.0, 1.0)',
    exampleMslc: 'clamp(x,0,1)',
  },
  {
    name: 'min',
    category: 'Algebraic',
    source: 'built-in',
    signature: 'min(a, b, ...)',
    arguments: '2 to 4 scalars',
    returnType: 'scalar',
    description: 'Returns the smallest input value.',
    exampleMsls: 'min(x, y)',
    exampleMslc: 'min(x,y)',
  },
  {
    name: 'max',
    category: 'Algebraic',
    source: 'built-in',
    signature: 'max(a, b, ...)',
    arguments: '2 to 4 scalars',
    returnType: 'scalar',
    description: 'Returns the largest input value.',
    exampleMsls: 'max(x, y)',
    exampleMslc: 'max(x,y)',
  },
  {
    name: 'mod',
    category: 'Algebraic',
    source: 'built-in',
    signature: 'mod(a, b)',
    arguments: 'a, b: scalar',
    returnType: 'scalar',
    description: 'Non-negative wrapping modulo operation.',
    constraints: 'Returns 0 when b == 0',
    exampleMsls: 'mod(x + 1.0, 1.0)',
    exampleMslc: 'mod(x+1,1)',
  },
  {
    name: 'fract',
    category: 'Algebraic',
    source: 'built-in',
    signature: 'fract(x)',
    arguments: 'x: scalar',
    returnType: 'scalar',
    description: 'Fractional component x - floor(x) in [0, 1).',
    exampleMsls: 'fract(x * 4.0)',
    exampleMslc: 'fract(x*4)',
  },
  {
    name: 'floor',
    category: 'Algebraic',
    source: 'built-in',
    signature: 'floor(x)',
    arguments: 'x: scalar',
    returnType: 'scalar',
    description: 'Largest integer less than or equal to x.',
    exampleMsls: 'floor(x * 4.0)',
    exampleMslc: 'floor(x*4)',
  },
  {
    name: 'ceil',
    category: 'Algebraic',
    source: 'built-in',
    signature: 'ceil(x)',
    arguments: 'x: scalar',
    returnType: 'scalar',
    description: 'Smallest integer greater than or equal to x.',
    exampleMsls: 'ceil(x * 4.0)',
    exampleMslc: 'ceil(x*4)',
  },
  {
    name: 'round',
    category: 'Algebraic',
    source: 'built-in',
    signature: 'round(x)',
    arguments: 'x: scalar',
    returnType: 'scalar',
    description: 'Rounds x to the nearest integer.',
    exampleMsls: 'round(x * 8.0)',
    exampleMslc: 'round(x*8)',
  },
  {
    name: 'sign',
    category: 'Algebraic',
    source: 'built-in',
    signature: 'sign(x)',
    arguments: 'x: scalar',
    returnType: 'scalar',
    description: 'Returns -1, 0, or 1 based on the sign of x.',
    exampleMsls: 'sign(x)',
    exampleMslc: 'sign(x)',
  },

  // Trigonometric
  {
    name: 'sin',
    category: 'Trigonometric',
    source: 'built-in',
    signature: 'sin(x)',
    arguments: 'x: radians',
    returnType: 'scalar [-1, 1]',
    description: 'Sine of angle x in radians.',
    exampleMsls: 'sin(x * PI + t)',
    exampleMslc: 'sin(x*PI+t)',
  },
  {
    name: 'cos',
    category: 'Trigonometric',
    source: 'built-in',
    signature: 'cos(x)',
    arguments: 'x: radians',
    returnType: 'scalar [-1, 1]',
    description: 'Cosine of angle x in radians.',
    exampleMsls: 'cos(y * PI - t)',
    exampleMslc: 'cos(y*PI-t)',
  },
  {
    name: 'tan',
    category: 'Trigonometric',
    source: 'built-in',
    signature: 'tan(x)',
    arguments: 'x: radians',
    returnType: 'scalar',
    description: 'Tangent sin(x) / cos(x).',
    exampleMsls: 'tan(x * 0.8)',
    exampleMslc: 'tan(x*0.8)',
  },
  {
    name: 'asin',
    category: 'Trigonometric',
    source: 'built-in',
    signature: 'asin(x)',
    arguments: 'x: clamped to [-1, 1]',
    returnType: 'radians',
    description: 'Inverse sine.',
    exampleMsls: 'asin(clamp(x, -1.0, 1.0))',
    exampleMslc: 'asin(clamp(x,-1,1))',
  },
  {
    name: 'acos',
    category: 'Trigonometric',
    source: 'built-in',
    signature: 'acos(x)',
    arguments: 'x: clamped to [-1, 1]',
    returnType: 'radians',
    description: 'Inverse cosine.',
    exampleMsls: 'acos(clamp(y, -1.0, 1.0))',
    exampleMslc: 'acos(clamp(y,-1,1))',
  },
  {
    name: 'atan2',
    category: 'Trigonometric',
    source: 'built-in',
    signature: 'atan2(y, x)',
    arguments: 'y, x: coordinates',
    returnType: 'radians [-PI, PI]',
    description: 'Signed polar angle from positive X axis.',
    exampleMsls: 'atan2(y, x)',
    exampleMslc: 'atan2(y,x)',
  },
  {
    name: 'tanh',
    category: 'Trigonometric',
    source: 'built-in',
    signature: 'tanh(x)',
    arguments: 'x: scalar',
    returnType: 'scalar (-1, 1)',
    description: 'Hyperbolic tangent; commonly used as a smooth soft-clipper.',
    exampleMsls: 'tanh(x * 2.0)',
    exampleMslc: 'tanh(x*2)',
  },

  // Exponential & Log
  {
    name: 'pow',
    category: 'Exponential & Log',
    source: 'built-in',
    signature: 'pow(a, b)',
    arguments: 'a >= 0, b: scalar',
    returnType: 'scalar',
    description: 'Raises non-negative base a to exponent b.',
    constraints: 'Negative a clamped to 0 for real stability',
    exampleMsls: 'pow(u, 2.2)',
    exampleMslc: 'pow(u,2.2)',
  },
  {
    name: 'sqrt',
    category: 'Exponential & Log',
    source: 'built-in',
    signature: 'sqrt(x)',
    arguments: 'x >= 0: scalar',
    returnType: 'scalar',
    description: 'Principal square root.',
    constraints: 'Negative x clamped to 0',
    exampleMsls: 'sqrt(abs(x))',
    exampleMslc: 'sqrt(abs(x))',
  },
  {
    name: 'exp',
    category: 'Exponential & Log',
    source: 'built-in',
    signature: 'exp(x)',
    arguments: 'x: scalar [-40, 40]',
    returnType: 'scalar',
    description: 'Natural exponential e^x.',
    exampleMsls: 'exp(-t * 2.0)',
    exampleMslc: 'exp(-t*2)',
  },
  {
    name: 'log',
    category: 'Exponential & Log',
    source: 'built-in',
    signature: 'log(x)',
    arguments: 'x > 0: scalar',
    returnType: 'scalar',
    description: 'Natural logarithm ln(x).',
    constraints: 'x clamped to >= 1e-9',
    exampleMsls: 'log(1.0 + abs(x))',
    exampleMslc: 'log(1+abs(x))',
  },

  // Spatial & Geometric
  {
    name: 'hypot',
    category: 'Spatial & Geometric',
    source: 'built-in',
    signature: 'hypot(a, b)',
    arguments: 'a, b: scalar',
    returnType: 'scalar >= 0',
    description: 'Euclidean norm sqrt(a^2 + b^2).',
    exampleMsls: 'hypot(x, y)',
    exampleMslc: 'hypot(x,y)',
  },
  {
    name: 'mix',
    category: 'Spatial & Geometric',
    source: 'built-in',
    signature: 'mix(a, b, t)',
    arguments: 'a, b, t: scalar',
    returnType: 'scalar',
    description: 'Linear interpolation a + (b - a) * t (alias: lerp).',
    exampleMsls: 'mix(0.1, 0.9, u)',
    exampleMslc: 'mix(0.1,0.9,u)',
  },
  {
    name: 'smoothstep',
    category: 'Spatial & Geometric',
    source: 'built-in',
    signature: 'smoothstep(e0, e1, x)',
    arguments: 'e0, e1, x: scalar',
    returnType: 'scalar [0, 1]',
    description: 'Hermite smooth transition from 0 at e0 to 1 at e1.',
    exampleMsls: 'smoothstep(0.2, 0.8, hypot(x, y))',
    exampleMslc: 'smoothstep(0.2,0.8,hypot(x,y))',
  },
  {
    name: 'step',
    category: 'Spatial & Geometric',
    source: 'built-in',
    signature: 'step(edge, x)',
    arguments: 'edge, x: scalar',
    returnType: '0 or 1',
    description: 'Heaviside step: 0 if x < edge, else 1.',
    exampleMsls: 'step(0.0, x)',
    exampleMslc: 'step(0,x)',
  },
  {
    name: 'vec2',
    category: 'Spatial & Geometric',
    source: 'built-in',
    signature: 'vec2(x, y)',
    arguments: 'x, y: scalar',
    returnType: 'curve point',
    description: 'Constructs a Cartesian 2D curve output coordinate.',
    constraints: 'Valid in curve output expression',
    exampleMsls: 'output vec2(sin(s), cos(s));',
    exampleMslc: '=> vec2(sin(s),cos(s))',
  },
  {
    name: 'polar',
    category: 'Spatial & Geometric',
    source: 'built-in',
    signature: 'polar(r, angle)',
    arguments: 'r, angle: scalar',
    returnType: 'curve point',
    description: 'Constructs a 2D curve coordinate from polar radius and angle.',
    constraints: 'Valid in curve output expression',
    exampleMsls: 'output polar(0.7, s);',
    exampleMslc: '=> polar(0.7,s)',
  },

  // Colour Space
  {
    name: 'rgb',
    category: 'Colour Space',
    source: 'built-in',
    signature: 'rgb(r, g, b)',
    arguments: 'r, g, b: [0, 1]',
    returnType: 'RGBA pixel',
    description: 'Direct RGB output constructor.',
    constraints: 'Valid in output expression',
    exampleMsls: 'output rgb(u, v, 0.5);',
    exampleMslc: '=> rgb(u,v,0.5)',
  },
  {
    name: 'hsl',
    category: 'Colour Space',
    source: 'built-in',
    signature: 'hsl(h, s, l)',
    arguments: 'h wraps 0..1; s, l in [0, 1]',
    returnType: 'RGBA pixel',
    description: 'HSL-to-RGB colour-space output constructor.',
    exampleMsls: 'output hsl(u, 0.7, 0.5);',
    exampleMslc: '=> hsl(u,0.7,0.5)',
  },
  {
    name: 'gray',
    category: 'Colour Space',
    source: 'built-in',
    signature: 'gray(v)',
    arguments: 'v: [0, 1]',
    returnType: 'RGBA pixel',
    description: 'Monochrome luminance output constructor.',
    exampleMsls: 'output gray(u);',
    exampleMslc: '=> gray(u)',
  },

  // Image Processing
  {
    name: 'noise',
    category: 'Image Processing',
    source: 'built-in',
    signature: 'noise(x, y)',
    arguments: 'x, y: scalar',
    returnType: 'scalar [0, 1]',
    description: 'Smooth 2D value noise field.',
    exampleMsls: 'noise(x * 4.0, y * 4.0)',
    exampleMslc: 'noise(x*4,y*4)',
  },
  {
    name: 'fbm',
    category: 'Image Processing',
    source: 'built-in',
    signature: 'fbm(x, y, octaves)',
    arguments: 'x, y: scalar; octaves: 1..8',
    returnType: 'scalar [0, 1]',
    description: 'Multi-octave Fractal Brownian Motion synthesis.',
    exampleMsls: 'fbm(x * 3.0, y * 3.0, 4)',
    exampleMslc: 'fbm(x*3,y*3,4)',
  },
  {
    name: 'hash',
    category: 'Image Processing',
    source: 'built-in',
    signature: 'hash(x, y?)',
    arguments: 'x, optional y: scalar',
    returnType: 'scalar [0, 1]',
    description: 'Deterministic pseudo-random hash.',
    exampleMsls: 'hash(x, y)',
    exampleMslc: 'hash(x,y)',
  },

  // Temporal & Animation
  {
    name: 'env',
    category: 'Temporal & Animation',
    source: 'built-in',
    signature: 'env(t, a, d, s, r, dur)',
    arguments: 't, attack, decay, sustain, release, duration',
    returnType: 'scalar [0, 1]',
    description: 'ADSR envelope generator over duration dur.',
    exampleMsls: 'env(t, 0.02, 0.2, 0.5, 0.4, dur)',
    exampleMslc: 'env(t,0.02,0.2,0.5,0.4,dur)',
  },

  // Signal Processing
  {
    name: 'tri',
    category: 'Signal Processing',
    source: 'built-in',
    signature: 'tri(phase)',
    arguments: 'phase: radians',
    returnType: 'scalar [-1, 1]',
    description: 'Triangle wave oscillator.',
    exampleMsls: 'tri(TAU * 220.0 * t)',
    exampleMslc: 'tri(TAU*220*t)',
  },
  {
    name: 'saw',
    category: 'Signal Processing',
    source: 'built-in',
    signature: 'saw(phase)',
    arguments: 'phase: radians',
    returnType: 'scalar [-1, 1]',
    description: 'Sawtooth wave oscillator.',
    exampleMsls: 'saw(TAU * 110.0 * t)',
    exampleMslc: 'saw(TAU*110*t)',
  },
  {
    name: 'square',
    category: 'Signal Processing',
    source: 'built-in',
    signature: 'square(phase)',
    arguments: 'phase: radians',
    returnType: 'scalar {-1, 1}',
    description: 'Symmetric square wave oscillator.',
    exampleMsls: 'square(TAU * 110.0 * t)',
    exampleMslc: 'square(TAU*110*t)',
  },
  {
    name: 'pulse',
    category: 'Signal Processing',
    source: 'built-in',
    signature: 'pulse(phase, duty)',
    arguments: 'phase: radians; duty: [0.01, 0.99]',
    returnType: 'scalar {-1, 1}',
    description: 'Variable duty-cycle pulse oscillator.',
    exampleMsls: 'pulse(TAU * 110.0 * t, 0.25)',
    exampleMslc: 'pulse(TAU*110*t,0.25)',
  },
];

for (const entry of BUILTIN_ENTRIES) {
  defaultFunctionLibrary.register(entry);
}
