export interface FieldMetrics {
  meanLuminance: number;
  contrastStd: number;
  entropyBits: number;
  meanR: number;
  meanG: number;
  meanB: number;
  histR: Uint32Array;
  histG: Uint32Array;
  histB: Uint32Array;
  histL: Uint32Array;
}

export interface AudioMetrics {
  peak: number;
  rms: number;
  rmsDb: number;
  crestFactor: number;
  zeroCrossingRate: number;
  spectralCentroidHz: number;
  estimatedFreqHz: number;
  spectrum: Float32Array; // 128 normalized log-scaled bins
}

export interface CurveMetrics {
  sampleCount: number;
  arcLength: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  peakCurvature: number;
  isClosed: boolean;
}

export function analyzeFieldPixels(pixels: Uint8ClampedArray): FieldMetrics {
  const bins = 64;
  const histR = new Uint32Array(bins);
  const histG = new Uint32Array(bins);
  const histB = new Uint32Array(bins);
  const histL = new Uint32Array(bins);

  const count = pixels.length / 4;
  if (count === 0) {
    return {
      meanLuminance: 0,
      contrastStd: 0,
      entropyBits: 0,
      meanR: 0,
      meanG: 0,
      meanB: 0,
      histR,
      histG,
      histB,
      histL,
    };
  }

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumL = 0;
  let sumL2 = 0;

  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sumR += r;
    sumG += g;
    sumB += b;
    sumL += l;
    sumL2 += l * l;
    histR[r >> 2]++;
    histG[g >> 2]++;
    histB[b >> 2]++;
    histL[Math.min(63, l >> 2)]++;
  }

  const meanL = sumL / count;
  const variance = Math.max(0, sumL2 / count - meanL * meanL);
  const std = Math.sqrt(variance);

  let entropy = 0;
  for (let b = 0; b < bins; b++) {
    const p = histL[b] / count;
    if (p > 0) entropy -= p * Math.log2(p);
  }

  return {
    meanLuminance: meanL / 255,
    contrastStd: std / 255,
    entropyBits: entropy,
    meanR: sumR / (count * 255),
    meanG: sumG / (count * 255),
    meanB: sumB / (count * 255),
    histR,
    histG,
    histB,
    histL,
  };
}

// In-place radix-2 Cooley-Tukey FFT
export function fftRadix2(real: Float32Array, imag: Float32Array) {
  const n = real.length;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const angleStep = (-2 * Math.PI) / size;
    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < half; k++) {
        const angle = angleStep * k;
        const wr = Math.cos(angle);
        const wi = Math.sin(angle);
        const pr = wr * real[i + k + half] - wi * imag[i + k + half];
        const pi = wr * imag[i + k + half] + wi * real[i + k + half];
        real[i + k + half] = real[i + k] - pr;
        imag[i + k + half] = imag[i + k] - pi;
        real[i + k] += pr;
        imag[i + k] += pi;
      }
    }
  }
}

export interface AudioBands {
  rms: number;
  bass: number;
  mid: number;
  high: number;
  bins: Float32Array;
}

const bandFftSize = 1024;
const bandReal = new Float32Array(bandFftSize);
const bandImag = new Float32Array(bandFftSize);
const bandHann = (() => {
  const w = new Float32Array(bandFftSize);
  for (let i = 0; i < bandFftSize; i++) {
    w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (bandFftSize - 1)));
  }
  return w;
})();

/**
 * Computes normalized real-time RMS, bass/mid/high band energies, and FFT spectrum bins
 * around `timeSeconds` from a mono PCM buffer.
 */
export function computeAudioBands(
  samples: Float32Array | null | undefined,
  sampleRate: number,
  timeSeconds: number,
  outBins?: Float32Array
): AudioBands {
  const binCount = outBins ? outBins.length : 48;
  const bins = outBins ?? new Float32Array(binCount);
  if (!samples || samples.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    bins.fill(0);
    return { rms: 0, bass: 0, mid: 0, high: 0, bins };
  }

  const safeTime = Number.isFinite(timeSeconds) ? timeSeconds : 0;
  const center = Math.floor(safeTime * sampleRate);
  const start = center - (bandFftSize >> 1);
  let sumSq = 0;
  for (let i = 0; i < bandFftSize; i++) {
    const idx = start + i;
    const raw = idx >= 0 && idx < samples.length ? samples[idx] : 0;
    const s = Number.isFinite(raw) ? raw : 0;
    sumSq += s * s;
    bandReal[i] = s * bandHann[i];
    bandImag[i] = 0;
  }
  const rms = Math.min(1, Math.sqrt(sumSq / bandFftSize) * 1.8);

  fftRadix2(bandReal, bandImag);
  const half = bandFftSize >> 1;
  const binHz = sampleRate / bandFftSize;
  const invScale = 1 / (bandFftSize * 0.22);

  let bassSum = 0;
  let bassN = 0;
  let midSum = 0;
  let midN = 0;
  let highSum = 0;
  let highN = 0;

  for (let k = 1; k < half; k++) {
    const mag = Math.hypot(bandReal[k], bandImag[k]) * invScale;
    const freq = k * binHz;
    if (freq < 220) {
      bassSum += mag;
      bassN++;
    } else if (freq < 2200) {
      midSum += mag;
      midN++;
    } else if (freq < 10000) {
      highSum += mag;
      highN++;
    }
  }

  const bass = Math.min(1, bassN > 0 ? bassSum / bassN : 0);
  const mid = Math.min(1, midN > 0 ? (midSum / midN) * 2.2 : 0);
  const high = Math.min(1, highN > 0 ? (highSum / highN) * 4.0 : 0);

  const maxBin = Math.floor(half * 0.48);
  for (let b = 0; b < binCount; b++) {
    const f0 = Math.max(1, Math.floor(Math.pow(b / binCount, 1.85) * maxBin));
    const f1 = Math.max(f0 + 1, Math.floor(Math.pow((b + 1) / binCount, 1.85) * maxBin));
    let peak = 0;
    for (let k = f0; k < Math.min(half, f1); k++) {
      const m = Math.hypot(bandReal[k], bandImag[k]) * invScale;
      if (m > peak) peak = m;
    }
    bins[b] = Math.max(0, Math.min(1, Math.log10(1 + 5.5 * peak)));
  }

  return { rms, bass, mid, high, bins };
}

export function analyzeAudioBuffer(samples: Float32Array, sampleRate: number): AudioMetrics {
  const n = samples.length;
  if (n === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return {
      peak: 0,
      rms: 0,
      rmsDb: -96,
      crestFactor: 0,
      zeroCrossingRate: 0,
      spectralCentroidHz: 0,
      estimatedFreqHz: 0,
      spectrum: new Float32Array(128),
    };
  }

  let peak = 0;
  let sumSq = 0;
  let crossings = 0;
  let prev = Number.isFinite(samples[0]) ? samples[0] : 0;
  for (let i = 0; i < n; i++) {
    const raw = samples[i];
    const s = Number.isFinite(raw) ? raw : 0;
    const abs = Math.abs(s);
    if (abs > peak) peak = abs;
    sumSq += s * s;
    if (i > 0 && ((prev >= 0 && s < 0) || (prev < 0 && s >= 0))) {
      crossings++;
    }
    prev = s;
  }

  const rms = Math.sqrt(sumSq / n);
  const rmsDb = rms > 1e-6 ? 20 * Math.log10(rms) : -96;
  const crestFactor = rms > 1e-6 ? peak / rms : 0;
  const zcr = crossings / (n / sampleRate);

  // Compute FFT on a 2048-sample Hann-windowed slice centered near 25% of duration
  const fftSize = 2048;
  const real = new Float32Array(fftSize);
  const imag = new Float32Array(fftSize);
  const start = Math.max(0, Math.min(n - fftSize, Math.floor(n * 0.2)));
  for (let i = 0; i < fftSize; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
    const raw = samples[start + i] ?? 0;
    real[i] = (Number.isFinite(raw) ? raw : 0) * w;
  }
  fftRadix2(real, imag);

  const half = fftSize >> 1;
  let magSum = 0;
  let weightedFreq = 0;
  let maxMag = 0;
  let maxBin = 0;
  const rawMags = new Float32Array(half);

  for (let k = 1; k < half; k++) {
    const m = Math.hypot(real[k], imag[k]);
    rawMags[k] = m;
    const freq = (k * sampleRate) / fftSize;
    magSum += m;
    weightedFreq += m * freq;
    if (m > maxMag && freq >= 30 && freq <= 6000) {
      maxMag = m;
      maxBin = k;
    }
  }

  const spectralCentroidHz = magSum > 1e-6 ? weightedFreq / magSum : 0;
  const estimatedFreqHz = maxBin > 0 ? (maxBin * sampleRate) / fftSize : zcr / 2;

  // Compress into 128 display bins (log-like emphasis on lower harmonics)
  const outBins = 128;
  const spectrum = new Float32Array(outBins);
  const maxRef = Math.max(1e-4, maxMag);
  for (let b = 0; b < outBins; b++) {
    const f0 = Math.floor(Math.pow(b / outBins, 1.8) * (half * 0.45));
    const f1 = Math.max(f0 + 1, Math.floor(Math.pow((b + 1) / outBins, 1.8) * (half * 0.45)));
    let peakBin = 0;
    for (let k = Math.max(1, f0); k < Math.min(half, f1); k++) {
      if (rawMags[k] > peakBin) peakBin = rawMags[k];
    }
    const dbNorm = Math.log10(1 + 9 * (peakBin / maxRef));
    spectrum[b] = Math.max(0, Math.min(1, dbNorm));
  }

  return {
    peak,
    rms,
    rmsDb,
    crestFactor,
    zeroCrossingRate: zcr,
    spectralCentroidHz,
    estimatedFreqHz,
    spectrum,
  };
}

export function analyzeCurvePoints(points: Float32Array): CurveMetrics {
  const count = Math.floor(points.length / 2);
  if (count === 0) {
    return {
      sampleCount: 0,
      arcLength: 0,
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      peakCurvature: 0,
      isClosed: false,
    };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let arcLength = 0;
  let peakCurvature = 0;

  for (let i = 0; i < count; i++) {
    const x = points[i * 2];
    const y = points[i * 2 + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (i > 0) {
      const px = points[(i - 1) * 2];
      const py = points[(i - 1) * 2 + 1];
      arcLength += Math.hypot(x - px, y - py);
    }
    if (i > 0 && i < count - 1) {
      const x0 = points[(i - 1) * 2];
      const y0 = points[(i - 1) * 2 + 1];
      const x2 = points[(i + 1) * 2];
      const y2 = points[(i + 1) * 2 + 1];
      const v1x = x - x0;
      const v1y = y - y0;
      const v2x = x2 - x;
      const v2y = y2 - y;
      const cross = Math.abs(v1x * v2y - v1y * v2x);
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      const l3 = Math.hypot(x2 - x0, y2 - y0);
      const denom = l1 * l2 * l3;
      if (denom > 1e-6) {
        const k = (2 * cross) / denom;
        if (k > peakCurvature && Number.isFinite(k)) peakCurvature = k;
      }
    }
  }

  const closeDist = Math.hypot(
    points[0] - points[(count - 1) * 2],
    points[1] - points[(count - 1) * 2 + 1]
  );

  return {
    sampleCount: count,
    arcLength,
    minX,
    maxX,
    minY,
    maxY,
    peakCurvature,
    isClosed: closeDist < 0.05,
  };
}
