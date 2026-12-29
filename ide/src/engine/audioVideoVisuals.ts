import { computeLogSpectrumDb } from './audioSpectrum';

/** Customizable visual layers and timeline indicators for audio-to-video exports. */
export interface AudioVideoVisualOptions {
  /** Full-track wet/dry amplitude envelope + live sliding waveform window. */
  waveform: boolean;
  /** Full-timeline log-frequency STFT spectrogram heatmap. */
  spectrogram: boolean;
  /** Live FFT magnitude spectrum curve & reactive bar strip synced to playhead. */
  fftSpectrum: boolean;
  /** Vertical moving playhead cursor synchronized with playback time. */
  playhead: boolean;
  /** Top ruler showing BPM-synced bars (B1..Bn) or clean seconds ticks. */
  barRuler: boolean;
  /** Axis ticks, duration, sample rate, and mode label. */
  labels: boolean;
}

export type AudioVisualLayerKey = 'waveform' | 'spectrogram' | 'fftSpectrum';
export type AudioTimelineOptionKey = 'playhead' | 'barRuler' | 'labels';

export const DEFAULT_AUDIO_VIDEO_VISUALS: AudioVideoVisualOptions = {
  waveform: true,
  spectrogram: false,
  fftSpectrum: false,
  playhead: true,
  barRuler: true,
  labels: true,
};

/** Default HD 16:9 canvas dimensions when exporting audio-only programs at "Source" size. */
export const AUDIO_VIDEO_DEFAULT_WIDTH = 1280;
export const AUDIO_VIDEO_DEFAULT_HEIGHT = 720;

/** Generous upper bound for full-length audio video exports (10 minutes). */
export const MAX_AUDIO_VIDEO_DURATION_SEC = 600;

export interface AudioPreviewSnapshot {
  buf: Float32Array;
  dryBuf: Float32Array | null;
  wetBuf: Float32Array | null;
  sampleRate: number;
  duration: number;
  currentTime: number;
  bpm: number | null;
  hasAudioPost: boolean;
  ppEnabled: boolean;
  showSpectrum: boolean;
}

export interface AudioVideoTheme {
  bgCol: string;
  gridCol: string;
  axisCol: string;
  accentCol: string;
  textMuted: string;
  textPrimary: string;
}

export const DEFAULT_AUDIO_VIDEO_THEME: AudioVideoTheme = {
  bgCol: '#090d14',
  gridCol: '#162032',
  axisCol: '#2a3952',
  accentCol: '#2f81f7',
  textMuted: '#64748b',
  textPrimary: '#e2e8f0',
};

export interface TimelineRulerTick {
  frac: number;
  label: string;
  isMajor: boolean;
}

/**
 * Counts how many primary visual layers (waveform, spectrogram, fftSpectrum) are active.
 */
export function countActiveAudioVisualLayers(opts: AudioVideoVisualOptions): number {
  return (opts.waveform ? 1 : 0) + (opts.spectrogram ? 1 : 0) + (opts.fftSpectrum ? 1 : 0);
}

/**
 * Toggles a primary visual layer while guaranteeing at least one layer remains enabled
 * so exported audio videos never render a blank canvas.
 */
export function toggleAudioVisualLayer(
  current: AudioVideoVisualOptions,
  key: AudioVisualLayerKey
): { next: AudioVideoVisualOptions; blocked: boolean } {
  const turningOff = current[key];
  if (turningOff && countActiveAudioVisualLayers(current) <= 1) {
    return { next: current, blocked: true };
  }
  return {
    next: { ...current, [key]: !turningOff },
    blocked: false,
  };
}

/**
 * Returns default visual options aligned with the studio's active preview mode.
 */
export function createAudioVisualDefaultsFromPreview(showSpectrum: boolean): AudioVideoVisualOptions {
  return {
    waveform: !showSpectrum,
    spectrogram: showSpectrum,
    fftSpectrum: showSpectrum,
    playhead: true,
    barRuler: true,
    labels: true,
  };
}

/**
 * Converts CSS-shorthand `disp:` tokens (e.g. `['spectrogram', 'fft', 'beats']`
 * or `['none']`) into `AudioVideoVisualOptions`.
 * When `none` is present, all layers and indicators are disabled cleanly.
 */
export function dispTokensToAudioVisuals(
  tokens: string[] | undefined | null,
  fallback?: AudioVideoVisualOptions
): AudioVideoVisualOptions {
  if (!tokens || tokens.length === 0) {
    return fallback ? { ...fallback } : { ...DEFAULT_AUDIO_VIDEO_VISUALS };
  }
  const lower = tokens.map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (lower.includes('none') || lower.includes('off')) {
    return {
      waveform: false,
      spectrogram: false,
      fftSpectrum: false,
      playhead: false,
      barRuler: false,
      labels: false,
    };
  }
  const out: AudioVideoVisualOptions = {
    waveform: false,
    spectrogram: false,
    fftSpectrum: false,
    playhead: false,
    barRuler: false,
    labels: false,
  };
  let hasVisualLayer = false;
  let hasIndicator = false;
  for (const tok of lower) {
    if (tok === 'waveform' || tok === 'wave' || tok === 'osc') {
      out.waveform = true;
      hasVisualLayer = true;
    } else if (tok === 'spectrogram' || tok === 'stft' || tok === 'spec') {
      out.spectrogram = true;
      hasVisualLayer = true;
    } else if (tok === 'fft' || tok === 'spectrum') {
      out.fftSpectrum = true;
      hasVisualLayer = true;
    } else if (tok === 'beats' || tok === 'beat' || tok === 'ruler' || tok === 'bars') {
      out.barRuler = true;
      hasIndicator = true;
    } else if (tok === 'playhead' || tok === 'cursor') {
      out.playhead = true;
      hasIndicator = true;
    } else if (tok === 'labels' || tok === 'label' || tok === 'info') {
      out.labels = true;
      hasIndicator = true;
    }
  }
  if (!hasVisualLayer && hasIndicator) {
    out.waveform = true;
  }
  // Default playhead/labels on when visual layers are listed without explicit indicators
  if (hasVisualLayer && !hasIndicator) {
    out.playhead = true;
    out.labels = true;
  }
  return out;
}

/**
 * Serializes `AudioVideoVisualOptions` back into compact CSS-shorthand `disp:` tokens.
 */
export function audioVisualsToDispTokens(opts: AudioVideoVisualOptions): string[] {
  const tokens: string[] = [];
  if (opts.spectrogram) tokens.push('spectrogram');
  if (opts.waveform) tokens.push('waveform');
  if (opts.fftSpectrum) tokens.push('fft');
  if (opts.barRuler) tokens.push('beats');
  if (opts.playhead) tokens.push('playhead');
  if (opts.labels) tokens.push('labels');
  return tokens.length > 0 ? tokens : ['none'];
}

/**
 * Builds the compact top-right status label reflecting enabled visual layers and PP state.
 */
export function formatAudioVideoBadge(
  opts: AudioVideoVisualOptions,
  ppOn: boolean,
  hasAudioPost: boolean
): string {
  if (!ppOn && hasAudioPost) return 'DRY · PP BYPASSED';
  const parts: string[] = [];
  if (opts.spectrogram) parts.push('STFT');
  if (opts.waveform) parts.push(hasAudioPost ? 'WAVE WET/DRY' : 'WAVE');
  if (opts.fftSpectrum) parts.push('FFT');
  if (parts.length === 0) return 'AUDIO';
  return parts.join(' + ');
}

/**
 * Computes evenly spaced, clutter-free ruler ticks synced to BPM bars when available,
 * or clean seconds markers otherwise.
 */
export function computeTimelineTicks(
  duration: number,
  bpm: number | null | undefined,
  maxMajorLabels = 12
): TimelineRulerTick[] {
  const dur = Number.isFinite(duration) && duration > 0 ? duration : 0;
  if (dur <= 0) return [];

  if (bpm !== null && bpm !== undefined && Number.isFinite(bpm) && bpm > 0) {
    const barDur = (60 / bpm) * 4;
    if (barDur > 0 && Number.isFinite(barDur)) {
      const totalBars = Math.max(1, Math.round(dur / barDur));
      const stride = Math.max(1, Math.ceil(totalBars / Math.max(2, maxMajorLabels)));
      const ticks: TimelineRulerTick[] = [];
      // Emit bar ticks + subtle beat subdivisions when track is short enough
      const showBeats = totalBars <= 16;
      const totalBeats = Math.floor(dur / (60 / bpm) + 1e-4);
      for (let b = 0; b <= totalBars; b++) {
        const t = b * barDur;
        if (t > dur + 1e-3) break;
        const frac = Math.max(0, Math.min(1, t / dur));
        const isLabeled = b < totalBars && b % stride === 0;
        ticks.push({
          frac,
          label: isLabeled ? `B${b + 1}` : '',
          isMajor: true,
        });
      }
      if (showBeats) {
        const beatDur = 60 / bpm;
        for (let beat = 1; beat < totalBeats; beat++) {
          if (beat % 4 === 0) continue;
          const t = beat * beatDur;
          if (t >= dur - 1e-3) break;
          ticks.push({
            frac: Math.max(0, Math.min(1, t / dur)),
            label: '',
            isMajor: false,
          });
        }
      }
      return ticks.sort((a, b) => a.frac - b.frac);
    }
  }

  // Fallback: clean seconds ticks
  const stepCandidates = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60];
  let step = 60;
  for (const c of stepCandidates) {
    if (dur / c <= maxMajorLabels) {
      step = c;
      break;
    }
  }
  const ticks: TimelineRulerTick[] = [];
  const count = Math.floor(dur / step + 1e-4);
  for (let i = 0; i <= count; i++) {
    const t = i * step;
    if (t > dur - step * 0.15 && i > 0) break;
    const label = step < 1 ? `${t.toFixed(1)}s` : `${Math.round(t)}s`;
    ticks.push({
      frac: Math.max(0, Math.min(1, t / dur)),
      label,
      isMajor: true,
    });
  }
  return ticks;
}

export interface AudioVideoBackdropCache {
  key: string;
  canvas: HTMLCanvasElement;
}

export interface AudioVideoRenderInput {
  buf: Float32Array;
  dryBuf: Float32Array | null;
  wetBuf: Float32Array | null;
  sampleRate: number;
  duration: number;
  bpm: number | null;
  hasAudioPost: boolean;
  ppEnabled: boolean;
  options: AudioVideoVisualOptions;
  theme?: Partial<AudioVideoTheme>;
  cacheKeyPrefix?: string;
}

function drawWaveformEnvelope(
  ctx: CanvasRenderingContext2D,
  src: Float32Array,
  x0: number,
  y0: number,
  w: number,
  h: number,
  fillStyle: string,
  alpha: number,
  outline?: string,
  outlineWidth = 1
): void {
  if (src.length === 0 || w <= 0 || h <= 0) return;
  const cols = Math.min(Math.max(120, Math.round(w)), 1920);
  const samplesPerCol = src.length / cols;
  const midY = y0 + h * 0.5;
  const amp = h * 0.42;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  for (let c = 0; c < cols; c++) {
    const start = Math.floor(c * samplesPerCol);
    const end = Math.min(src.length, Math.floor((c + 1) * samplesPerCol) + 1);
    let max = -Infinity;
    for (let i = start; i < end; i++) {
      const s = src[i];
      if (Number.isFinite(s) && s > max) max = s;
    }
    if (!Number.isFinite(max)) max = 0;
    const x = x0 + (c / Math.max(1, cols - 1)) * w;
    const y = midY - Math.max(-1, Math.min(1, max)) * amp;
    if (c === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let c = cols - 1; c >= 0; c--) {
    const start = Math.floor(c * samplesPerCol);
    const end = Math.min(src.length, Math.floor((c + 1) * samplesPerCol) + 1);
    let min = Infinity;
    for (let i = start; i < end; i++) {
      const s = src[i];
      if (Number.isFinite(s) && s < min) min = s;
    }
    if (!Number.isFinite(min)) min = 0;
    const x = x0 + (c / Math.max(1, cols - 1)) * w;
    const y = midY - Math.max(-1, Math.min(1, min)) * amp;
    ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  if (outline) {
    ctx.globalAlpha = Math.min(1, alpha * 1.65);
    ctx.strokeStyle = outline;
    ctx.lineWidth = outlineWidth;
    ctx.stroke();
  }
  ctx.restore();
}

function drawSpectrogramBackdropScaled(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  samples: Float32Array,
  sampleRate: number,
  gridCol: string,
  showLabels: boolean,
  scale: number
): void {
  // Render clean spectrogram heatmap at every canvas size without embedded duplicate labels
  const cols = Math.min(320, Math.max(192, Math.round(w / 4)));
  const rows = Math.min(128, Math.max(64, Math.round(h / 4)));
  const fftSize = 1024;
  const minHz = 75;
  const maxHz = Math.min(7200, sampleRate * 0.48);

  const off = document.createElement('canvas');
  off.width = cols;
  off.height = rows;
  const octx = off.getContext('2d');
  if (octx) {
    const img = octx.createImageData(cols, rows);
    const data = img.data;
    const bins = new Float32Array(rows);
    for (let x = 0; x < cols; x++) {
      const center = ((x + 0.5) / cols) * samples.length;
      computeLogSpectrumDb(samples, center, fftSize, rows, minHz, maxHz, sampleRate, bins);
      for (let y = 0; y < rows; y++) {
        const b = Math.pow(bins[rows - 1 - y], 1.12);
        const t = Number.isFinite(b) ? Math.max(0, Math.min(1, b)) : 0;
        let r: number;
        let g: number;
        let bl: number;
        if (t < 0.22) {
          const u = t / 0.22;
          r = Math.round(8 + u * 22);
          g = Math.round(12 + u * 18);
          bl = Math.round(22 + u * 54);
        } else if (t < 0.48) {
          const u = (t - 0.22) / 0.26;
          r = Math.round(30 - u * 14);
          g = Math.round(30 + u * 112);
          bl = Math.round(76 + u * 78);
        } else if (t < 0.75) {
          const u = (t - 0.48) / 0.27;
          r = Math.round(16 + u * 224);
          g = Math.round(142 + u * 44);
          bl = Math.round(154 - u * 110);
        } else {
          const u = (t - 0.75) / 0.25;
          r = Math.round(240 + u * 15);
          g = Math.round(186 + u * 64);
          bl = Math.round(44 + u * 176);
        }
        const p = (y * cols + x) * 4;
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = bl;
        data[p + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(off, 0, 0, w, h);
    ctx.restore();
  }

  // Subtle vertical guides
  ctx.save();
  ctx.strokeStyle = gridCol;
  ctx.lineWidth = Math.max(1, scale * 0.75);
  ctx.globalAlpha = 0.22;
  for (let gx = 1; gx < 6; gx++) {
    const x = (w / 6) * gx;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  ctx.restore();

  if (showLabels) {
    const freqTicks = [150, 300, 600, 1200, 2400, 4800];
    const logMin = Math.log(minHz);
    const logSpan = Math.log(maxHz) - logMin;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = Math.max(1, scale * 0.75);
    const fontSize = Math.round(10 * scale);
    ctx.font = `${fontSize}px "JetBrains Mono", monospace`;
    for (const hz of freqTicks) {
      if (hz <= minHz || hz >= maxHz) continue;
      const frac = (Math.log(hz) - logMin) / logSpan;
      const y = h * (1 - frac);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      const label = hz >= 1000 ? `${(hz / 1000).toFixed(1)} kHz` : `${hz} Hz`;
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(6, 10, 18, 0.45)';
      ctx.fillRect(6 * scale, y - fontSize - 3 * scale, tw + 8 * scale, fontSize + 4 * scale);
      ctx.fillStyle = 'rgba(241,245,249,0.88)';
      ctx.fillText(label, 10 * scale, y - 3 * scale);
    }
    ctx.restore();
  }
}

function drawRulerOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  rulerH: number,
  duration: number,
  bpm: number | null,
  scale: number,
  isSpectrogram: boolean
): void {
  const ticks = computeTimelineTicks(duration, bpm);
  if (ticks.length === 0) return;

  ctx.save();
  ctx.fillStyle = isSpectrogram ? 'rgba(6, 10, 18, 0.62)' : 'rgba(9, 13, 20, 0.85)';
  ctx.fillRect(0, 0, w, rulerH);
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.16)';
  ctx.lineWidth = Math.max(1, scale * 0.75);
  ctx.beginPath();
  ctx.moveTo(0, rulerH);
  ctx.lineTo(w, rulerH);
  ctx.stroke();

  const fontSize = Math.round(9.5 * scale);
  ctx.font = `500 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textBaseline = 'middle';

  for (const tick of ticks) {
    const x = Math.round(tick.frac * w) + 0.5;
    ctx.strokeStyle = tick.isMajor ? 'rgba(226, 232, 240, 0.42)' : 'rgba(148, 163, 184, 0.22)';
    ctx.beginPath();
    ctx.moveTo(x, tick.isMajor ? rulerH * 0.35 : rulerH * 0.62);
    ctx.lineTo(x, rulerH);
    ctx.stroke();
    if (tick.label && x < w - 34 * scale) {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.fillText(tick.label, x + 4 * scale, rulerH * 0.46);
    }
  }
  ctx.restore();
}

/**
 * Composites one exact frame of the audio visualization onto `ctx` at dimensions `(w, h)`.
 * Expensive static layers (grid, STFT spectrogram, full waveform envelope, ruler, axis labels)
 * are cached inside `cache` and reused across every frame of a video export.
 */
export function renderAudioVideoFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  currentTime: number,
  input: AudioVideoRenderInput,
  cache?: AudioVideoBackdropCache | null
): AudioVideoBackdropCache {
  const theme: AudioVideoTheme = { ...DEFAULT_AUDIO_VIDEO_THEME, ...input.theme };
  const opts = input.options;
  const activeBuf =
    input.hasAudioPost && !input.ppEnabled && input.dryBuf
      ? input.dryBuf
      : input.wetBuf ?? input.buf;
  const dur =
    input.duration > 0 && Number.isFinite(input.duration)
      ? input.duration
      : activeBuf.length / Math.max(1, input.sampleRate);
  const scale = Math.max(0.55, h / 360);
  const rulerH = opts.barRuler ? Math.round(24 * scale) : 0;
  const plotY = rulerH;
  const plotH = Math.max(16, h - rulerH);

  const bgKey = [
    input.cacheKeyPrefix ?? '',
    w,
    h,
    activeBuf.length,
    input.sampleRate,
    input.bpm ?? 'nobpm',
    input.ppEnabled ? 'pp1' : 'pp0',
    input.hasAudioPost ? 'hp1' : 'hp0',
    opts.waveform ? 'w1' : 'w0',
    opts.spectrogram ? 's1' : 's0',
    opts.fftSpectrum ? 'f1' : 'f0',
    opts.barRuler ? 'r1' : 'r0',
    opts.labels ? 'l1' : 'l0',
    theme.bgCol,
    theme.accentCol,
    theme.gridCol,
  ].join('|');

  let activeCache = cache;
  if (!activeCache || activeCache.key !== bgKey || activeCache.canvas.width !== w || activeCache.canvas.height !== h) {
    const bgCanvas = activeCache?.canvas ?? document.createElement('canvas');
    bgCanvas.width = w;
    bgCanvas.height = h;
    const bctx = bgCanvas.getContext('2d');
    if (bctx) {
      bctx.fillStyle = theme.bgCol;
      bctx.fillRect(0, 0, w, h);

      if (opts.spectrogram && activeBuf.length > 0) {
        bctx.save();
        bctx.beginPath();
        bctx.rect(0, plotY, w, plotH);
        bctx.clip();
        bctx.translate(0, plotY);
        drawSpectrogramBackdropScaled(
          bctx,
          w,
          plotH,
          activeBuf,
          input.sampleRate,
          theme.gridCol,
          opts.labels,
          scale
        );
        bctx.restore();
      } else {
        // Subtle waveform grid backdrop
        bctx.strokeStyle = theme.gridCol;
        bctx.lineWidth = Math.max(1, scale * 0.75);
        for (let gy = 1; gy < 8; gy++) {
          const y = plotY + (plotH / 8) * gy;
          bctx.beginPath();
          bctx.moveTo(0, y);
          bctx.lineTo(w, y);
          bctx.stroke();
        }
        for (let gx = 1; gx < 8; gx++) {
          const x = (w / 8) * gx;
          bctx.beginPath();
          bctx.moveTo(x, plotY);
          bctx.lineTo(x, h);
          bctx.stroke();
        }
        bctx.strokeStyle = theme.axisCol;
        bctx.lineWidth = Math.max(1, scale * 0.9);
        bctx.beginPath();
        bctx.moveTo(0, plotY + plotH / 2);
        bctx.lineTo(w, plotY + plotH / 2);
        bctx.stroke();
      }

      if (opts.waveform && activeBuf.length > 0) {
        const envAlpha = opts.spectrogram ? 0.22 : 0.3;
        const envWidth = Math.max(0.8, 0.85 * scale);
        if (input.hasAudioPost && input.dryBuf && input.wetBuf) {
          if (input.ppEnabled) {
            drawWaveformEnvelope(
              bctx,
              input.dryBuf,
              0,
              plotY,
              w,
              plotH,
              '#94a3b8',
              envAlpha * 0.55,
              'rgba(148,163,184,0.48)',
              envWidth
            );
            drawWaveformEnvelope(
              bctx,
              input.wetBuf,
              0,
              plotY,
              w,
              plotH,
              opts.spectrogram ? '#38bdf8' : theme.accentCol,
              envAlpha,
              opts.spectrogram ? 'rgba(56,189,248,0.5)' : undefined,
              envWidth
            );
          } else {
            drawWaveformEnvelope(
              bctx,
              input.dryBuf,
              0,
              plotY,
              w,
              plotH,
              '#94a3b8',
              envAlpha,
              'rgba(148,163,184,0.55)',
              envWidth
            );
          }
        } else {
          drawWaveformEnvelope(
            bctx,
            activeBuf,
            0,
            plotY,
            w,
            plotH,
            opts.spectrogram ? '#38bdf8' : theme.accentCol,
            envAlpha,
            opts.spectrogram ? 'rgba(56,189,248,0.45)' : undefined,
            envWidth
          );
        }
      }

      if (opts.labels && !opts.spectrogram && opts.waveform) {
        bctx.save();
        bctx.fillStyle = theme.textMuted;
        bctx.font = `${Math.round(10.5 * scale)}px "JetBrains Mono", monospace`;
        bctx.fillText('+1.0', 8 * scale, plotY + 16 * scale);
        bctx.fillText('0.0', 8 * scale, plotY + plotH / 2 - 5 * scale);
        bctx.fillText('-1.0', 8 * scale, h - 10 * scale);
        bctx.restore();
      }

      if (opts.barRuler) {
        drawRulerOverlay(bctx, w, rulerH, dur, input.bpm, scale, opts.spectrogram);
      }

      if (opts.labels) {
        const fontSize = Math.round(10 * scale);
        bctx.save();
        bctx.font = `${fontSize}px "JetBrains Mono", monospace`;

        // Bottom-right duration & sample rate (with optional BPM)
        const metaParts = [`${dur.toFixed(2)}s`, `${input.sampleRate} Hz`];
        if (input.bpm && Number.isFinite(input.bpm)) {
          metaParts.push(`${Math.round(input.bpm)} BPM`);
        }
        const metaText = metaParts.join(' · ');
        const mw = bctx.measureText(metaText).width;
        bctx.fillStyle = opts.spectrogram ? 'rgba(6, 10, 18, 0.58)' : 'rgba(9, 13, 20, 0.6)';
        bctx.fillRect(w - mw - 18 * scale, h - fontSize - 13 * scale, mw + 12 * scale, fontSize + 7 * scale);
        bctx.fillStyle = opts.spectrogram ? 'rgba(241,245,249,0.88)' : theme.textMuted;
        bctx.fillText(metaText, w - mw - 12 * scale, h - 9.5 * scale);

        // Top-right mode badge
        const badge = formatAudioVideoBadge(opts, input.ppEnabled, input.hasAudioPost);
        const bw = bctx.measureText(badge).width;
        const badgeY = plotY + 8 * scale;
        bctx.fillStyle = 'rgba(10, 14, 22, 0.72)';
        bctx.fillRect(w - bw - 18 * scale, badgeY, bw + 12 * scale, fontSize + 8 * scale);
        bctx.fillStyle = !input.ppEnabled && input.hasAudioPost ? '#fbbf24' : '#e2e8f0';
        bctx.fillText(badge, w - bw - 12 * scale, badgeY + fontSize + 1 * scale);
        bctx.restore();
      }
    }
    activeCache = { key: bgKey, canvas: bgCanvas };
  }

  ctx.drawImage(activeCache.canvas, 0, 0);

  if (activeBuf.length === 0) {
    return activeCache;
  }

  const prog = dur > 0 && Number.isFinite(currentTime)
    ? Math.max(0, Math.min(1, currentTime / dur))
    : 0;

  // Dynamic sliding waveform oscilloscope line
  if (opts.waveform) {
    const winLen = Math.min(activeBuf.length, 512);
    const winOffset = Math.max(
      0,
      Math.min(activeBuf.length - winLen, Math.floor(prog * (activeBuf.length - winLen)))
    );
    const denom = Math.max(1, winLen - 1);
    const amp = plotH * 0.36;
    const midY = plotY + plotH * 0.5;

    if (input.hasAudioPost && input.ppEnabled && input.dryBuf) {
      ctx.save();
      ctx.setLineDash([4 * scale, 3 * scale]);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.62)';
      ctx.lineWidth = Math.max(1, 1.15 * scale);
      ctx.beginPath();
      for (let i = 0; i < winLen; i++) {
        const x = (i / denom) * w;
        const raw = input.dryBuf[winOffset + i];
        const y = midY - (Number.isFinite(raw) ? raw : 0) * amp;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.strokeStyle =
      !input.ppEnabled && input.hasAudioPost
        ? '#94a3b8'
        : opts.spectrogram
        ? '#f8fafc'
        : theme.accentCol;
    ctx.lineWidth = Math.max(1.2, 1.75 * scale);
    ctx.beginPath();
    for (let i = 0; i < winLen; i++) {
      const x = (i / denom) * w;
      const raw = activeBuf[winOffset + i];
      const y = midY - (Number.isFinite(raw) ? raw : 0) * amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Dynamic live FFT magnitude spectrum (bars when standalone or clean curve + subtle fill)
  if (opts.fftSpectrum) {
    const bins = 96;
    const center = Math.floor(prog * (activeBuf.length - 1));
    const maxHz = Math.min(7200, input.sampleRate * 0.48);
    const wetSpec = new Float32Array(bins);
    computeLogSpectrumDb(activeBuf, center, 1024, bins, 75, maxHz, input.sampleRate, wetSpec);

    const fftOnly = !opts.waveform && !opts.spectrogram;
    const specHeight = fftOnly ? plotH * 0.72 : plotH * 0.42;
    const baseBottom = h - (opts.labels ? 22 * scale : 8 * scale);

    // Subtle filled frequency bars behind curve for visual punch
    const barW = w / bins;
    ctx.save();
    for (let b = 0; b < bins; b++) {
      const val = Number.isFinite(wetSpec[b]) ? wetSpec[b] : 0;
      const bh = Math.max(1.5 * scale, val * specHeight);
      ctx.fillStyle =
        val > 0.72
          ? 'rgba(121, 192, 255, 0.34)'
          : !input.ppEnabled && input.hasAudioPost
          ? 'rgba(251, 191, 36, 0.24)'
          : fftOnly
          ? 'rgba(47, 129, 247, 0.42)'
          : 'rgba(56, 189, 248, 0.18)';
      ctx.fillRect(b * barW + 0.5 * scale, baseBottom - bh, Math.max(1, barW - 1.5 * scale), bh);
    }

    if (input.hasAudioPost && input.ppEnabled && input.dryBuf) {
      const drySpec = new Float32Array(bins);
      computeLogSpectrumDb(input.dryBuf, center, 1024, bins, 75, maxHz, input.sampleRate, drySpec);
      ctx.save();
      ctx.setLineDash([4 * scale, 3 * scale]);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.65)';
      ctx.lineWidth = Math.max(1, 1.25 * scale);
      ctx.beginPath();
      for (let b = 0; b < bins; b++) {
        const x = (b / (bins - 1)) * w;
        const val = Number.isFinite(drySpec[b]) ? drySpec[b] : 0;
        const y = baseBottom - val * specHeight;
        if (b === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.strokeStyle = !input.ppEnabled && input.hasAudioPost ? '#fbbf24' : '#38bdf8';
    ctx.lineWidth = Math.max(1.4, 2.0 * scale);
    ctx.beginPath();
    for (let b = 0; b < bins; b++) {
      const x = (b / (bins - 1)) * w;
      const val = Number.isFinite(wetSpec[b]) ? wetSpec[b] : 0;
      const y = baseBottom - val * specHeight;
      if (b === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Moving playhead synchronized to playback timestamp
  if (opts.playhead) {
    const lineW = Math.max(1.5, 2 * scale);
    const px = Math.max(lineW * 0.5, Math.min(w - lineW * 0.5, prog * w));
    ctx.save();
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
    if (opts.barRuler) {
      const capW = 5 * scale;
      const capX = Math.max(capW, Math.min(w - capW, px));
      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.moveTo(capX - capW, 0);
      ctx.lineTo(capX + capW, 0);
      ctx.lineTo(capX, capW * 1.4);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  return activeCache;
}
