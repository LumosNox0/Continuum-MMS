import type { FbmslProgram, FbmslRenderFormat, FbmslVideoCodec } from './types';

export const VALID_RENDER_FORMATS = new Set<FbmslRenderFormat>([
  'canvas',
  'png',
  'jpg',
  'webp',
  'svg',
  'mp4',
  'webm',
  'gif',
  'spritesheet',
  'glsl',
  'wav',
  'mp3',
  'csv',
]);

export function normalizeRenderFormat(raw: string): FbmslRenderFormat | null {
  const v = raw.trim().toLowerCase();
  if (v === 'jpeg') return 'jpg';
  if (v === 'sprite' || v === 'sprite_sheet' || v === 'sheet') return 'spritesheet';
  if (v === 'frag' || v === 'shader') return 'glsl';
  if (VALID_RENDER_FORMATS.has(v as FbmslRenderFormat)) return v as FbmslRenderFormat;
  return null;
}

export function normalizeVideoCodec(raw: string): FbmslVideoCodec | null {
  const v = raw.trim().toLowerCase();
  if (v === 'h264' || v === 'h.264' || v === 'avc' || v === 'avc1') return 'h264';
  if (v === 'h265' || v === 'h.265' || v === 'hevc' || v === 'hvc1') return 'hevc';
  if (v === 'vp9' || v === 'vp09') return 'vp9';
  if (v === 'vp8' || v === 'vp08') return 'vp8';
  if (v === 'av1' || v === 'av01') return 'av1';
  return null;
}

const DISP_ALIASES: Record<string, string> = {
  none: 'none',
  off: 'none',
  waveform: 'waveform',
  wave: 'waveform',
  osc: 'waveform',
  spectrogram: 'spectrogram',
  stft: 'spectrogram',
  spec: 'spectrogram',
  fft: 'fft',
  spectrum: 'fft',
  beats: 'beats',
  beat: 'beats',
  ruler: 'beats',
  bars: 'beats',
  playhead: 'playhead',
  cursor: 'playhead',
  labels: 'labels',
  label: 'labels',
  info: 'labels',
};

/**
 * Normalizes a CSS-shorthand `disp:` token list (e.g. `['spectrogram', 'fft', 'beats']`
 * or `['none']`). Unknown tokens are ignored; `none`/`off` resolves strictly to `['none']`.
 */
export function normalizeDispTokens(rawTokens: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawTokens) {
    for (const part of raw.split(/[\s,]+/)) {
      const key = part.trim().toLowerCase();
      if (!key) continue;
      const canon = DISP_ALIASES[key];
      if (!canon) continue;
      if (canon === 'none') return ['none'];
      if (!seen.has(canon)) {
        seen.add(canon);
        out.push(canon);
      }
    }
  }
  return out;
}

export function isValidDispToken(raw: string): boolean {
  const key = raw.trim().toLowerCase();
  return Boolean(key && DISP_ALIASES[key]);
}

export function parseRenderRange(raw: string): { start?: number; end?: number } | null {
  const clean = raw.trim();
  const m = clean.match(/^(-?\d+(?:\.\d+)?)\s*(?:\.\.|-|to)\s*(-?\d+(?:\.\d+)?)$/i);
  if (!m) return null;
  const start = Number(m[1]);
  const end = Number(m[2]);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return { start: Math.max(0, start), end: Math.max(0, end) };
}

export function parseResolutionPair(raw: string): [number, number] | null {
  const m = raw.trim().match(/^(\d+)\s*[xX×,]\s*(\d+)$/);
  if (!m) return null;
  const w = Math.max(16, Math.min(4096, Math.round(Number(m[1]))));
  const h = Math.max(16, Math.min(4096, Math.round(Number(m[2]))));
  if (!Number.isFinite(w) || !Number.isFinite(h)) return null;
  return [w, h];
}

/**
 * True when a program's `render` / `@render` block explicitly declares exportable output
 * details (an export format other than live `canvas`, or explicit `filename`/`location`).
 * Used to enable/disable the plain one-click `Render` button.
 */
export function hasDeclarativeRenderSpec(program: FbmslProgram | null | undefined): boolean {
  if (!program || !program.render.present) return false;
  const r = program.render;
  if (r.formatExplicit && r.format !== 'canvas') return true;
  if (r.filename && r.filename.trim().length > 0) return true;
  if (r.location && r.location.trim().length > 0) return true;
  return false;
}

/**
 * Builds a concise human-readable summary of a program's declarative render target
 * (for tooltips and the Export menu indicator).
 */
export function describeDeclarativeRenderSpec(program: FbmslProgram | null | undefined): string {
  if (!program || !program.render.present) return 'No output target declared in render block';
  const r = program.render;
  const parts: string[] = [];
  if (r.formatExplicit && r.format !== 'canvas') parts.push(r.format.toUpperCase());
  if (r.filename) parts.push(r.filename);
  if (r.codec) parts.push(r.codec.toUpperCase());
  const id = program.init.identity;
  if (r.format === 'mp4' || r.format === 'webm' || r.format === 'gif' || r.format === 'png' || r.format === 'jpg' || r.format === 'webp') {
    parts.push(`${id.width}×${id.height}`);
  }
  if (r.disp && r.disp.length > 0) {
    parts.push(`disp: ${r.disp.join(' ')}`);
  }
  if (r.location) parts.push(`→ ${r.location}`);
  return parts.length > 0 ? parts.join(' · ') : 'No output target declared in render block';
}
