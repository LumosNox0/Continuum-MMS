import { cmykToRgb, hexToRgb, hslToRgb } from './stdlib';
import { FbmslChannelBinding, FbmslColorSpaceSpec, FbmslIdentity } from './types';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const hue = ((h % 1) + 1) % 1;
  const sat = clamp01(s);
  const val = clamp01(v);
  const i = Math.floor(hue * 6);
  const f = hue * 6 - i;
  const p = val * (1 - sat);
  const q = val * (1 - f * sat);
  const t = val * (1 - (1 - f) * sat);
  switch (i % 6) {
    case 0: return [val, t, p];
    case 1: return [q, val, p];
    case 2: return [p, val, t];
    case 3: return [p, q, val];
    case 4: return [t, p, val];
    default: return [val, p, q];
  }
}

function yuvToRgb(y: number, u: number, v: number): [number, number, number] {
  // Normalized BT.601 where Y in [0,1], U/V in [-0.5, 0.5] (centered at 0)
  // If user writes YUV in [0,1], treat offset gracefully around 0.5 when u,v > 0.5?
  // Spec-wise keep explicit linear formula: U, V centered at 0.0
  const r = y + 1.13983 * v;
  const g = y - 0.39465 * u - 0.5806 * v;
  const b = y + 2.03211 * u;
  return [clamp01(r), clamp01(g), clamp01(b)];
}

export class ColorSpaceRegistry {
  private readonly spaces = new Map<string, FbmslColorSpaceSpec>();

  constructor() {
    this.register({
      id: 'RGB',
      label: 'Red, Green, Blue',
      defaultChannels: ['R', 'G', 'B'],
      hasAlpha: false,
      toRgba: (c) => [clamp01(c[0] ?? 0), clamp01(c[1] ?? 0), clamp01(c[2] ?? 0), 1],
    });

    this.register({
      id: 'RGBA',
      label: 'Red, Green, Blue, Alpha',
      defaultChannels: ['R', 'G', 'B', 'A'],
      hasAlpha: true,
      toRgba: (c) => [
        clamp01(c[0] ?? 0),
        clamp01(c[1] ?? 0),
        clamp01(c[2] ?? 0),
        clamp01(c[3] ?? 1),
      ],
    });

    this.register({
      id: 'HSV',
      label: 'Hue, Saturation, Value',
      defaultChannels: ['H', 'S', 'V'],
      hasAlpha: false,
      toRgba: (c) => {
        const [r, g, b] = hsvToRgb(c[0] ?? 0, c[1] ?? 0, c[2] ?? 0);
        return [r, g, b, 1];
      },
    });

    this.register({
      id: 'HSL',
      label: 'Hue, Saturation, Lightness',
      defaultChannels: ['H', 'S', 'L'],
      hasAlpha: false,
      toRgba: (c) => {
        const [r, g, b] = hslToRgb(c[0] ?? 0, c[1] ?? 0, c[2] ?? 0);
        return [r, g, b, 1];
      },
    });

    this.register({
      id: 'YUV',
      label: 'Luma (Y), Chroma (U, V)',
      defaultChannels: ['Y', 'U', 'V'],
      hasAlpha: false,
      toRgba: (c) => {
        const [r, g, b] = yuvToRgb(c[0] ?? 0, c[1] ?? 0, c[2] ?? 0);
        return [r, g, b, 1];
      },
    });

    this.register({
      id: 'CMYK',
      label: 'Cyan, Magenta, Yellow, Key (Black)',
      defaultChannels: ['C', 'M', 'Y', 'K'],
      hasAlpha: false,
      toRgba: (c) => {
        const [r, g, b] = cmykToRgb(c[0] ?? 0, c[1] ?? 0, c[2] ?? 0, c[3] ?? 0);
        return [r, g, b, 1];
      },
    });

    this.register({
      id: 'HEX',
      label: 'Packed 24-bit Hex RGB (0xRRGGBB)',
      defaultChannels: ['H'],
      hasAlpha: false,
      toRgba: (c) => {
        const [r, g, b] = hexToRgb(c[0] ?? 0);
        return [r, g, b, 1];
      },
    });

    this.register({
      id: 'GRAY',
      label: 'Grayscale Luminance',
      defaultChannels: ['L'],
      hasAlpha: false,
      toRgba: (c) => {
        const l = clamp01(c[0] ?? 0);
        return [l, l, l, 1];
      },
    });
  }

  register(spec: FbmslColorSpaceSpec): void {
    this.spaces.set(spec.id.toUpperCase(), { ...spec, id: spec.id.toUpperCase() });
  }

  get(id: string): FbmslColorSpaceSpec | undefined {
    return this.spaces.get(id.toUpperCase());
  }

  has(id: string): boolean {
    return this.spaces.has(id.toUpperCase());
  }

  list(): FbmslColorSpaceSpec[] {
    return Array.from(this.spaces.values());
  }
}

export const defaultColorSpaceRegistry = new ColorSpaceRegistry();

export function createDefaultIdentity(): FbmslIdentity {
  return {
    colorSpace: 'RGB',
    colorSpaceExplicit: false,
    fps: 60,
    width: 256,
    height: 256,
    frameOffset: 0,
    timeOffset: 0,
    xOffset: 0,
    yOffset: 0,
    duration: 2.4,
    durationExplicit: false,
    frameCount: null,
    frameCountExplicit: false,
    lengthMode: 'default',
    sampleRate: 44100,
    extra: {},
  };
}

/**
 * Resolves active channel bindings given a colour space and optional custom names.
 * - Keeps canonical colour-space component identity separate from variable names.
 * - When no custom names are provided, defaults come directly from the colour space.
 */
export function resolveChannelBindings(
  colorSpaceId: string,
  customBySlot: Map<number, string>,
  registry: ColorSpaceRegistry = defaultColorSpaceRegistry
): FbmslChannelBinding[] {
  const spec = registry.get(colorSpaceId) ?? registry.get('RGB')!;
  return spec.defaultChannels.map((canonicalName, slot) => {
    const custom = customBySlot.get(slot);
    return {
      slot,
      canonicalName,
      variableName: custom ?? canonicalName,
      isCustomName: custom !== undefined && custom !== canonicalName,
    };
  });
}
