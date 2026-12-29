import { Mp3Encoder } from '@breezystack/lamejs';
import {
  ArrayBufferTarget as Mp4ArrayBufferTarget,
  Muxer as Mp4Muxer,
} from 'mp4-muxer';
import {
  ArrayBufferTarget as WebmArrayBufferTarget,
  Muxer as WebmMuxer,
} from 'webm-muxer';
import { encodeAnimatedGifBytes } from './gifEncoder';
import {
  AudioVideoVisualOptions,
  DEFAULT_AUDIO_VIDEO_VISUALS,
} from './audioVideoVisuals';

/**
 * Packs a slice of left and right float PCM channels into WebCodecs `f32-planar` layout
 * (`[L0..Ln-1, R0..Rn-1]`).
 */
export function packPlanarStereoAudioData(
  left: Float32Array,
  right: Float32Array,
  start = 0,
  count?: number
): Float32Array<ArrayBuffer> {
  const available = Math.max(0, Math.min(left.length, right.length) - start);
  const n = count !== undefined ? Math.max(0, Math.min(available, count)) : available;
  const out = new Float32Array(new ArrayBuffer(n * 2 * 4));
  out.set(left.subarray(start, start + n), 0);
  out.set(right.subarray(start, start + n), n);
  return out;
}

/** Linearly resamples mono float PCM between sample rates to avoid aliasing artifacts. */
export function resampleLinear(
  samples: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (
    !Number.isFinite(fromRate) ||
    !Number.isFinite(toRate) ||
    fromRate <= 0 ||
    toRate <= 0 ||
    fromRate === toRate ||
    samples.length <= 1
  ) {
    return samples;
  }
  const ratio = fromRate / toRate;
  const outLen = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(outLen);
  const last = samples.length - 1;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.min(last, Math.floor(pos));
    const i1 = Math.min(last, i0 + 1);
    const frac = pos - i0;
    out[i] = samples[i0] + (samples[i1] - samples[i0]) * frac;
  }
  return out;
}

export function encodeWav16Bit(
  samples: Float32Array,
  sampleRate: number,
  rightChannel?: Float32Array
): Blob {
  const isStereo = Boolean(rightChannel && rightChannel.length >= samples.length);
  const numChannels = isStereo ? 2 : 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = samples.length * numChannels * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  if (isStereo && rightChannel) {
    for (let i = 0; i < samples.length; i++) {
      const l = Math.max(-1, Math.min(1, samples[i]));
      const r = Math.max(-1, Math.min(1, rightChannel[i]));
      view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
      view.setInt16(offset + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
      offset += 4;
    }
  } else {
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type ExportFormatId =
  | 'png'
  | 'jpg'
  | 'webp'
  | 'svg'
  | 'mp4'
  | 'webm'
  | 'gif'
  | 'spritesheet'
  | 'glsl'
  | 'wav'
  | 'mp3'
  | 'csv';

export interface ExportResult {
  blob: Blob;
  ext: string;
  mime: string;
}

export function sanitizeBaseName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-|-$/g, '') || 'continuum-output';
}

export function downloadExport(baseName: string, result: ExportResult): void {
  triggerDownload(result.blob, `${sanitizeBaseName(baseName)}.${result.ext}`);
}

/**
 * Yields to the browser paint and input loop so progress UI and Cancel stay
 * responsive during heavy frame rendering or encoding.
 * Falls back to a macrotask timer when the tab is hidden or outside a browser.
 */
export function yieldToUi(): Promise<void> {
  if (
    typeof requestAnimationFrame === 'function' &&
    (typeof document === 'undefined' || !document.hidden)
  ) {
    return new Promise<void>((resolve) => {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    });
  }
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/**
 * Fast non-vsync yield for inner encoding loops so Cancel and progress updates
 * stay responsive without stalling throughput to display refresh cadence.
 */
export function yieldMacrotask(): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

export async function encodeMp3(
  samples: Float32Array,
  sampleRate: number,
  kbps = 320,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
  rightChannel?: Float32Array
): Promise<ExportResult> {
  const validRates = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];
  let encSr = sampleRate;
  if (!validRates.includes(encSr)) {
    encSr = validRates.reduce((prev, curr) =>
      Math.abs(curr - sampleRate) < Math.abs(prev - sampleRate) ? curr : prev
    );
  }

  const isStereo = Boolean(rightChannel && rightChannel.length >= samples.length);
  const pcmL = resampleLinear(samples, sampleRate, encSr);
  const pcmR = isStereo && rightChannel ? resampleLinear(rightChannel, sampleRate, encSr) : null;

  const toInt16 = (arr: Float32Array) => {
    const out = new Int16Array(arr.length);
    for (let i = 0; i < arr.length; i++) {
      const s = Math.max(-1, Math.min(1, arr[i]));
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return out;
  };
  const int16L = toInt16(pcmL);
  const int16R = pcmR ? toInt16(pcmR) : null;

  const encoder = new Mp3Encoder(int16R ? 2 : 1, encSr, kbps);
  const chunks: Uint8Array[] = [];
  const blockSize = 1152;
  let lastYield = typeof performance !== 'undefined' ? performance.now() : 0;
  for (let i = 0; i < int16L.length; i += blockSize) {
    if (signal?.aborted) {
      throw new DOMException('Export cancelled.', 'AbortError');
    }
    const end = Math.min(int16L.length, i + blockSize);
    const chunkL = int16L.subarray(i, end);
    const buf = int16R
      ? encoder.encodeBuffer(chunkL, int16R.subarray(i, end))
      : encoder.encodeBuffer(chunkL);
    if (buf.length > 0) chunks.push(new Uint8Array(buf));
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    if (now - lastYield >= 24 || i % (blockSize * 24) === 0) {
      onProgress?.(Math.round((i / int16L.length) * 100));
      await yieldMacrotask();
      lastYield = typeof performance !== 'undefined' ? performance.now() : 0;
    }
  }
  const flush = encoder.flush();
  if (flush.length > 0) chunks.push(new Uint8Array(flush));
  onProgress?.(100);

  return {
    blob: new Blob(chunks as BlobPart[], { type: 'audio/mpeg' }),
    ext: 'mp3',
    mime: 'audio/mpeg',
  };
}

export function encodeWav(
  samples: Float32Array,
  sampleRate: number,
  rightChannel?: Float32Array
): ExportResult {
  return {
    blob: encodeWav16Bit(samples, sampleRate, rightChannel),
    ext: 'wav',
    mime: 'audio/wav',
  };
}

export interface RasterEncodeOptions {
  quality?: number; // 0.1..1.0 for jpg/webp
  backgroundColor?: string;
}

export function encodeRasterFromCanvas(
  canvas: HTMLCanvasElement,
  format: 'png' | 'jpg' | 'webp',
  opts?: RasterEncodeOptions
): Promise<ExportResult> {
  const mime =
    format === 'jpg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
  const clampedQ =
    opts?.quality !== undefined && Number.isFinite(opts.quality)
      ? Math.max(0.1, Math.min(1, opts.quality))
      : undefined;
  const quality = format === 'png' ? undefined : clampedQ ?? (format === 'webp' ? 0.98 : 0.97);

  let targetCanvas = canvas;
  if (format === 'jpg' || (opts?.backgroundColor && opts.backgroundColor !== 'transparent')) {
    const off = document.createElement('canvas');
    off.width = canvas.width;
    off.height = canvas.height;
    const ctx = off.getContext('2d');
    if (ctx) {
      ctx.fillStyle = opts?.backgroundColor && opts.backgroundColor !== 'transparent'
        ? opts.backgroundColor
        : '#090d14';
      ctx.fillRect(0, 0, off.width, off.height);
      ctx.drawImage(canvas, 0, 0);
      targetCanvas = off;
    }
  }

  return new Promise((resolve, reject) => {
    targetCanvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(`Failed to encode ${format.toUpperCase()} image.`));
          return;
        }
        resolve({ blob, ext: format, mime });
      },
      mime,
      quality
    );
  });
}

export function encodeCurveSvg(
  points: Float32Array,
  width: number,
  height: number,
  title: string
): ExportResult {
  const cx = width / 2;
  const cy = height / 2;
  const scale = Math.min(width, height) * 0.42;
  const count = points.length / 2;

  const gridLines: string[] = [];
  for (let g = -4; g <= 4; g++) {
    const off = (g / 4) * scale;
    gridLines.push(
      `<line x1="${(cx + off).toFixed(2)}" y1="0" x2="${(cx + off).toFixed(2)}" y2="${height}" stroke="#141d2d" stroke-width="1"/>`
    );
    gridLines.push(
      `<line x1="0" y1="${(cy + off).toFixed(2)}" x2="${width}" y2="${(cy + off).toFixed(2)}" stroke="#141d2d" stroke-width="1"/>`
    );
  }

  const dParts: string[] = [];
  for (let i = 0; i < count; i++) {
    const px = cx + points[i * 2] * scale;
    const py = cy - points[i * 2 + 1] * scale;
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
    dParts.push(`${dParts.length === 0 ? 'M' : 'L'}${px.toFixed(2)},${py.toFixed(2)}`);
  }

  const strokeW = Math.max(1.5, Math.min(width, height) / 256).toFixed(2);
  const safeTitle = title.replace(/[<>&"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[ch] ?? ch));
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <title>${safeTitle}</title>
  <rect width="${width}" height="${height}" fill="#090d14"/>
  ${gridLines.join('\n  ')}
  <circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${scale.toFixed(2)}" fill="none" stroke="#1d293d" stroke-width="1"/>
  <line x1="0" y1="${cy.toFixed(2)}" x2="${width}" y2="${cy.toFixed(2)}" stroke="#2d3c56" stroke-width="1"/>
  <line x1="${cx.toFixed(2)}" y1="0" x2="${cx.toFixed(2)}" y2="${height}" stroke="#2d3c56" stroke-width="1"/>
  <path d="${dParts.join(' ')}" fill="none" stroke="#4991fa" stroke-width="${strokeW}" stroke-linejoin="round" stroke-linecap="round"/>
</svg>`;

  return {
    blob: new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
    ext: 'svg',
    mime: 'image/svg+xml',
  };
}

export type VideoQualityPreset = 'balanced' | 'high' | 'master';
export type PostProcessMode = 'inline' | 'after' | 'off';
export type HardwareAccelerationMode = 'auto' | 'prefer-hardware' | 'prefer-software';
export type ScaleFilterMode = 'high' | 'pixelated';

export interface ExportResolutionOverride {
  preset: 'source' | '1080p' | '1440p' | '4k' | '2x' | 'custom';
  supersample: 1 | 2 | 4;
  quality?: VideoQualityPreset;
  customWidth?: number;
  customHeight?: number;
  lockAspect?: boolean;
}

export interface RenderExportSettings extends ExportResolutionOverride {
  postProcessMode: PostProcessMode;
  applyAudioPost: boolean;
  includeAudio: boolean;
  audioSampleRate: 22050 | 44100 | 48000 | null; // null = use program default
  mp3Bitrate: 128 | 192 | 256 | 320;
  hardwareAcceleration: HardwareAccelerationMode;
  scaleFilter: ScaleFilterMode;
  imageQuality: number; // 0.5..1.0
  backgroundColor: string;
  transparentBg: boolean;
  fps: number | null; // null = use program default
  rangeStart: number | null; // null = 0
  rangeEnd: number | null; // null = program duration
  spriteFrames: number;
  exposure: number; // 0.25..4.0
  gamma: number; // 0.5..2.5
  filenameBase: string;
  videoCodec?: 'auto' | 'h264' | 'hevc' | 'vp9' | 'vp8' | 'av1';
  audioVideoVisuals: AudioVideoVisualOptions;
}

export const DEFAULT_RENDER_EXPORT_SETTINGS: RenderExportSettings = {
  preset: 'source',
  supersample: 1,
  quality: 'high',
  customWidth: 1920,
  customHeight: 1080,
  lockAspect: true,
  postProcessMode: 'inline',
  applyAudioPost: true,
  includeAudio: true,
  audioSampleRate: null,
  mp3Bitrate: 320,
  hardwareAcceleration: 'auto',
  scaleFilter: 'high',
  imageQuality: 0.96,
  backgroundColor: '#090d14',
  transparentBg: false,
  fps: null,
  rangeStart: null,
  rangeEnd: null,
  spriteFrames: 16,
  exposure: 1,
  gamma: 1,
  filenameBase: '',
  videoCodec: 'auto',
  audioVideoVisuals: { ...DEFAULT_AUDIO_VIDEO_VISUALS },
};

export interface ClampedRenderRange {
  start: number;
  end: number;
  duration: number;
}

export function clampRenderRange(
  rangeStart: number | null | undefined,
  rangeEnd: number | null | undefined,
  programDuration: number
): ClampedRenderRange {
  const maxDur = Number.isFinite(programDuration) && programDuration > 0 ? programDuration : 1;
  const rawStart = rangeStart !== null && rangeStart !== undefined && Number.isFinite(rangeStart) ? rangeStart : 0;
  const rawEnd = rangeEnd !== null && rangeEnd !== undefined && Number.isFinite(rangeEnd) ? rangeEnd : maxDur;
  const start = Math.max(0, Math.min(Math.max(0, maxDur - 0.1), rawStart));
  const end = Math.max(start + 0.1, Math.min(maxDur, rawEnd));
  return {
    start,
    end,
    duration: Math.max(0.1, end - start),
  };
}

export function estimateExportSizeBytes(
  format: ExportFormatId,
  width: number,
  height: number,
  fps: number,
  duration: number,
  settings: Partial<RenderExportSettings>,
  sampleRate = 44100
): number | null {
  const dur = Math.max(0.1, Number.isFinite(duration) ? duration : 1);
  const w = Math.max(1, Number.isFinite(width) ? width : 640);
  const h = Math.max(1, Number.isFinite(height) ? height : 360);
  const safeFps = Math.max(1, Number.isFinite(fps) ? fps : 30);
  const rawSr = settings.audioSampleRate ?? sampleRate;
  const sr = Number.isFinite(rawSr) && rawSr > 0 ? rawSr : 44100;
  if (format === 'mp4' || format === 'webm') {
    const bps = computeVideoBitrate(w, h, safeFps, format, settings.quality ?? 'high');
    const audioBps = settings.includeAudio === false ? 0 : settings.quality === 'master' ? 256_000 : 192_000;
    return Math.round(((bps + audioBps) * dur) / 8);
  }
  if (format === 'wav') {
    return 44 + Math.round(sr * dur * 2);
  }
  if (format === 'mp3') {
    const rawKbps = settings.mp3Bitrate ?? 320;
    const kbps = Number.isFinite(rawKbps) && rawKbps > 0 ? rawKbps : 320;
    return Math.round((kbps * 1000 * dur) / 8);
  }
  if (format === 'png') {
    return Math.round(w * h * 1.4);
  }
  if (format === 'jpg' || format === 'webp') {
    const qRaw = settings.imageQuality ?? 0.96;
    const q = Math.max(0.1, Math.min(1, Number.isFinite(qRaw) ? qRaw : 0.96));
    const factor = format === 'webp' ? 0.25 + q * 0.45 : 0.3 + q * 0.6;
    return Math.round(w * h * factor);
  }
  if (format === 'gif') {
    const frames = Math.min(150, Math.max(2, Math.round(Math.min(8, dur) * Math.min(20, Math.max(6, safeFps)))));
    return Math.round(frames * Math.min(w * h, 640 * 360) * 0.14);
  }
  if (format === 'spritesheet') {
    const rawCount = settings.spriteFrames ?? 16;
    const count = Math.max(4, Math.min(36, Math.round(Number.isFinite(rawCount) ? rawCount : 16)));
    return Math.round(count * 320 * 240 * 0.65);
  }
  return null;
}

export interface ComputedExportDims {
  targetWidth: number;
  targetHeight: number;
  renderWidth: number;
  renderHeight: number;
  effectiveSupersample: 1 | 2 | 4;
  clampedByGpu: boolean;
}

/**
 * Pure helper that computes output target dimensions and supersampled internal
 * render dimensions while respecting WebGL MAX_TEXTURE_SIZE limits and even
 * alignment for H.264/VP9 video codecs.
 */
export function computeExportDimensions(
  sourceWidth: number,
  sourceHeight: number,
  override: ExportResolutionOverride | undefined,
  maxGpuDim = 4096,
  forceEven = false
): ComputedExportDims {
  const sw = Math.max(16, Math.round(Number.isFinite(sourceWidth) && sourceWidth > 0 ? sourceWidth : 640));
  const sh = Math.max(16, Math.round(Number.isFinite(sourceHeight) && sourceHeight > 0 ? sourceHeight : 360));
  const aspect = sw / sh;
  const preset = override?.preset ?? 'source';
  const requestedSs: 1 | 2 | 4 = override?.supersample ?? 1;

  let tw = sw;
  let th = sh;
  if (preset === 'custom') {
    const cw = override?.customWidth && Number.isFinite(override.customWidth) ? Math.round(override.customWidth) : sw;
    const ch = override?.customHeight && Number.isFinite(override.customHeight) ? Math.round(override.customHeight) : sh;
    tw = Math.max(16, cw);
    th = Math.max(16, ch);
  } else if (preset === '2x') {
    tw = sw * 2;
    th = sh * 2;
  } else if (preset === '1080p' || preset === '1440p' || preset === '4k') {
    const longTarget = preset === '4k' ? 3840 : preset === '1440p' ? 2560 : 1920;
    const shortTarget = preset === '4k' ? 2160 : preset === '1440p' ? 1440 : 1080;
    if (Math.abs(aspect - 1) < 0.08) {
      tw = shortTarget;
      th = shortTarget;
    } else if (aspect >= 1) {
      tw = longTarget;
      th = Math.max(16, Math.round(longTarget / aspect));
    } else {
      th = longTarget;
      tw = Math.max(16, Math.round(longTarget * aspect));
    }
  }

  const safeGpuDim = Number.isFinite(maxGpuDim) && maxGpuDim > 0 ? maxGpuDim : 4096;
  const maxAllowed = Math.max(256, Math.min(8192, Math.floor(safeGpuDim)));
  let clampedByGpu = false;
  if (tw > maxAllowed || th > maxAllowed) {
    const s = Math.min(maxAllowed / tw, maxAllowed / th);
    tw = Math.max(16, Math.floor(tw * s));
    th = Math.max(16, Math.floor(th * s));
    clampedByGpu = true;
  }
  if (forceEven) {
    tw = Math.max(16, tw & ~1);
    th = Math.max(16, th & ~1);
  }

  let effectiveSs: 1 | 2 | 4 = requestedSs;
  while (effectiveSs > 1 && (tw * effectiveSs > maxAllowed || th * effectiveSs > maxAllowed)) {
    effectiveSs = effectiveSs === 4 ? 2 : 1;
    clampedByGpu = true;
  }

  const rw = forceEven ? Math.max(16, (tw * effectiveSs) & ~1) : tw * effectiveSs;
  const rh = forceEven ? Math.max(16, (th * effectiveSs) & ~1) : th * effectiveSs;

  return {
    targetWidth: tw,
    targetHeight: th,
    renderWidth: rw,
    renderHeight: rh,
    effectiveSupersample: effectiveSs,
    clampedByGpu,
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const b2h = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
  return `#${b2h(r)}${b2h(g)}${b2h(b)}`;
}

export function encodeCurveStrokesSvg(
  strokes: Array<{
    id: number;
    points: Float32Array;
    color: [number, number, number];
    width?: number;
    pointColors?: Float32Array;
  }>,
  width: number,
  height: number,
  title: string
): ExportResult {
  const cx = width / 2;
  const cy = height / 2;
  const scale = Math.min(width, height) * 0.42;

  const gridLines: string[] = [];
  for (let g = -4; g <= 4; g++) {
    const off = (g / 4) * scale;
    gridLines.push(
      `<line x1="${(cx + off).toFixed(2)}" y1="0" x2="${(cx + off).toFixed(2)}" y2="${height}" stroke="#141d2d" stroke-width="1"/>`
    );
    gridLines.push(
      `<line x1="0" y1="${(cy + off).toFixed(2)}" x2="${width}" y2="${(cy + off).toFixed(2)}" stroke="#141d2d" stroke-width="1"/>`
    );
  }

  const defaultW = Math.max(1.5, Math.min(width, height) / 256);
  const pathEls: string[] = [];

  for (const stroke of strokes) {
    const pts = stroke.points;
    const count = pts.length / 2;
    if (count < 2) continue;
    const sw = (stroke.width && stroke.width > 0 ? stroke.width * (defaultW / 1.5) : defaultW).toFixed(2);
    if (stroke.pointColors && stroke.pointColors.length >= count * 3) {
      // Group consecutive segments with identical quantized hex color into compact <path> runs
      let runHex = rgbToHex(stroke.pointColors[0], stroke.pointColors[1], stroke.pointColors[2]);
      let dParts: string[] = [];
      for (let i = 0; i < count - 1; i++) {
        const x1 = cx + pts[i * 2] * scale;
        const y1 = cy - pts[i * 2 + 1] * scale;
        const x2 = cx + pts[(i + 1) * 2] * scale;
        const y2 = cy - pts[(i + 1) * 2 + 1] * scale;
        if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) continue;
        const segHex = rgbToHex(
          stroke.pointColors[i * 3],
          stroke.pointColors[i * 3 + 1],
          stroke.pointColors[i * 3 + 2]
        );
        if (segHex !== runHex && dParts.length > 0) {
          pathEls.push(
            `<path d="${dParts.join(' ')}" fill="none" stroke="${runHex}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`
          );
          dParts = [];
          runHex = segHex;
        }
        if (dParts.length === 0) {
          dParts.push(`M${x1.toFixed(2)},${y1.toFixed(2)}`);
        }
        dParts.push(`L${x2.toFixed(2)},${y2.toFixed(2)}`);
      }
      if (dParts.length > 0) {
        pathEls.push(
          `<path d="${dParts.join(' ')}" fill="none" stroke="${runHex}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`
        );
      }
    } else {
      const hex = rgbToHex(stroke.color[0], stroke.color[1], stroke.color[2]);
      const dParts: string[] = [];
      for (let i = 0; i < count; i++) {
        const px = cx + pts[i * 2] * scale;
        const py = cy - pts[i * 2 + 1] * scale;
        if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
        dParts.push(`${dParts.length === 0 ? 'M' : 'L'}${px.toFixed(2)},${py.toFixed(2)}`);
      }
      if (dParts.length > 0) {
        pathEls.push(
          `<path d="${dParts.join(' ')}" fill="none" stroke="${hex}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`
        );
      }
    }
  }

  const safeTitle = title.replace(/[<>&"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[ch] ?? ch));
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <title>${safeTitle}</title>
  <rect width="${width}" height="${height}" fill="#090d14"/>
  ${gridLines.join('\n  ')}
  <circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${scale.toFixed(2)}" fill="none" stroke="#1d293d" stroke-width="1"/>
  <line x1="0" y1="${cy.toFixed(2)}" x2="${width}" y2="${cy.toFixed(2)}" stroke="#2d3c56" stroke-width="1"/>
  <line x1="${cx.toFixed(2)}" y1="0" x2="${cx.toFixed(2)}" y2="${height}" stroke="#2d3c56" stroke-width="1"/>
  ${pathEls.join('\n  ')}
</svg>`;

  return {
    blob: new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
    ext: 'svg',
    mime: 'image/svg+xml',
  };
}

export function encodeRasterWrappedSvg(
  canvas: HTMLCanvasElement,
  title: string
): ExportResult {
  const dataUrl = canvas.toDataURL('image/png');
  const safeTitle = title.replace(/[<>&"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[ch] ?? ch));
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}">
  <title>${safeTitle}</title>
  <image href="${dataUrl}" width="${canvas.width}" height="${canvas.height}" image-rendering="auto"/>
</svg>`;
  return {
    blob: new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
    ext: 'svg',
    mime: 'image/svg+xml',
  };
}

export function encodeCurveCsv(points: Float32Array): ExportResult {
  const count = points.length / 2;
  const rows = ['index,u,x,y'];
  const denom = Math.max(1, count - 1);
  for (let i = 0; i < count; i++) {
    rows.push(`${i},${(i / denom).toFixed(6)},${points[i * 2].toFixed(6)},${points[i * 2 + 1].toFixed(6)}`);
  }
  return {
    blob: new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' }),
    ext: 'csv',
    mime: 'text/csv',
  };
}

export function encodeAudioCsv(samples: Float32Array, sampleRate: number): ExportResult {
  const maxRows = Math.min(samples.length, 44100 * 5);
  const rows = ['index,time_s,sample'];
  for (let i = 0; i < maxRows; i++) {
    rows.push(`${i},${(i / sampleRate).toFixed(6)},${samples[i].toFixed(6)}`);
  }
  return {
    blob: new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' }),
    ext: 'csv',
    mime: 'text/csv',
  };
}

/**
 * Computes a crisp target video bitrate scaled to resolution, frame rate, codec,
 * and quality preset so 1080p, 1440p, and 4K procedural shaders retain fine detail.
 */
export function computeVideoBitrate(
  width: number,
  height: number,
  fps: number,
  format: 'mp4' | 'webm',
  quality: VideoQualityPreset = 'high'
): number {
  const bppBase =
    quality === 'master'
      ? format === 'mp4'
        ? 0.55
        : 0.42
      : quality === 'balanced'
      ? format === 'mp4'
        ? 0.16
        : 0.12
      : format === 'mp4'
      ? 0.34
      : 0.25;
  const minBps = quality === 'master' ? 8_000_000 : quality === 'balanced' ? 2_500_000 : 5_000_000;
  const maxBps = quality === 'master' ? 180_000_000 : quality === 'balanced' ? 45_000_000 : 120_000_000;
  const safeW = Number.isFinite(width) && width > 0 ? width : 640;
  const safeH = Number.isFinite(height) && height > 0 ? height : 360;
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  // Slightly temper scaling at high frame rates while preserving crisp per-frame fidelity
  const raw = safeW * safeH * Math.pow(safeFps, 0.92) * bppBase;
  return Math.round(Math.max(minBps, Math.min(maxBps, raw)));
}

function getMp4MuxerVideoCodec(codec: string): 'avc' | 'hevc' | 'vp9' | 'av1' {
  if (codec.startsWith('hvc1') || codec.startsWith('hev1')) return 'hevc';
  if (codec.startsWith('vp09') || codec.startsWith('vp9')) return 'vp9';
  if (codec.startsWith('av01')) return 'av1';
  return 'avc';
}

function formatVideoCodecLabel(codec: string): string {
  if (codec.startsWith('hvc1') || codec.startsWith('hev1')) return 'HEVC';
  if (codec.startsWith('vp09') || codec.startsWith('vp9')) return 'VP9';
  if (codec === 'vp8') return 'VP8';
  if (codec.startsWith('av01')) return 'AV1';
  return 'H.264';
}

/**
 * Ordered WebCodecs codec candidates favoring H.264 High/Main/Constrained Baseline/Baseline
 * at a level capable of the requested resolution & frame rate (up to 4K/8K), followed by
 * MP4-compatible HEVC, VP9, and AV1 fallbacks when H.264 is unavailable in the runtime.
 */
export function pickVideoCodecCandidates(
  format: 'mp4' | 'webm',
  width: number,
  height: number,
  fps: number,
  preferredCodec?: 'auto' | 'h264' | 'hevc' | 'vp9' | 'vp8' | 'av1'
): string[] {
  const pref = preferredCodec && preferredCodec !== 'auto' ? preferredCodec : undefined;
  const reorder = (list: string[]): string[] => {
    if (!pref) return list;
    const match = (c: string) =>
      pref === 'h264' ? c.startsWith('avc')
      : pref === 'hevc' ? c.startsWith('hvc') || c.startsWith('hev')
      : pref === 'vp9' ? c.startsWith('vp09') || c.startsWith('vp9')
      : pref === 'vp8' ? c.startsWith('vp8') || c.startsWith('vp08')
      : c.startsWith('av01');
    return [...list.filter(match), ...list.filter((c) => !match(c))];
  };
  const pixels = width * height;
  const lumaRate = pixels * fps;
  if (format === 'webm') {
    if (pixels > 3840 * 2160 || lumaRate > 250_000_000) {
      return reorder(['vp09.00.52.08', 'vp09.00.51.08', 'vp09.00.50.08', 'vp8']);
    }
    if (pixels > 1920 * 1088) {
      return reorder(['vp09.00.51.08', 'vp09.00.50.08', 'vp09.00.41.08', 'vp8']);
    }
    return reorder(['vp09.00.41.08', 'vp09.00.40.08', 'vp09.00.31.08', 'vp09.00.51.08', 'vp8']);
  }
  // H.264 High (64) -> Main (4d) -> Constrained Baseline (42e0) -> Baseline (4200)
  // OpenH264 software encoders commonly expose Constrained Baseline/Baseline only.
  if (pixels > 3840 * 2160 || lumaRate > 530_000_000) {
    return [
      'avc1.64003c', // High L6.0
      'avc1.640034', // High L5.2
      'avc1.640033', // High L5.1
      'avc1.4d003c', // Main L6.0
      'avc1.4d0034', // Main L5.2
      'avc1.4d0033', // Main L5.1
      'avc1.42e03c', // Constrained Baseline L6.0
      'avc1.42e034', // Constrained Baseline L5.2
      'avc1.42003c', // Baseline L6.0
      'avc1.420034', // Baseline L5.2
      'hvc1.1.6.L153.B0', // HEVC Main L5.1
      'hev1.1.6.L153.B0',
      'hvc1.1.6.L180.B0', // HEVC Main L6.0
      'vp09.00.52.08',
      'vp09.00.51.08',
      'av01.0.13M.08',
      'av01.0.12M.08',
    ];
  }
  if (pixels > 1920 * 1088 || lumaRate > 125_000_000) {
    return [
      'avc1.640034', // High L5.2 (4K60 / 1440p60)
      'avc1.640033', // High L5.1 (1440p60 / 4K30)
      'avc1.64003c', // High L6.0
      'avc1.640032', // High L5.0
      'avc1.4d0034', // Main L5.2
      'avc1.4d0033', // Main L5.1
      'avc1.4d003c', // Main L6.0
      'avc1.4d0032', // Main L5.0
      'avc1.42e034', // Constrained Baseline L5.2 (OpenH264)
      'avc1.42e033', // Constrained Baseline L5.1 (OpenH264)
      'avc1.420034', // Baseline L5.2
      'avc1.420033', // Baseline L5.1
      'avc1.420032', // Baseline L5.0
      'hvc1.1.6.L150.B0', // HEVC Main L5.0 (1440p60/4K30)
      'hvc1.1.6.L153.B0', // HEVC Main L5.1 (4K60)
      'hev1.1.6.L150.B0',
      'hev1.1.6.L153.B0',
      'vp09.00.51.08', // VP9 inside MP4 (broad software support)
      'vp09.00.50.08',
      'vp09.00.52.08',
      'vp09.00.41.08',
      'av01.0.09M.08', // AV1 Main L4.1 (1440p30/1080p60)
      'av01.0.12M.08', // AV1 Main L5.0 (1440p60/4K30)
      'av01.0.13M.08', // AV1 Main L5.1 (4K60)
    ];
  }
  return [
    'avc1.64002a', // High L4.2 (1080p60)
    'avc1.640028', // High L4.0 (1080p30)
    'avc1.640033', // High L5.1
    'avc1.4d002a', // Main L4.2
    'avc1.4d0028', // Main L4.0
    'avc1.42e02a', // Constrained Baseline L4.2
    'avc1.42e028', // Constrained Baseline L4.0
    'avc1.42002a', // Baseline L4.2
    'avc1.42001f', // Baseline L3.1
    'hvc1.1.6.L123.B0', // HEVC Main L4.1
    'hvc1.1.6.L120.B0', // HEVC Main L4.0
    'vp09.00.41.08',
    'vp09.00.40.08',
    'av01.0.08M.08',
    'av01.0.09M.08',
  ];
}

export interface VideoExportOptions {
  format: 'mp4' | 'webm';
  width: number;
  height: number;
  fps: number;
  duration: number;
  startTime?: number;
  quality?: VideoQualityPreset;
  hardwareAcceleration?: HardwareAccelerationMode;
  scaleFilter?: ScaleFilterMode;
  backgroundColor?: string;
  renderFrameAt: (time: number) => HTMLCanvasElement | null;
  asyncRenderFrameAt?: (time: number, onPhase?: (phase: string) => void) => Promise<HTMLCanvasElement | null>;
  audioBuffer?: Float32Array | null;
  audioRightBuffer?: Float32Array | null;
  sampleRate?: number;
  maxDurationSec?: number;
  preferredCodec?: 'auto' | 'h264' | 'hevc' | 'vp9' | 'vp8' | 'av1';
  onProgress?: (pct: number, detail?: string) => void;
  signal?: AbortSignal;
}

/**
 * Detects browser/Chromium codec reclamation errors (e.g., idle hardware slot
 * reclaimed during slow renders or background tabs).
 */
export function isCodecReclaimedError(err: unknown): boolean {
  if (!err) return false;
  const obj = typeof err === 'object' ? (err as { name?: unknown; message?: unknown }) : null;
  const name = typeof obj?.name === 'string' ? obj.name : '';
  const msg = typeof obj?.message === 'string' ? obj.message : String(err);
  return /reclaim|inactiv|QuotaExceeded/i.test(`${name} ${msg}`);
}

/**
 * Exports exact-length MP4 or WebM video using WebCodecs + mp4-muxer / webm-muxer
 * (with optional synchronized audio track for audiovisual programs).
 * Uses a zero-copy GPU VideoFrame path when the source canvas already matches
 * even encoder dimensions. Defers encoder configuration until immediately before
 * encoding and automatically retries once with software encoding if Chromium
 * reclaims a hardware codec due to inactivity.
 */
export async function exportVideo(opts: VideoExportOptions): Promise<ExportResult> {
  const evenW = opts.width % 2 === 0 ? opts.width : opts.width + 1;
  const evenH = opts.height % 2 === 0 ? opts.height : opts.height + 1;
  const fps = Math.max(1, Math.min(120, Math.round(opts.fps)));
  const maxDur =
    opts.maxDurationSec !== undefined && Number.isFinite(opts.maxDurationSec) && opts.maxDurationSec > 0
      ? opts.maxDurationSec
      : 30;
  const duration = Math.max(0.2, Math.min(maxDur, opts.duration));
  const totalFrames = Math.max(1, Math.round(duration * fps));

  const throwIfAborted = () => {
    if (opts.signal?.aborted) {
      throw new DOMException('Export cancelled.', 'AbortError');
    }
  };
  throwIfAborted();

  const quality: VideoQualityPreset = opts.quality ?? 'high';
  const targetBitrate = computeVideoBitrate(evenW, evenH, fps, opts.format, quality);

  let stageCanvas: HTMLCanvasElement | null = null;
  let stageCtx: CanvasRenderingContext2D | null = null;
  const startTime = opts.startTime !== undefined && Number.isFinite(opts.startTime) ? Math.max(0, opts.startTime) : 0;
  const bgFill = opts.backgroundColor && opts.backgroundColor !== 'transparent' ? opts.backgroundColor : '#090d14';
  const ensureStage = () => {
    if (!stageCanvas) {
      stageCanvas = document.createElement('canvas');
      stageCanvas.width = evenW;
      stageCanvas.height = evenH;
      stageCtx = stageCanvas.getContext('2d');
      if (!stageCtx) throw new Error('Unable to create offscreen canvas for video export.');
      const smooth = opts.scaleFilter !== 'pixelated';
      stageCtx.imageSmoothingEnabled = smooth;
      stageCtx.imageSmoothingQuality = smooth ? 'high' : 'low';
    }
    return { canvas: stageCanvas, ctx: stageCtx! };
  };

  // Require WebCodecs for exact-length, offline, frame-accurate encoding.
  // Never silently fall back to wall-clock MediaRecorder (which truncates slow renders!).
  const hasWebCodecs =
    typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
  if (!hasWebCodecs) {
    throw new Error(
      `Video export (${opts.format.toUpperCase()}) requires WebCodecs support in this browser or runtime.`
    );
  }

  const wrapCanvas = (srcCanvas: HTMLCanvasElement | null): HTMLCanvasElement => {
    if (!srcCanvas) {
      throw new Error('Frame renderer returned no canvas.');
    }
    if (srcCanvas.width !== evenW || srcCanvas.height !== evenH) {
      const st = ensureStage();
      st.ctx.fillStyle = bgFill;
      st.ctx.fillRect(0, 0, evenW, evenH);
      st.ctx.drawImage(srcCanvas, 0, 0, evenW, evenH);
      return st.canvas;
    }
    return srcCanvas;
  };

  const renderFrameSource = async (t: number, onPhase?: (phase: string) => void): Promise<HTMLCanvasElement> => {
    const srcCanvas = opts.asyncRenderFrameAt
      ? await opts.asyncRenderFrameAt(t, onPhase)
      : opts.renderFrameAt(t);
    return wrapCanvas(srcCanvas);
  };

  const waitForEncoderQueue = async (
    encoder: {
      readonly encodeQueueSize: number;
      readonly state: string;
      addEventListener?: (
        type: 'dequeue',
        listener: () => void,
        options?: AddEventListenerOptions
      ) => void;
    },
    limit: number,
    getErr: () => unknown
  ) => {
    while (encoder.encodeQueueSize > limit) {
      throwIfAborted();
      const err = getErr();
      if (err) throw err;
      if (encoder.state !== 'configured') {
        throw new Error('Media encoder stopped unexpectedly.');
      }
      await new Promise<void>((resolve) => {
        const ac = new AbortController();
        let settled = false;
        const done = () => {
          if (!settled) {
            settled = true;
            ac.abort();
            resolve();
          }
        };
        const timer = setTimeout(done, 16);
        encoder.addEventListener?.(
          'dequeue',
          () => {
            clearTimeout(timer);
            done();
          },
          { once: true, signal: ac.signal }
        );
        opts.signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            done();
          },
          { once: true, signal: ac.signal }
        );
      });
    }
    const err = getErr();
    if (err) throw err;
    if (encoder.state !== 'configured') {
      throw new Error('Media encoder stopped unexpectedly.');
    }
  };

  const probeVideoConfig = async (
    preferSoftware: boolean
  ): Promise<{ config: VideoEncoderConfig; codec: string; usedSoftware: boolean } | null> => {
    const candidates = pickVideoCodecCandidates(opts.format, evenW, evenH, fps, opts.preferredCodec);
    const rawTiers = [
      targetBitrate,
      Math.round(targetBitrate * 0.6),
      Math.min(targetBitrate, 25_000_000),
      Math.min(targetBitrate, 12_000_000),
    ];
    const bitrateTiers = Array.from(
      new Set(rawTiers.map((b) => Math.max(2_000_000, Math.round(b))))
    ).sort((a, b) => b - a);

    const hwModes: Array<'default' | 'prefer-hardware' | 'prefer-software'> = preferSoftware
      ? ['prefer-software']
      : opts.hardwareAcceleration === 'prefer-hardware'
      ? ['prefer-hardware']
      : ['default', 'prefer-hardware', 'prefer-software'];

    // Group MP4 codecs by family, prioritizing explicitly requested codec family when provided
    const avcGroup = candidates.filter((c) => c.startsWith('avc'));
    const hevcGroup = candidates.filter((c) => c.startsWith('hvc') || c.startsWith('hev'));
    const vp9Group = candidates.filter((c) => c.startsWith('vp09') || c.startsWith('vp9'));
    const av1Group = candidates.filter((c) => c.startsWith('av01'));
    const defaultMp4Groups = [avcGroup, hevcGroup, vp9Group, av1Group];
    const prefCodec = opts.preferredCodec;
    const orderedMp4Groups =
      prefCodec === 'hevc' ? [hevcGroup, avcGroup, vp9Group, av1Group]
      : prefCodec === 'vp9' ? [vp9Group, avcGroup, hevcGroup, av1Group]
      : prefCodec === 'av1' ? [av1Group, avcGroup, hevcGroup, vp9Group]
      : defaultMp4Groups;
    const familyGroups: string[][] =
      opts.format === 'mp4'
        ? orderedMp4Groups.filter((g) => g.length > 0)
        : [candidates];

    for (const family of familyGroups) {
      for (const hwMode of hwModes) {
        const baseHw: Partial<VideoEncoderConfig> =
          hwMode === 'prefer-software'
            ? { hardwareAcceleration: 'prefer-software' }
            : hwMode === 'prefer-hardware'
            ? { hardwareAcceleration: 'prefer-hardware' }
            : {};
        for (const codec of family) {
          const isAvc = codec.startsWith('avc');
          const isHevc = codec.startsWith('hvc') || codec.startsWith('hev');
          const codecExtra: Partial<VideoEncoderConfig> =
            opts.format === 'mp4' && isAvc
              ? { avc: { format: 'avc' as const } }
              : opts.format === 'mp4' && isHevc
              ? ({ hevc: { format: 'hevc' } } as Partial<VideoEncoderConfig>)
              : {};
          for (const br of bitrateTiers) {
            const configs: VideoEncoderConfig[] = [
              {
                codec,
                width: evenW,
                height: evenH,
                bitrate: br,
                framerate: fps,
                latencyMode: 'quality',
                bitrateMode: 'variable',
                ...baseHw,
                ...codecExtra,
              },
              {
                codec,
                width: evenW,
                height: evenH,
                bitrate: br,
                framerate: fps,
                ...baseHw,
                ...codecExtra,
              },
            ];
            for (const cfg of configs) {
              try {
                const sup = await VideoEncoder.isConfigSupported(cfg);
                if (sup.supported) {
                  const resolved = sup.config ?? cfg;
                  return {
                    config:
                      hwMode === 'prefer-software'
                        ? { ...resolved, hardwareAcceleration: 'prefer-software' }
                        : resolved,
                    codec,
                    usedSoftware: hwMode === 'prefer-software',
                  };
                }
              } catch {
                // Try next config variant
              }
            }
          }
        }
      }
    }
    return null;
  };

  const encodeWithMode = async (preferSoftware: boolean): Promise<ExportResult> => {
    throwIfAborted();
    const videoSelection = await probeVideoConfig(preferSoftware);
    if (!videoSelection) {
      throw new Error(
        `No supported ${opts.format.toUpperCase()} encoder found for ${evenW}×${evenH} @ ${fps} fps (tried H.264, HEVC, VP9, and AV1). Try lowering resolution or FPS, or switch between MP4 and WebM.`
      );
    }
    const { config: chosenConfig, codec: chosenCodec, usedSoftware } = videoSelection;
    const codecLabel = formatVideoCodecLabel(chosenCodec);
    const mp4VideoCodec = getMp4MuxerVideoCodec(chosenCodec);

    let useAudio = false;
    const audioSr = opts.sampleRate ?? 44100;
    const hasAudioInput = Boolean(opts.audioBuffer && opts.audioBuffer.length > 0);
    const hasStereoInput = Boolean(
      hasAudioInput && opts.audioRightBuffer && opts.audioRightBuffer.length >= (opts.audioBuffer?.length ?? 0)
    );
    let chosenAudioCodec: 'mp4a.40.2' | 'opus' = opts.format === 'mp4' ? 'mp4a.40.2' : 'opus';
    let chosenAudioChannels: 1 | 2 = hasStereoInput ? 2 : 1;
    let chosenAudioSr = opts.format === 'webm' ? 48000 : audioSr < 44100 ? 48000 : audioSr;
    let chosenAudioBitrate = quality === 'master' ? 256_000 : 192_000;

    if (hasAudioInput && typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
      const audioCodecCandidates: Array<'mp4a.40.2' | 'opus'> =
        opts.format === 'webm' ? ['opus'] : ['mp4a.40.2', 'opus'];
      const channelCandidates: Array<1 | 2> = hasStereoInput ? [2, 1] : [1];
      audioOuter: for (const ch of channelCandidates) {
        for (const ac of audioCodecCandidates) {
          const srCandidates =
            ac === 'opus'
              ? [48000]
              : Array.from(new Set([audioSr < 44100 ? 48000 : audioSr, 44100, audioSr]));
          const brCandidates =
            ch === 2
              ? [chosenAudioBitrate, 192_000, 160_000, 128_000]
              : [chosenAudioBitrate, 192_000, 128_000];
          for (const sr of srCandidates) {
            for (const abr of brCandidates) {
              try {
                const aSupport = await AudioEncoder.isConfigSupported({
                  codec: ac,
                  sampleRate: sr,
                  numberOfChannels: ch,
                  bitrate: abr,
                });
                if (aSupport.supported) {
                  useAudio = true;
                  chosenAudioCodec = ac;
                  chosenAudioChannels = ch;
                  chosenAudioSr = sr;
                  chosenAudioBitrate = abr;
                  break audioOuter;
                }
              } catch {
                // Continue probing audio configs
              }
            }
          }
        }
      }
    }

    const isVp9 = chosenCodec.startsWith('vp09') || chosenCodec.startsWith('vp9');
    const mp4Target = opts.format === 'mp4' ? new Mp4ArrayBufferTarget() : null;
    const webmTarget = opts.format === 'webm' ? new WebmArrayBufferTarget() : null;
    const mp4AudioCodec: 'aac' | 'opus' = chosenAudioCodec === 'opus' ? 'opus' : 'aac';

    const muxer =
      opts.format === 'mp4'
        ? new Mp4Muxer({
            target: mp4Target!,
            video: { codec: mp4VideoCodec, width: evenW, height: evenH, frameRate: fps },
            audio: useAudio
              ? { codec: mp4AudioCodec, sampleRate: chosenAudioSr, numberOfChannels: chosenAudioChannels }
              : undefined,
            fastStart: 'in-memory',
          })
        : new WebmMuxer({
            target: webmTarget!,
            video: { codec: isVp9 ? 'V_VP9' : 'V_VP8', width: evenW, height: evenH, frameRate: fps },
            audio: useAudio
              ? { codec: 'A_OPUS', sampleRate: chosenAudioSr, numberOfChannels: chosenAudioChannels }
              : undefined,
          });

    let videoEncoderError: unknown = null;
    let audioEncoderError: unknown = null;
    let videoEncoder: VideoEncoder | null = null;
    let audioEncoder: AudioEncoder | null = null;

    const videoQueueLimit = evenW * evenH >= 2560 * 1440 ? 1 : 2;
    const videoMaxPct = useAudio ? 85 : 98;

    try {
      // Pre-render frame 0 BEFORE configuring VideoEncoder so shader compilation,
      // texture upload, or first-frame GPU warmup cannot leave the codec idle.
      throwIfAborted();
      let lastDetail: string | undefined;
      let currentFramePct = 0;
      let lastPhasePushMs = 0;
      const onPhase = (p: string) => {
        const changed = p !== lastDetail;
        lastDetail = p;
        const now = performance.now();
        if (changed && (now - lastPhasePushMs >= 60 || currentFramePct === 0)) {
          opts.onProgress?.(currentFramePct, p);
          lastPhasePushMs = now;
        }
      };
      const firstFrameSource = await renderFrameSource(startTime, onPhase);
      throwIfAborted();

      videoEncoder = new VideoEncoder({
        output: (chunk, meta) => {
          if (opts.format === 'mp4') {
            let safeMeta = meta;
            if (mp4VideoCodec === 'vp9' && meta?.decoderConfig && !meta.decoderConfig.colorSpace) {
              safeMeta = {
                ...meta,
                decoderConfig: {
                  ...meta.decoderConfig,
                  codec: meta.decoderConfig.codec || chosenCodec,
                  colorSpace: {
                    primaries: 'bt709',
                    transfer: 'bt709',
                    matrix: 'bt709',
                    fullRange: false,
                  },
                },
              };
            }
            (muxer as Mp4Muxer<Mp4ArrayBufferTarget>).addVideoChunk(chunk, safeMeta);
          } else {
            (muxer as WebmMuxer<WebmArrayBufferTarget>).addVideoChunk(chunk, meta);
          }
        },
        error: (e) => {
          videoEncoderError = e;
          if (!preferSoftware && isCodecReclaimedError(e)) {
            console.warn('VideoEncoder reclaimed; retrying with software encoding:', e);
          } else {
            console.error('VideoEncoder error:', e);
          }
        },
      });

      videoEncoder.configure(chosenConfig);

      // Encode video frames offline at exact timestamps (zero-copy when canvas matches even dims)
      let lastYieldMs = performance.now();
      for (let f = 0; f < totalFrames; f++) {
        throwIfAborted();
        currentFramePct = Math.round((f / totalFrames) * videoMaxPct);
        if (f > 0) {
          await waitForEncoderQueue(videoEncoder, videoQueueLimit, () => videoEncoderError);
        } else if (videoEncoderError) {
          throw videoEncoderError;
        }
        const frameSource = f === 0 ? firstFrameSource : await renderFrameSource(startTime + f / fps, onPhase);
        if (videoEncoderError) throw videoEncoderError;
        const frame = new VideoFrame(frameSource, {
          timestamp: Math.round((f * 1_000_000) / fps),
          duration: Math.round(1_000_000 / fps),
        });
        videoEncoder.encode(frame, { keyFrame: f % fps === 0 });
        frame.close();

        const nowMs = performance.now();
        const shouldYield = nowMs - lastYieldMs >= 20 || f === totalFrames - 1;
        if (shouldYield) {
          opts.onProgress?.(
            Math.round(((f + 1) / totalFrames) * videoMaxPct),
            lastDetail ?? codecLabel
          );
          await yieldMacrotask();
          lastYieldMs = performance.now();
        }
      }
      throwIfAborted();
      await videoEncoder.flush();
      if (videoEncoderError) throw videoEncoderError;
      videoEncoder.close();
      videoEncoder = null;

      // Create & configure AudioEncoder ONLY after video finishes so it never sits
      // idle across the entire video render loop (which can trigger reclamation).
      if (useAudio && opts.audioBuffer) {
        throwIfAborted();
        const isStereo = chosenAudioChannels === 2 && Boolean(opts.audioRightBuffer);
        const pcmL = resampleLinear(opts.audioBuffer, audioSr, chosenAudioSr);
        const pcmR =
          isStereo && opts.audioRightBuffer
            ? resampleLinear(opts.audioRightBuffer, audioSr, chosenAudioSr)
            : null;
        audioEncoder = new AudioEncoder({
          output: (chunk, meta) => {
            if (opts.format === 'mp4') {
              (muxer as Mp4Muxer<Mp4ArrayBufferTarget>).addAudioChunk(chunk, meta);
            } else {
              (muxer as WebmMuxer<WebmArrayBufferTarget>).addAudioChunk(chunk, meta);
            }
          },
          error: (e) => {
            audioEncoderError = e;
            if (!preferSoftware && isCodecReclaimedError(e)) {
              console.warn('AudioEncoder reclaimed; retrying with software encoding:', e);
            } else {
              console.error('AudioEncoder error:', e);
            }
          },
        });
        audioEncoder.configure({
          codec: chosenAudioCodec,
          sampleRate: chosenAudioSr,
          numberOfChannels: chosenAudioChannels,
          bitrate: chosenAudioBitrate,
        });

        const chunkLen = 1024;
        const totalSamples = pcmR ? Math.min(pcmL.length, pcmR.length) : pcmL.length;
        const audioDetail = isStereo ? 'Encoding stereo audio' : 'Encoding audio';
        opts.onProgress?.(85, audioDetail);
        let lastAudioYieldMs = performance.now();
        let chunkCount = 0;
        for (let i = 0; i < totalSamples; i += chunkLen) {
          throwIfAborted();
          await waitForEncoderQueue(audioEncoder, 16, () => audioEncoderError);
          const count = Math.min(chunkLen, totalSamples - i);
          const data = pcmR
            ? new AudioData({
                format: 'f32-planar',
                sampleRate: chosenAudioSr,
                numberOfFrames: count,
                numberOfChannels: 2,
                timestamp: Math.round((i / chosenAudioSr) * 1_000_000),
                data: packPlanarStereoAudioData(pcmL, pcmR, i, count),
              })
            : new AudioData({
                format: 'f32',
                sampleRate: chosenAudioSr,
                numberOfFrames: count,
                numberOfChannels: 1,
                timestamp: Math.round((i / chosenAudioSr) * 1_000_000),
                data: pcmL.slice(i, i + count),
              });
          audioEncoder.encode(data);
          data.close();
          chunkCount++;
          const nowMs = performance.now();
          if (chunkCount % 32 === 0 || nowMs - lastAudioYieldMs >= 20) {
            const frac = Math.min(1, (i + count) / Math.max(1, totalSamples));
            opts.onProgress?.(Math.round(85 + frac * 12), audioDetail);
            await yieldMacrotask();
            lastAudioYieldMs = performance.now();
          }
        }
        throwIfAborted();
        await audioEncoder.flush();
        if (audioEncoderError) throw audioEncoderError;
        audioEncoder.close();
        audioEncoder = null;
        opts.onProgress?.(98, audioDetail);
      }

      muxer.finalize();
      opts.onProgress?.(100);

      const buf = opts.format === 'mp4' ? mp4Target!.buffer : webmTarget!.buffer;
      if (!buf || buf.byteLength < 512) {
        throw new Error(
          `Video export produced an empty or incomplete ${opts.format.toUpperCase()} file (${buf?.byteLength ?? 0} bytes).`
        );
      }
      const mime = opts.format === 'mp4' ? 'video/mp4' : 'video/webm';
      return {
        blob: new Blob([buf], { type: mime }),
        ext: opts.format,
        mime,
      };
    } catch (innerErr) {
      try {
        if (videoEncoder && videoEncoder.state !== 'closed') videoEncoder.close();
      } catch {
        /* ignore */
      }
      try {
        if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
      } catch {
        /* ignore */
      }
      if (opts.signal?.aborted) {
        throw new DOMException('Export cancelled.', 'AbortError');
      }
      const primaryErr = videoEncoderError ?? audioEncoderError ?? innerErr;
      if (!usedSoftware && !preferSoftware && isCodecReclaimedError(primaryErr)) {
        opts.onProgress?.(0, 'Retrying on CPU');
        return await encodeWithMode(true);
      }
      if (videoEncoderError) {
        throw new Error(
          `Video encoding failed: ${String((videoEncoderError as Error)?.message ?? videoEncoderError)}`
        );
      }
      if (audioEncoderError) {
        throw new Error(
          `Audio encoding failed: ${String((audioEncoderError as Error)?.message ?? audioEncoderError)}`
        );
      }
      if (innerErr instanceof Error) throw innerErr;
      throw new Error(`Video encoding failed: ${String(innerErr)}`);
    }
  };

  return await encodeWithMode(opts.hardwareAcceleration === 'prefer-software');
}

export function encodeGlslFile(glslSource: string): ExportResult {
  return {
    blob: new Blob([glslSource], { type: 'text/plain;charset=utf-8' }),
    ext: 'frag',
    mime: 'text/plain',
  };
}

export interface GifExportOptions {
  width: number;
  height: number;
  fps: number;
  duration: number;
  startTime?: number;
  backgroundColor?: string;
  renderFrameAt: (time: number) => HTMLCanvasElement | null;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}

export async function exportAnimatedGif(opts: GifExportOptions): Promise<ExportResult> {
  // Keep GIF capture crisp and responsive (cap longest edge at 640px, max 150 frames)
  const maxEdge = 640;
  const scale = Math.min(1, maxEdge / Math.max(1, opts.width, opts.height));
  const targetW = Math.max(16, Math.round(opts.width * scale));
  const targetH = Math.max(16, Math.round(opts.height * scale));
  const gifFps = Math.max(6, Math.min(20, Math.round(opts.fps)));
  const duration = Math.max(0.25, Math.min(8, opts.duration));
  const startTime = opts.startTime !== undefined && Number.isFinite(opts.startTime) ? Math.max(0, opts.startTime) : 0;
  const bgFill = opts.backgroundColor && opts.backgroundColor !== 'transparent' ? opts.backgroundColor : '#090d14';
  const totalFrames = Math.max(2, Math.min(150, Math.round(duration * gifFps)));
  const delayCs = Math.max(2, Math.round(100 / gifFps));

  const stage = document.createElement('canvas');
  stage.width = targetW;
  stage.height = targetH;
  const ctx = stage.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Unable to create canvas for GIF encoding.');

  const frames: Array<{ rgba: Uint8ClampedArray; delayCs: number }> = [];
  let lastYieldMs = performance.now();
  for (let i = 0; i < totalFrames; i++) {
    if (opts.signal?.aborted) {
      throw new DOMException('Export cancelled.', 'AbortError');
    }
    const t = startTime + (i / totalFrames) * duration;
    const src = opts.renderFrameAt(t);
    if (!src) continue;
    ctx.fillStyle = bgFill;
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(src, 0, 0, targetW, targetH);
    const img = ctx.getImageData(0, 0, targetW, targetH);
    frames.push({ rgba: new Uint8ClampedArray(img.data), delayCs });
    const nowMs = performance.now();
    if (nowMs - lastYieldMs >= 20 || i === totalFrames - 1) {
      opts.onProgress?.(Math.round(((i + 1) / totalFrames) * 65));
      await yieldMacrotask();
      lastYieldMs = performance.now();
    }
  }

  if (opts.signal?.aborted) {
    throw new DOMException('Export cancelled.', 'AbortError');
  }
  opts.onProgress?.(75);
  await yieldMacrotask();
  const bytes = encodeAnimatedGifBytes({
    width: targetW,
    height: targetH,
    frames,
    defaultDelayCs: delayCs,
    loopCount: 0,
  });
  opts.onProgress?.(100);
  return {
    blob: new Blob([bytes as BlobPart], { type: 'image/gif' }),
    ext: 'gif',
    mime: 'image/gif',
  };
}

export interface SpriteSheetExportOptions {
  width: number;
  height: number;
  duration: number;
  startTime?: number;
  backgroundColor?: string;
  frameCount?: number;
  renderFrameAt: (time: number) => HTMLCanvasElement | null;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}

export async function exportSpriteSheet(opts: SpriteSheetExportOptions): Promise<ExportResult> {
  const count = Math.max(4, Math.min(36, Math.round(opts.frameCount ?? 16)));
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const maxCell = 320;
  const scale = Math.min(1, maxCell / Math.max(1, opts.width, opts.height));
  const cellW = Math.max(32, Math.round(opts.width * scale));
  const cellH = Math.max(32, Math.round(opts.height * scale));
  const startTime = opts.startTime !== undefined && Number.isFinite(opts.startTime) ? Math.max(0, opts.startTime) : 0;
  const bgFill = opts.backgroundColor && opts.backgroundColor !== 'transparent' ? opts.backgroundColor : '#090d14';
  const sheet = document.createElement('canvas');
  sheet.width = cols * cellW;
  sheet.height = rows * cellH;
  const ctx = sheet.getContext('2d');
  if (!ctx) throw new Error('Unable to create sprite sheet canvas.');
  ctx.fillStyle = bgFill;
  ctx.fillRect(0, 0, sheet.width, sheet.height);

  let lastYieldMs = performance.now();
  for (let i = 0; i < count; i++) {
    if (opts.signal?.aborted) {
      throw new DOMException('Export cancelled.', 'AbortError');
    }
    const t = startTime + (count > 1 ? (i / count) * opts.duration : 0);
    const src = opts.renderFrameAt(t);
    if (src) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      ctx.drawImage(src, col * cellW, row * cellH, cellW, cellH);
    }
    const nowMs = performance.now();
    if (nowMs - lastYieldMs >= 20 || i === count - 1) {
      opts.onProgress?.(Math.round(((i + 1) / count) * 90));
      await yieldMacrotask();
      lastYieldMs = performance.now();
    }
  }
  const result = await encodeRasterFromCanvas(sheet, 'png', { backgroundColor: bgFill });
  opts.onProgress?.(100);
  return result;
}
