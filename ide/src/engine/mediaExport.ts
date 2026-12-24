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

export async function encodeMp3(
  samples: Float32Array,
  sampleRate: number,
  kbps = 192,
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

  let pcmSrc = samples;
  if (encSr !== sampleRate && samples.length > 1) {
    const ratio = sampleRate / encSr;
    const outLen = Math.max(1, Math.floor(samples.length / ratio));
    pcmSrc = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const idx = Math.min(samples.length - 1, Math.floor(i * ratio));
      pcmSrc[i] = samples[idx];
    }
  }

  const int16 = new Int16Array(pcmSrc.length);
  for (let i = 0; i < pcmSrc.length; i++) {
    const s = Math.max(-1, Math.min(1, pcmSrc[i]));
    int16[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }

  const encoder = new Mp3Encoder(1, encSr, kbps);
  const chunks: Uint8Array[] = [];
  const blockSize = 1152;
  for (let i = 0; i < int16.length; i += blockSize) {
    if (signal?.aborted) {
      throw new DOMException('Export cancelled.', 'AbortError');
    }
    const chunk = int16.subarray(i, Math.min(int16.length, i + blockSize));
    const buf = encoder.encodeBuffer(chunk);
    if (buf.length > 0) chunks.push(new Uint8Array(buf));
    if (onProgress && i % (blockSize * 12) === 0) {
      onProgress(Math.round((i / int16.length) * 100));
      await new Promise((r) => setTimeout(r, 0));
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
  const quality = format === 'png' ? undefined : 0.92;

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

export interface ExportResolutionOverride {
  preset: 'source' | '1080p' | '1440p' | '4k' | '2x';
  supersample: 1 | 2 | 4;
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

export interface VideoExportOptions {
  format: 'mp4' | 'webm';
  width: number;
  height: number;
  fps: number;
  duration: number;
  renderFrameAt: (time: number) => HTMLCanvasElement | null;
  audioBuffer?: Float32Array | null;
  sampleRate?: number;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}

/**
 * Exports exact-length MP4 or WebM video using WebCodecs + mp4-muxer / webm-muxer
 * (with optional synchronized audio track for audiovisual programs).
 * Uses a zero-copy GPU VideoFrame path when the source canvas already matches
 * even encoder dimensions. Falls back cleanly to MediaRecorder if unavailable.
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

  let stageCanvas: HTMLCanvasElement | null = null;
  let stageCtx: CanvasRenderingContext2D | null = null;
  const ensureStage = () => {
    if (!stageCanvas) {
      stageCanvas = document.createElement('canvas');
      stageCanvas.width = evenW;
      stageCanvas.height = evenH;
      stageCtx = stageCanvas.getContext('2d');
      if (!stageCtx) throw new Error('Unable to create offscreen canvas for video export.');
    }
    return { canvas: stageCanvas, ctx: stageCtx! };
  };

  // Try WebCodecs first for offline, frame-accurate GPU-backed encoding
  const hasWebCodecs =
    typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

  if (hasWebCodecs) {
    try {
      const videoCodec = opts.format === 'mp4' ? 'avc1.42001f' : 'vp8';
      const bitrate = Math.max(1_000_000, Math.min(8_000_000, evenW * evenH * fps * 0.15));
      const vSupport = await VideoEncoder.isConfigSupported({
        codec: videoCodec,
        width: evenW,
        height: evenH,
        bitrate,
        framerate: fps,
      });

      if (vSupport.supported) {
        let useAudio = false;
        const audioSr = opts.sampleRate ?? 44100;
        const hasAudioInput = Boolean(opts.audioBuffer && opts.audioBuffer.length > 0);
        const audioCodec = opts.format === 'mp4' ? 'mp4a.40.2' : 'opus';

        if (hasAudioInput && typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
          try {
            const aSupport = await AudioEncoder.isConfigSupported({
              codec: audioCodec,
              sampleRate: opts.format === 'webm' ? 48000 : audioSr,
              numberOfChannels: 1,
              bitrate: 128_000,
            });
            useAudio = Boolean(aSupport.supported);
          } catch {
            useAudio = false;
          }
        }

        const mp4Target = opts.format === 'mp4' ? new Mp4ArrayBufferTarget() : null;
        const webmTarget = opts.format === 'webm' ? new WebmArrayBufferTarget() : null;

        const muxer =
          opts.format === 'mp4'
            ? new Mp4Muxer({
                target: mp4Target!,
                video: { codec: 'avc', width: evenW, height: evenH },
                audio: useAudio ? { codec: 'aac', sampleRate: audioSr, numberOfChannels: 1 } : undefined,
                fastStart: 'in-memory',
              })
            : new WebmMuxer({
                target: webmTarget!,
                video: { codec: 'V_VP8', width: evenW, height: evenH, frameRate: fps },
                audio: useAudio ? { codec: 'A_OPUS', sampleRate: 48000, numberOfChannels: 1 } : undefined,
              });

        const videoEncoder = new VideoEncoder({
          output: (chunk, meta) => {
            if (opts.format === 'mp4') {
              (muxer as Mp4Muxer<Mp4ArrayBufferTarget>).addVideoChunk(chunk, meta);
            } else {
              (muxer as WebmMuxer<WebmArrayBufferTarget>).addVideoChunk(chunk, meta);
            }
          },
          error: (e) => {
            console.error('VideoEncoder error:', e);
          },
        });

        videoEncoder.configure({
          codec: videoCodec,
          width: evenW,
          height: evenH,
          bitrate,
          framerate: fps,
        });

        let audioEncoder: AudioEncoder | null = null;
        if (useAudio && opts.audioBuffer) {
          audioEncoder = new AudioEncoder({
            output: (chunk, meta) => {
              if (opts.format === 'mp4') {
                (muxer as Mp4Muxer<Mp4ArrayBufferTarget>).addAudioChunk(chunk, meta);
              } else {
                (muxer as WebmMuxer<WebmArrayBufferTarget>).addAudioChunk(chunk, meta);
              }
            },
            error: (e) => {
              console.error('AudioEncoder error:', e);
            },
          });
          const encSr = opts.format === 'webm' ? 48000 : audioSr;
          audioEncoder.configure({
            codec: audioCodec,
            sampleRate: encSr,
            numberOfChannels: 1,
            bitrate: 128_000,
          });
        }

        try {
          // Encode video frames offline at exact timestamps (zero-copy when canvas matches even dims)
          for (let f = 0; f < totalFrames; f++) {
            throwIfAborted();
            const t = f / fps;
            const srcCanvas = opts.renderFrameAt(t);
            if (!srcCanvas) {
              throw new Error('Frame renderer returned no canvas.');
            }
            let frameSource: HTMLCanvasElement = srcCanvas;
            if (srcCanvas.width !== evenW || srcCanvas.height !== evenH) {
              const st = ensureStage();
              st.ctx.fillStyle = '#090d14';
              st.ctx.fillRect(0, 0, evenW, evenH);
              st.ctx.drawImage(srcCanvas, 0, 0, opts.width, opts.height);
              frameSource = st.canvas;
            }
            const frame = new VideoFrame(frameSource, {
              timestamp: Math.round((f * 1_000_000) / fps),
              duration: Math.round(1_000_000 / fps),
            });
            videoEncoder.encode(frame, { keyFrame: f % fps === 0 });
            frame.close();

            if (f % 4 === 0 || f === totalFrames - 1) {
              opts.onProgress?.(Math.round(((f + 1) / totalFrames) * (useAudio ? 85 : 98)));
              await new Promise((r) => setTimeout(r, 0));
            }
          }
          await videoEncoder.flush();
          videoEncoder.close();

          if (audioEncoder && opts.audioBuffer) {
            throwIfAborted();
            const encSr = opts.format === 'webm' ? 48000 : audioSr;
            let pcm = opts.audioBuffer;
            if (encSr !== audioSr && pcm.length > 1) {
              const ratio = audioSr / encSr;
              const outLen = Math.max(1, Math.floor(pcm.length / ratio));
              const resampled = new Float32Array(outLen);
              for (let i = 0; i < outLen; i++) {
                resampled[i] = pcm[Math.min(pcm.length - 1, Math.floor(i * ratio))];
              }
              pcm = resampled;
            }
            const chunkLen = 1024;
            for (let i = 0; i < pcm.length; i += chunkLen) {
              throwIfAborted();
              const slice = pcm.slice(i, Math.min(pcm.length, i + chunkLen));
              const data = new AudioData({
                format: 'f32',
                sampleRate: encSr,
                numberOfFrames: slice.length,
                numberOfChannels: 1,
                timestamp: Math.round((i / encSr) * 1_000_000),
                data: slice,
              });
              audioEncoder.encode(data);
              data.close();
            }
            await audioEncoder.flush();
            audioEncoder.close();
            opts.onProgress?.(98);
          }

          muxer.finalize();
          opts.onProgress?.(100);

          const buf = opts.format === 'mp4' ? mp4Target!.buffer : webmTarget!.buffer;
          const mime = opts.format === 'mp4' ? 'video/mp4' : 'video/webm';
          return {
            blob: new Blob([buf], { type: mime }),
            ext: opts.format,
            mime,
          };
        } catch (innerErr) {
          try { if (videoEncoder.state !== 'closed') videoEncoder.close(); } catch { /* ignore */ }
          try { if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close(); } catch { /* ignore */ }
          throw innerErr;
        }
      }
    } catch (err) {
      if (opts.signal?.aborted) {
        throw new DOMException('Export cancelled.', 'AbortError');
      }
      // Fall through to MediaRecorder fallback on encoder/codec errors
    }
  }

  throwIfAborted();

  // Fallback: real-time MediaRecorder capture
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video encoding is not supported in this runtime.');
  }

  const st = ensureStage();
  const preferredMimes =
    opts.format === 'mp4'
      ? ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
      : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const pickedMime =
    preferredMimes.find((m) => MediaRecorder.isTypeSupported(m)) ?? 'video/webm';
  const actualExt = pickedMime.includes('mp4') ? 'mp4' : 'webm';

  const stream = st.canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, { mimeType: pickedMime });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<ExportResult>((resolve, reject) => {
    recorder.onstop = () => {
      if (opts.signal?.aborted) {
        reject(new DOMException('Export cancelled.', 'AbortError'));
        return;
      }
      opts.onProgress?.(100);
      resolve({
        blob: new Blob(chunks, { type: pickedMime }),
        ext: actualExt,
        mime: pickedMime,
      });
    };
  });

  recorder.start();
  const startMs = performance.now();
  await new Promise<void>((resolve) => {
    const step = () => {
      if (opts.signal?.aborted) {
        resolve();
        return;
      }
      const elapsed = (performance.now() - startMs) / 1000;
      const clamped = Math.min(duration, elapsed);
      const src = opts.renderFrameAt(clamped);
      if (src) {
        st.ctx.fillStyle = '#090d14';
        st.ctx.fillRect(0, 0, evenW, evenH);
        st.ctx.drawImage(src, 0, 0, opts.width, opts.height);
      }
      opts.onProgress?.(Math.min(99, Math.round((clamped / duration) * 100)));
      if (elapsed >= duration) {
        resolve();
        return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });

  if (recorder.state !== 'inactive') recorder.stop();
  return done;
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
  // Keep GIF capture crisp and responsive (cap longest edge at 420px, max 120 frames)
  const maxEdge = 420;
  const scale = Math.min(1, maxEdge / Math.max(1, opts.width, opts.height));
  const targetW = Math.max(16, Math.round(opts.width * scale));
  const targetH = Math.max(16, Math.round(opts.height * scale));
  const gifFps = Math.max(6, Math.min(20, Math.round(opts.fps)));
  const duration = Math.max(0.25, Math.min(8, opts.duration));
  const totalFrames = Math.max(2, Math.min(120, Math.round(duration * gifFps)));
  const delayCs = Math.max(2, Math.round(100 / gifFps));

  const stage = document.createElement('canvas');
  stage.width = targetW;
  stage.height = targetH;
  const ctx = stage.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Unable to create canvas for GIF encoding.');

  const frames: Array<{ rgba: Uint8ClampedArray; delayCs: number }> = [];
  for (let i = 0; i < totalFrames; i++) {
    if (opts.signal?.aborted) {
      throw new DOMException('Export cancelled.', 'AbortError');
    }
    const t = (i / totalFrames) * duration;
    const src = opts.renderFrameAt(t);
    if (!src) continue;
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(src, 0, 0, targetW, targetH);
    const img = ctx.getImageData(0, 0, targetW, targetH);
    frames.push({ rgba: new Uint8ClampedArray(img.data), delayCs });
    if (i % 3 === 0 || i === totalFrames - 1) {
      opts.onProgress?.(Math.round(((i + 1) / totalFrames) * 65));
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  if (opts.signal?.aborted) {
    throw new DOMException('Export cancelled.', 'AbortError');
  }
  opts.onProgress?.(75);
  await new Promise((r) => setTimeout(r, 0));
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

  for (let i = 0; i < count; i++) {
    if (opts.signal?.aborted) {
      throw new DOMException('Export cancelled.', 'AbortError');
    }
    const t = count > 1 ? (i / count) * opts.duration : 0;
    const src = opts.renderFrameAt(t);
    if (src) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      ctx.drawImage(src, col * cellW, row * cellH, cellW, cellH);
    }
    if (i % 4 === 0 || i === count - 1) {
      opts.onProgress?.(Math.round(((i + 1) / count) * 90));
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  const result = await encodeRasterFromCanvas(sheet, 'png');
  opts.onProgress?.(100);
  return result;
}
