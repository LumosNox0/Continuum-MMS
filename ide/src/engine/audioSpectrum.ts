const windowCache = new Map<number, Float32Array>();

function getHannWindow(n: number): Float32Array {
  const existing = windowCache.get(n);
  if (existing) return existing;
  const w = new Float32Array(n);
  const denom = Math.max(1, n - 1);
  for (let i = 0; i < n; i++) {
    w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / denom));
  }
  windowCache.set(n, w);
  return w;
}

/** In-place radix-2 Cooley-Tukey FFT. `re.length` must be a power of 2. */
export function fftRadix2(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  // Bit-reversal permutation
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  // Butterfly stages
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (-2 * Math.PI) / len;
    const wlenR = Math.cos(ang);
    const wlenI = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wr = 1;
      let wi = 0;
      for (let k = 0; k < half; k++) {
        const uR = re[i + k];
        const uI = im[i + k];
        const vR = re[i + k + half] * wr - im[i + k + half] * wi;
        const vI = re[i + k + half] * wi + im[i + k + half] * wr;
        re[i + k] = uR + vR;
        im[i + k] = uI + vI;
        re[i + k + half] = uR - vR;
        im[i + k + half] = uI - vI;
        const nextWr = wr * wlenR - wi * wlenI;
        wi = wr * wlenI + wi * wlenR;
        wr = nextWr;
      }
    }
  }
}

/** Computes a log-frequency magnitude spectrum slice in normalized dB `[0, 1]`. */
export function computeLogSpectrumDb(
  samples: Float32Array,
  centerSample: number,
  fftSize: number,
  numBins: number,
  minHz: number,
  maxHz: number,
  sampleRate: number,
  out: Float32Array
): void {
  if (fftSize <= 0 || numBins <= 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    out.fill(0, 0, Math.max(0, Math.min(numBins, out.length)));
    return;
  }
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const win = getHannWindow(fftSize);
  const half = fftSize >> 1;
  const start = Math.floor((Number.isFinite(centerSample) ? centerSample : 0) - half);
  for (let i = 0; i < fftSize; i++) {
    const idx = start + i;
    const raw = idx >= 0 && idx < samples.length ? samples[idx] : 0;
    const s = Number.isFinite(raw) ? raw : 0;
    re[i] = s * win[i];
  }
  fftRadix2(re, im);

  const nyq = sampleRate * 0.5;
  const hi = Math.min(maxHz, nyq * 0.98);
  const lo = Math.max(20, Math.min(minHz, hi * 0.5));
  const ratio = hi / Math.max(1e-6, lo);
  const scale = 2.0 / fftSize;

  for (let b = 0; b < numBins; b++) {
    const frac0 = b / numBins;
    const frac1 = (b + 1) / numBins;
    const f0 = lo * Math.pow(ratio, frac0);
    const f1 = lo * Math.pow(ratio, frac1);
    const k0 = Math.max(1, Math.floor((f0 * fftSize) / sampleRate));
    const k1 = Math.min(half - 1, Math.max(k0, Math.ceil((f1 * fftSize) / sampleRate)));
    let peak = 0;
    for (let k = k0; k <= k1; k++) {
      const mag = Math.hypot(re[k], im[k]) * scale;
      if (Number.isFinite(mag) && mag > peak) peak = mag;
    }
    const db = 20 * Math.log10(Math.max(1e-5, peak));
    // Map [-68 dB, -2 dB] -> [0, 1]
    out[b] = Number.isFinite(db) ? Math.max(0, Math.min(1, (db + 68) / 66)) : 0;
  }
}

function heatColor(v: number): [number, number, number] {
  const t = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
  // Deep slate -> indigo -> teal -> amber -> warm ivory (high-contrast spectrogram)
  if (t < 0.22) {
    const u = t / 0.22;
    return [Math.round(8 + u * 22), Math.round(12 + u * 18), Math.round(22 + u * 54)];
  }
  if (t < 0.48) {
    const u = (t - 0.22) / 0.26;
    return [Math.round(30 - u * 14), Math.round(30 + u * 112), Math.round(76 + u * 78)];
  }
  if (t < 0.75) {
    const u = (t - 0.48) / 0.27;
    return [Math.round(16 + u * 224), Math.round(142 + u * 44), Math.round(154 - u * 110)];
  }
  const u = (t - 0.75) / 0.25;
  return [Math.round(240 + u * 15), Math.round(186 + u * 64), Math.round(44 + u * 176)];
}

/**
 * Renders a full-timeline log-frequency STFT spectrogram heatmap across `[0, w] x [0, h]`.
 */
export function drawStftSpectrogram(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  samples: Float32Array,
  sampleRate: number,
  gridCol: string,
  textMuted: string
): void {
  const cols = 192;
  const rows = 96;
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
        const b = bins[rows - 1 - y];
        const [r, g, bl] = heatColor(Math.pow(b, 1.12));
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

  // Subtle log-frequency horizontal guide lines & labels
  const freqTicks = [150, 300, 600, 1200, 2400, 4800];
  const logMin = Math.log(minHz);
  const logSpan = Math.log(maxHz) - logMin;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.11)';
  ctx.lineWidth = 1;
  ctx.font = '10px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(241,245,249,0.78)';
  for (const hz of freqTicks) {
    if (hz <= minHz || hz >= maxHz) continue;
    const frac = (Math.log(hz) - logMin) / logSpan;
    const y = h * (1 - frac);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
    ctx.fillText(hz >= 1000 ? `${(hz / 1000).toFixed(1)} kHz` : `${hz} Hz`, 8, y - 3);
  }
  // Vertical time ticks
  const dur = samples.length / Math.max(1, sampleRate);
  ctx.strokeStyle = gridCol;
  ctx.globalAlpha = 0.25;
  for (let gx = 1; gx < 6; gx++) {
    const x = (w / 6) * gx;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = textMuted;
  ctx.fillText(`${dur.toFixed(2)}s · ${sampleRate} Hz · STFT`, w - 180, h - 10);
  ctx.restore();
}

export const AUDIO_SCOPE_WIDTH = 512;
export const AUDIO_STFT_COLS = 192;
export const AUDIO_STFT_ROWS = 64;

/**
 * Fills row 0 of the `AUDIO_SCOPE_WIDTH x 2` RGBA32F scope texture:
 * R = wetMax, G = wetMin, B = dryMax, A = dryMin.
 */
export function buildAudioEnvelopeRow(
  wetBuf: Float32Array,
  dryBuf: Float32Array | null,
  out: Float32Array,
  width = AUDIO_SCOPE_WIDTH
): void {
  const wLen = wetBuf.length;
  const dSrc = dryBuf && dryBuf.length > 0 ? dryBuf : wetBuf;
  const dLen = dSrc.length;
  if (wLen === 0) {
    out.fill(0, 0, width * 4);
    return;
  }
  const wetStep = wLen / width;
  const dryStep = dLen / width;
  for (let px = 0; px < width; px++) {
    const ws = Math.floor(px * wetStep);
    const we = Math.min(wLen, Math.max(ws + 1, Math.floor((px + 1) * wetStep)));
    let wMax = -Infinity;
    let wMin = Infinity;
    for (let i = ws; i < we; i++) {
      const s = wetBuf[i];
      if (!Number.isFinite(s)) continue;
      if (s > wMax) wMax = s;
      if (s < wMin) wMin = s;
    }
    if (!Number.isFinite(wMax) || !Number.isFinite(wMin)) {
      wMax = 0;
      wMin = 0;
    }

    const ds = Math.floor(px * dryStep);
    const de = Math.min(dLen, Math.max(ds + 1, Math.floor((px + 1) * dryStep)));
    let dMax = -Infinity;
    let dMin = Infinity;
    for (let i = ds; i < de; i++) {
      const s = dSrc[i];
      if (!Number.isFinite(s)) continue;
      if (s > dMax) dMax = s;
      if (s < dMin) dMin = s;
    }
    if (!Number.isFinite(dMax) || !Number.isFinite(dMin)) {
      dMax = 0;
      dMin = 0;
    }

    const p = px * 4;
    out[p] = wMax;
    out[p + 1] = wMin;
    out[p + 2] = dMax;
    out[p + 3] = dMin;
  }
}

const liveWetBinsScratch = new Float32Array(AUDIO_SCOPE_WIDTH);
const liveDryBinsScratch = new Float32Array(AUDIO_SCOPE_WIDTH);

/**
 * Updates row 1 of the `AUDIO_SCOPE_WIDTH x 2` RGBA32F scope texture at the current playhead:
 * R = wetOscSample, G = dryOscSample, B = wetLogFftDb, A = dryLogFftDb.
 */
export function updateAudioLiveRow(
  wetBuf: Float32Array,
  dryBuf: Float32Array | null,
  sampleRate: number,
  playheadSec: number,
  durationSec: number,
  out: Float32Array,
  width = AUDIO_SCOPE_WIDTH
): void {
  const rowOffset = width * 4;
  const wLen = wetBuf.length;
  if (wLen === 0) {
    out.fill(0, rowOffset, rowOffset + width * 4);
    return;
  }
  const dSrc = dryBuf && dryBuf.length === wLen ? dryBuf : wetBuf;
  const prog =
    durationSec > 0 && Number.isFinite(playheadSec)
      ? Math.max(0, Math.min(1, playheadSec / durationSec))
      : 0;
  const winLen = Math.min(wLen, width);
  const winStart = Math.max(0, Math.min(wLen - winLen, Math.floor(prog * (wLen - winLen))));
  const center = Math.floor(prog * (wLen - 1));
  const safeSr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 44100;
  const maxHz = Math.min(7200, safeSr * 0.48);

  const wetBins = width === AUDIO_SCOPE_WIDTH ? liveWetBinsScratch : new Float32Array(width);
  const dryBins = width === AUDIO_SCOPE_WIDTH ? liveDryBinsScratch : new Float32Array(width);
  computeLogSpectrumDb(wetBuf, center, 1024, width, 75, maxHz, safeSr, wetBins);
  if (dSrc !== wetBuf) {
    computeLogSpectrumDb(dSrc, center, 1024, width, 75, maxHz, safeSr, dryBins);
  } else {
    dryBins.set(wetBins);
  }

  for (let px = 0; px < width; px++) {
    const sIdx = winStart + Math.min(winLen - 1, Math.floor((px / Math.max(1, width - 1)) * (winLen - 1)));
    const p = rowOffset + px * 4;
    const ws = wetBuf[sIdx];
    const ds = dSrc[sIdx];
    const wb = wetBins[px];
    const db = dryBins[px];
    out[p] = Number.isFinite(ws) ? ws : 0;
    out[p + 1] = Number.isFinite(ds) ? ds : 0;
    out[p + 2] = Number.isFinite(wb) ? wb : 0;
    out[p + 3] = Number.isFinite(db) ? db : 0;
  }
}

/**
 * Builds an RGBA8 STFT spectrogram heatmap texture (`cols x rows`).
 * Row 0 = low frequency (75 Hz), row `rows - 1` = high frequency so GLSL
 * sampling `vec2(u, 1.0 - v)` maps top-of-screen to high frequencies.
 * Alpha stores the raw normalized log-dB magnitude for `audio_stft(u, v)`.
 */
export function buildAudioStftTexture(
  samples: Float32Array,
  sampleRate: number,
  cols = AUDIO_STFT_COLS,
  rows = AUDIO_STFT_ROWS
): Uint8Array {
  const rgba = new Uint8Array(cols * rows * 4);
  if (samples.length === 0) return rgba;
  const fftSize = 1024;
  const minHz = 75;
  const maxHz = Math.min(7200, sampleRate * 0.48);
  const bins = new Float32Array(rows);

  for (let x = 0; x < cols; x++) {
    const center = ((x + 0.5) / cols) * samples.length;
    computeLogSpectrumDb(samples, center, fftSize, rows, minHz, maxHz, sampleRate, bins);
    for (let y = 0; y < rows; y++) {
      const b = bins[y];
      const [r, g, bl] = heatColor(Math.pow(b, 1.12));
      const p = (y * cols + x) * 4;
      rgba[p] = r;
      rgba[p + 1] = g;
      rgba[p + 2] = bl;
      rgba[p + 3] = Math.max(0, Math.min(255, Math.round(b * 255)));
    }
  }
  return rgba;
}

