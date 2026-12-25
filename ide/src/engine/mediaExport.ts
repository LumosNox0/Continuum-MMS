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

/** Linearly resamples mono float PCM between sample rates to avoid aliasing artifacts. */
export function resampleLinear(
  samples: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate || samples.length <= 1) return samples;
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

export function encodeWav16Bit(samples: Float32Array, sampleRate: number): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = samples.length * 2;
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
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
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
  signal?: AbortSignal
): Promise<ExportResult> {
  const validRates = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];
  let encSr = sampleRate;
  if (!validRates.includes(encSr)) {
    encSr = validRates.reduce((prev, curr) =>
      Math.abs(curr - sampleRate) < Math.abs(prev - sampleRate) ? curr : prev
    );
  }

  const pcmSrc = resampleLinear(samples, sampleRate, encSr);

  const int16 = new Int16Array(pcmSrc.length);
  for (let i = 0; i < pcmSrc.length; i++) {
    const s = Math.max(-1, Math.min(1, pcmSrc[i]));
    int16[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }

  const encoder = new Mp3Encoder(1, encSr, kbps);
  const chunks: Uint8Array[] = [];
  const blockSize = 1152;
  let lastYield = typeof performance !== 'undefined' ? performance.now() : 0;
  for (let i = 0; i < int16.length; i += blockSize) {
    if (signal?.aborted) {
      throw new DOMException('Export cancelled.', 'AbortError');
    }
    const chunk = int16.subarray(i, Math.min(int16.length, i + blockSize));
    const buf = encoder.encodeBuffer(chunk);
    if (buf.length > 0) chunks.push(new Uint8Array(buf));
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    if (now - lastYield >= 24 || i % (blockSize * 24) === 0) {
      onProgress?.(Math.round((i / int16.length) * 100));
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

export function encodeWav(samples: Float32Array, sampleRate: number): ExportResult {
  return {
    blob: encodeWav16Bit(samples, sampleRate),
    ext: 'wav',
    mime: 'audio/wav',
  };
}

export function encodeRasterFromCanvas(
  canvas: HTMLCanvasElement,
  format: 'png' | 'jpg' | 'webp'
): Promise<ExportResult> {
  const mime =
    format === 'jpg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
  const quality = format === 'png' ? undefined : format === 'webp' ? 0.98 : 0.97;

  let targetCanvas = canvas;
  if (format === 'jpg') {
    const off = document.createElement('canvas');
    off.width = canvas.width;
    off.height = canvas.height;
    const ctx = off.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#090d14';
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

export interface ExportResolutionOverride {
  preset: 'source' | '1080p' | '1440p' | '4k' | '2x';
  supersample: 1 | 2 | 4;
  quality?: VideoQualityPreset;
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
  const sw = Math.max(16, Math.round(sourceWidth));
  const sh = Math.max(16, Math.round(sourceHeight));
  const aspect = sw / sh;
  const preset = override?.preset ?? 'source';
  const requestedSs: 1 | 2 | 4 = override?.supersample ?? 1;

  let tw = sw;
  let th = sh;
  if (preset === '2x') {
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

  const maxAllowed = Math.max(256, Math.min(8192, Math.floor(maxGpuDim)));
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
  // Slightly temper scaling at high frame rates while preserving crisp per-frame fidelity
  const raw = Math.max(1, width) * Math.max(1, height) * Math.pow(Math.max(1, fps), 0.92) * bppBase;
  return Math.round(Math.max(minBps, Math.min(maxBps, raw)));
}

/**
 * Ordered WebCodecs codec candidates favoring H.264 High/Main Profile at a level
 * capable of the requested resolution (up to 4K/8K) and VP9 before VP8.
 */
export function pickVideoCodecCandidates(
  format: 'mp4' | 'webm',
  width: number,
  height: number,
  fps: number
): string[] {
  const pixels = width * height;
  const lumaRate = pixels * fps;
  if (format === 'webm') {
    if (pixels > 3840 * 2160 || lumaRate > 250_000_000) {
      return ['vp09.00.52.08', 'vp09.00.51.08', 'vp09.00.50.08', 'vp8'];
    }
    if (pixels > 1920 * 1088) {
      return ['vp09.00.51.08', 'vp09.00.50.08', 'vp09.00.41.08', 'vp8'];
    }
    return ['vp09.00.41.08', 'vp09.00.40.08', 'vp09.00.31.08', 'vp09.00.51.08', 'vp8'];
  }
  // H.264 High (64) -> Main (4d) -> Baseline (42) at appropriate levels
  if (pixels > 3840 * 2160 || lumaRate > 530_000_000) {
    return [
      'avc1.64003c', // High L6.0
      'avc1.640034', // High L5.2
      'avc1.640033', // High L5.1
      'avc1.4d0034', // Main L5.2
      'avc1.4d0033', // Main L5.1
    ];
  }
  if (pixels > 1920 * 1088 || lumaRate > 125_000_000) {
    return [
      'avc1.640034', // High L5.2 (4K60)
      'avc1.640033', // High L5.1 (4K30)
      'avc1.640032', // High L5.0
      'avc1.4d0034', // Main L5.2
      'avc1.4d0033', // Main L5.1
      'avc1.4d0032', // Main L5.0
      'avc1.420033', // Baseline L5.1
    ];
  }
  return [
    'avc1.64002a', // High L4.2 (1080p60)
    'avc1.640028', // High L4.0 (1080p30)
    'avc1.640033', // High L5.1
    'avc1.4d002a', // Main L4.2
    'avc1.4d0028', // Main L4.0
    'avc1.42002a', // Baseline L4.2
    'avc1.42001f', // Baseline L3.1
  ];
}

export interface VideoExportOptions {
  format: 'mp4' | 'webm';
  width: number;
  height: number;
  fps: number;
  duration: number;
  quality?: VideoQualityPreset;
  renderFrameAt: (time: number) => HTMLCanvasElement | null;
  audioBuffer?: Float32Array | null;
  sampleRate?: number;
  onProgress?: (pct: number) => void;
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
  const duration = Math.max(0.2, Math.min(30, opts.duration));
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
  const ensureStage = () => {
    if (!stageCanvas) {
      stageCanvas = document.createElement('canvas');
      stageCanvas.width = evenW;
      stageCanvas.height = evenH;
      stageCtx = stageCanvas.getContext('2d');
      if (!stageCtx) throw new Error('Unable to create offscreen canvas for video export.');
      stageCtx.imageSmoothingEnabled = true;
      stageCtx.imageSmoothingQuality = 'high';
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

  const renderFrameSource = (t: number): HTMLCanvasElement => {
    const srcCanvas = opts.renderFrameAt(t);
    if (!srcCanvas) {
      throw new Error('Frame renderer returned no canvas.');
    }
    if (srcCanvas.width !== evenW || srcCanvas.height !== evenH) {
      const st = ensureStage();
      st.ctx.fillStyle = '#090d14';
      st.ctx.fillRect(0, 0, evenW, evenH);
      st.ctx.drawImage(srcCanvas, 0, 0, evenW, evenH);
      return st.canvas;
    }
    return srcCanvas;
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
  ): Promise<{ config: VideoEncoderConfig; codec: string } | null> => {
    const candidates = pickVideoCodecCandidates(opts.format, evenW, evenH, fps);
    const bitrateTiers = [targetBitrate, Math.round(targetBitrate * 0.6)];

    for (const codec of candidates) {
      for (const br of bitrateTiers) {
        const baseHw = preferSoftware ? { hardwareAcceleration: 'prefer-software' as const } : {};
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
            ...(opts.format === 'mp4' ? { avc: { format: 'avc' as const } } : {}),
          },
          {
            codec,
            width: evenW,
            height: evenH,
            bitrate: br,
            framerate: fps,
            ...baseHw,
            ...(opts.format === 'mp4' ? { avc: { format: 'avc' as const } } : {}),
          },
        ];
        for (const cfg of configs) {
          try {
            const sup = await VideoEncoder.isConfigSupported(cfg);
            if (sup.supported) {
              const resolved = sup.config ?? cfg;
              return {
                config: preferSoftware
                  ? { ...resolved, hardwareAcceleration: 'prefer-software' }
                  : resolved,
                codec,
              };
            }
          } catch {
            // Try next config variant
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
        `No supported ${opts.format.toUpperCase()} encoder found for ${evenW}×${evenH} @ ${fps} fps. Try a lower resolution or switch between MP4 and WebM.`
      );
    }
    const { config: chosenConfig, codec: chosenCodec } = videoSelection;

    let useAudio = false;
    const audioSr = opts.sampleRate ?? 44100;
    const hasAudioInput = Boolean(opts.audioBuffer && opts.audioBuffer.length > 0);
    const audioCodec = opts.format === 'mp4' ? 'mp4a.40.2' : 'opus';
    let chosenAudioSr = opts.format === 'webm' ? 48000 : audioSr < 44100 ? 48000 : audioSr;
    let chosenAudioBitrate = quality === 'master' ? 256_000 : 192_000;

    if (hasAudioInput && typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
      const srCandidates =
        opts.format === 'webm'
          ? [48000]
          : Array.from(new Set([chosenAudioSr, 44100, audioSr]));
      const brCandidates = [chosenAudioBitrate, 192_000, 128_000];
      audioOuter: for (const sr of srCandidates) {
        for (const abr of brCandidates) {
          try {
            const aSupport = await AudioEncoder.isConfigSupported({
              codec: audioCodec,
              sampleRate: sr,
              numberOfChannels: 1,
              bitrate: abr,
            });
            if (aSupport.supported) {
              useAudio = true;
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

    const isVp9 = chosenCodec.startsWith('vp09') || chosenCodec.startsWith('vp9');
    const mp4Target = opts.format === 'mp4' ? new Mp4ArrayBufferTarget() : null;
    const webmTarget = opts.format === 'webm' ? new WebmArrayBufferTarget() : null;

    const muxer =
      opts.format === 'mp4'
        ? new Mp4Muxer({
            target: mp4Target!,
            video: { codec: 'avc', width: evenW, height: evenH },
            audio: useAudio
              ? { codec: 'aac', sampleRate: chosenAudioSr, numberOfChannels: 1 }
              : undefined,
            fastStart: 'in-memory',
          })
        : new WebmMuxer({
            target: webmTarget!,
            video: { codec: isVp9 ? 'V_VP9' : 'V_VP8', width: evenW, height: evenH, frameRate: fps },
            audio: useAudio
              ? { codec: 'A_OPUS', sampleRate: chosenAudioSr, numberOfChannels: 1 }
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
      const firstFrameSource = renderFrameSource(0);
      throwIfAborted();

      videoEncoder = new VideoEncoder({
        output: (chunk, meta) => {
          if (opts.format === 'mp4') {
            (muxer as Mp4Muxer<Mp4ArrayBufferTarget>).addVideoChunk(chunk, meta);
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
        if (f > 0) {
          await waitForEncoderQueue(videoEncoder, videoQueueLimit, () => videoEncoderError);
        } else if (videoEncoderError) {
          throw videoEncoderError;
        }
        const frameSource = f === 0 ? firstFrameSource : renderFrameSource(f / fps);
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
          opts.onProgress?.(Math.round(((f + 1) / totalFrames) * videoMaxPct));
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
        const pcm = resampleLinear(opts.audioBuffer, audioSr, chosenAudioSr);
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
          codec: audioCodec,
          sampleRate: chosenAudioSr,
          numberOfChannels: 1,
          bitrate: chosenAudioBitrate,
        });

        const chunkLen = 1024;
        const totalSamples = pcm.length;
        let lastAudioYieldMs = performance.now();
        let chunkCount = 0;
        for (let i = 0; i < totalSamples; i += chunkLen) {
          throwIfAborted();
          await waitForEncoderQueue(audioEncoder, 16, () => audioEncoderError);
          const slice = pcm.slice(i, Math.min(totalSamples, i + chunkLen));
          const data = new AudioData({
            format: 'f32',
            sampleRate: chosenAudioSr,
            numberOfFrames: slice.length,
            numberOfChannels: 1,
            timestamp: Math.round((i / chosenAudioSr) * 1_000_000),
            data: slice,
          });
          audioEncoder.encode(data);
          data.close();
          chunkCount++;
          const nowMs = performance.now();
          if (chunkCount % 32 === 0 || nowMs - lastAudioYieldMs >= 20) {
            const frac = Math.min(1, (i + chunkLen) / Math.max(1, totalSamples));
            opts.onProgress?.(Math.round(85 + frac * 12));
            await yieldMacrotask();
            lastAudioYieldMs = performance.now();
          }
        }
        throwIfAborted();
        await audioEncoder.flush();
        if (audioEncoderError) throw audioEncoderError;
        audioEncoder.close();
        audioEncoder = null;
        opts.onProgress?.(98);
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
      if (!preferSoftware && isCodecReclaimedError(primaryErr)) {
        opts.onProgress?.(0);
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

  return await encodeWithMode(false);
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
    const frameStartMs = performance.now();
    const t = (i / totalFrames) * duration;
    const src = opts.renderFrameAt(t);
    if (!src) continue;
    ctx.fillStyle = '#090d14';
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
  const sheet = document.createElement('canvas');
  sheet.width = cols * cellW;
  sheet.height = rows * cellH;
  const ctx = sheet.getContext('2d');
  if (!ctx) throw new Error('Unable to create sprite sheet canvas.');
  ctx.fillStyle = '#090d14';
  ctx.fillRect(0, 0, sheet.width, sheet.height);

  let lastYieldMs = performance.now();
  for (let i = 0; i < count; i++) {
    if (opts.signal?.aborted) {
      throw new DOMException('Export cancelled.', 'AbortError');
    }
    const frameStartMs = performance.now();
    const t = count > 1 ? (i / count) * opts.duration : 0;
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
  const result = await encodeRasterFromCanvas(sheet, 'png');
  opts.onProgress?.(100);
  return result;
}
