/**
 * Deterministic procedural 8x8 ASCII glyph atlas & sampling utilities.
 * Zero font downloads or canvas dependency so CPU, WebGL2, and Node unit tests
 * produce byte-identical glyph coverage masks.
 */

export const ASCII_RAMPS: Record<string, string> = {
  dense: ' .\':;!+i*#%@',
  blocks: ' ░▒▓█',
  minimal: ' .:-=+*#%@',
  edges: ' -/|\\+',
  dots: ' .·•●',
  audio_wave: '₀₁₂₃₄₅₆₇',
};

// Crisp 5x7 bitmaps encoded as 7 rows of 5 bits (MSB left).
const GLYPH_5X7: Record<string, number[]> = {
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 12, 12],
  ',': [0, 0, 0, 0, 4, 4, 8],
  ':': [0, 0, 12, 12, 0, 12, 12],
  ';': [0, 0, 4, 0, 4, 4, 8],
  "'": [4, 4, 8, 0, 0, 0, 0],
  '`': [8, 4, 0, 0, 0, 0, 0],
  '!': [4, 4, 4, 4, 4, 0, 4],
  '-': [0, 0, 0, 31, 0, 0, 0],
  '_': [0, 0, 0, 0, 0, 0, 31],
  '=': [0, 0, 31, 0, 31, 0, 0],
  '+': [0, 4, 4, 31, 4, 4, 0],
  '*': [0, 21, 14, 31, 14, 21, 0],
  '#': [10, 10, 31, 10, 31, 10, 10],
  '%': [25, 26, 4, 4, 11, 19, 0],
  '@': [14, 17, 23, 21, 23, 16, 14],
  '&': [12, 18, 20, 8, 21, 18, 13],
  '$': [4, 15, 20, 14, 5, 30, 4],
  '/': [1, 2, 2, 4, 8, 8, 16],
  '\\': [16, 8, 8, 4, 2, 2, 1],
  '|': [4, 4, 4, 4, 4, 4, 4],
  'i': [4, 0, 12, 4, 4, 4, 14],
  'I': [14, 4, 4, 4, 4, 4, 14],
  'o': [0, 0, 14, 17, 17, 17, 14],
  'O': [14, 17, 17, 17, 17, 17, 14],
  'x': [0, 0, 17, 10, 4, 10, 17],
  'X': [17, 17, 10, 4, 10, 17, 17],
  '~': [0, 0, 8, 21, 2, 0, 0],
  '^': [4, 10, 17, 0, 0, 0, 0],
  '<': [2, 4, 8, 16, 8, 4, 2],
  '>': [8, 4, 2, 1, 2, 4, 8],
  '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8],
  '[': [14, 8, 8, 8, 8, 8, 14],
  ']': [14, 2, 2, 2, 2, 2, 14],
  '0': [14, 19, 21, 25, 17, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 6, 8, 16, 31],
  '3': [30, 1, 1, 14, 1, 1, 30],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  'A': [14, 17, 17, 31, 17, 17, 17],
  'B': [30, 17, 17, 30, 17, 17, 30],
  'C': [14, 17, 16, 16, 16, 17, 14],
  'D': [28, 18, 17, 17, 17, 18, 28],
  'E': [31, 16, 16, 30, 16, 16, 31],
  'F': [31, 16, 16, 30, 16, 16, 16],
  'G': [14, 17, 16, 23, 17, 17, 15],
  'H': [17, 17, 17, 31, 17, 17, 17],
  'M': [17, 27, 21, 21, 17, 17, 17],
  'N': [17, 25, 21, 19, 17, 17, 17],
  'S': [15, 16, 16, 14, 1, 1, 30],
  'T': [31, 4, 4, 4, 4, 4, 4],
  'W': [17, 17, 17, 21, 21, 27, 17],
  'Z': [31, 1, 2, 4, 8, 16, 31],
  '·': [0, 0, 0, 4, 0, 0, 0],
  '•': [0, 0, 14, 14, 14, 0, 0],
  '●': [0, 14, 31, 31, 31, 14, 0],
  '░': [10, 0, 21, 0, 10, 0, 21],
  '▒': [21, 10, 21, 10, 21, 10, 21],
  '▓': [31, 21, 31, 10, 31, 21, 31],
  '█': [31, 31, 31, 31, 31, 31, 31],
};

const customMacroGlyphs = new Map<string, number[]>();
let customMacroVersion = 0;

export function registerMacroGlyph(ch: string, bitmap5x7: number[]): void {
  if (!ch) return;
  customMacroGlyphs.set(ch[0], bitmap5x7.slice(0, 7));
  customMacroVersion++;
  atlasCache.clear();
}

export function clearMacroGlyphs(): void {
  if (customMacroGlyphs.size === 0) return;
  customMacroGlyphs.clear();
  customMacroVersion++;
  atlasCache.clear();
}

export function getMacroGlyphVersion(): number {
  return customMacroVersion;
}

/**
 * Generates an 8-glyph waveform atlas derived directly from live/rendered audio samples
 * so `ascii_mask("audio_wave", ...)` renders actual soundwave slices as its glyph ramp.
 */
export function setAudioWaveGlyphRamp(samples: Float32Array | number[]): void {
  const n = samples.length;
  if (n < 8) return;
  const glyphKeys = ['0', '1', '2', '3', '4', '5', '6', '7'];
  const chars = ASCII_RAMPS.audio_wave;
  for (let g = 0; g < glyphKeys.length; g++) {
    const start = Math.floor((g / glyphKeys.length) * n);
    const end = Math.max(start + 1, Math.floor(((g + 1) / glyphKeys.length) * n));
    const rows = [0, 0, 0, 0, 0, 0, 0];
    for (let x = 0; x < 5; x++) {
      const idx = start + Math.min(end - start - 1, Math.floor((x / 5) * (end - start)));
      const s = Math.max(-1, Math.min(1, samples[idx] ?? 0));
      const ry = Math.max(0, Math.min(6, Math.round((1 - (s * 0.5 + 0.5)) * 6)));
      const yMin = Math.min(3, ry);
      const yMax = Math.max(3, ry);
      for (let y = yMin; y <= yMax; y++) {
        rows[y] |= 1 << (4 - x);
      }
    }
    if (chars[g]) customMacroGlyphs.set(chars[g], rows);
  }
  customMacroVersion++;
  atlasCache.clear();
}

function getGlyphBitmap(ch: string): number[] {
  const custom = customMacroGlyphs.get(ch);
  if (custom) return custom;
  if (ch in GLYPH_5X7) return GLYPH_5X7[ch];
  const upper = ch.toUpperCase();
  if (upper in GLYPH_5X7) return GLYPH_5X7[upper];
  // Deterministic density-graded fallback for unsupported characters
  const code = ch.charCodeAt(0);
  return [
    ((code >> 0) & 31) | 4,
    ((code >> 2) & 31) | 2,
    ((code >> 1) & 31) | 8,
    ((code >> 3) & 31) | 4,
    ((code >> 4) & 31) | 1,
    ((code >> 1) & 31) | 4,
    ((code >> 2) & 31),
  ];
}

export function resolveAsciiRamp(nameOrLiteral: string): string {
  const key = nameOrLiteral.trim().toLowerCase();
  if (key in ASCII_RAMPS) return ASCII_RAMPS[key];
  return nameOrLiteral.length > 0 ? nameOrLiteral : ASCII_RAMPS.minimal;
}

export interface AsciiAtlas {
  rampKey: string;
  glyphCount: number;
  cellW: number;
  cellH: number;
  width: number;
  height: number;
  /** Row-major RGBA bytes (width * height * 4) ready for WebGL2 upload & CPU reads */
  data: Uint8Array;
}

const atlasCache = new Map<string, AsciiAtlas>();

export function buildAsciiAtlas(nameOrLiteral: string): AsciiAtlas {
  const ramp = resolveAsciiRamp(nameOrLiteral);
  const cached = atlasCache.get(ramp);
  if (cached) return cached;

  const chars = Array.from(ramp);
  const glyphCount = Math.max(1, chars.length);
  const cellW = 8;
  const cellH = 8;
  const width = glyphCount * cellW;
  const height = cellH;
  const data = new Uint8Array(width * height * 4);

  for (let gi = 0; gi < glyphCount; gi++) {
    const bmp = getGlyphBitmap(chars[gi]);
    const baseX = gi * cellW;
    for (let y = 0; y < 7; y++) {
      const rowBits = bmp[y] ?? 0;
      for (let x = 0; x < 5; x++) {
        const on = (rowBits >> (4 - x)) & 1;
        if (!on) continue;
        const px = baseX + x + 1; // 1px horizontal padding
        const py = y;
        const idx = (py * width + px) * 4;
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 255;
        data[idx + 3] = 255;
      }
    }
  }

  const atlas: AsciiAtlas = {
    rampKey: ramp,
    glyphCount,
    cellW,
    cellH,
    width,
    height,
    data,
  };
  atlasCache.set(ramp, atlas);
  return atlas;
}

/**
 * Samples normalized [0, 1] glyph coverage at cell-local UV (fx, fy) in [0, 1]^2.
 */
export function sampleAsciiCoverage(
  nameOrLiteral: string,
  normValue: number,
  fx: number,
  fy: number,
  invert = false
): number {
  const atlas = buildAsciiAtlas(nameOrLiteral);
  const t = Math.max(0, Math.min(1, Number.isFinite(normValue) ? normValue : 0));
  const v = invert ? 1 - t : t;
  const gi = Math.max(0, Math.min(atlas.glyphCount - 1, Math.round(v * (atlas.glyphCount - 1))));
  const lx = Math.max(0, Math.min(atlas.cellW - 1, Math.floor(Math.max(0, Math.min(0.9999, fx)) * atlas.cellW)));
  const ly = Math.max(0, Math.min(atlas.cellH - 1, Math.floor(Math.max(0, Math.min(0.9999, fy)) * atlas.cellH)));
  const idx = (ly * atlas.width + gi * atlas.cellW + lx) * 4;
  return atlas.data[idx] / 255;
}

/**
 * Resolves an ASCII cell size argument matching CPU and WebGL2 semantics:
 * values in (0, 1) scale relative to min(width, height); values >= 1 are literal pixels clamped to [2, 256].
 */
export function resolveAsciiCellSizePx(rawSize: number, width: number, height: number): number {
  const safeW = Math.max(1, Number.isFinite(width) ? width : 1);
  const safeH = Math.max(1, Number.isFinite(height) ? height : 1);
  const s = Number.isFinite(rawSize) ? rawSize : 8;
  const scaled = s > 0 && s < 1 ? s * Math.min(safeW, safeH) : s;
  return Math.max(2, Math.min(256, scaled));
}

export interface AsciiCellGrid {
  cols: number;
  rows: number;
  cellPx: number;
  fullPixels: number;
  cellSamples: number;
  reductionFactor: number;
}

/**
 * Computes the coarse cell-rate sampling grid for an ASCII visual pass and its sample-count reduction factor.
 */
export function computeAsciiCellGrid(
  width: number,
  height: number,
  rawSize: number
): AsciiCellGrid {
  const safeW = Math.max(1, Math.floor(Number.isFinite(width) ? width : 1));
  const safeH = Math.max(1, Math.floor(Number.isFinite(height) ? height : 1));
  const cellPx = resolveAsciiCellSizePx(rawSize, safeW, safeH);
  const cols = Math.max(1, Math.ceil(safeW / cellPx));
  const rows = Math.max(1, Math.ceil(safeH / cellPx));
  const fullPixels = safeW * safeH;
  const cellSamples = cols * rows;
  return {
    cols,
    rows,
    cellPx,
    fullPixels,
    cellSamples,
    reductionFactor: fullPixels / cellSamples,
  };
}

