/**
 * Physical material and optical transport primitives (CPU reference).
 * Mirrored analytically in GLSL ES 3.00 inside `glslCompiler.ts` & `glslPostCompiler.ts`.
 */

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Smooth visible-spectrum wavelength [380..780 nm] to linear sRGB approximation.
 */
export function spectrumRgb(nm: number): [number, number, number] {
  const w = Math.max(380, Math.min(780, Number.isFinite(nm) ? nm : 550));
  let r = 0;
  let g = 0;
  let b = 0;
  if (w < 440) {
    r = -(w - 440) / 60;
    b = 1;
  } else if (w < 490) {
    g = (w - 440) / 50;
    b = 1;
  } else if (w < 510) {
    g = 1;
    b = -(w - 510) / 20;
  } else if (w < 580) {
    r = (w - 510) / 70;
    g = 1;
  } else if (w < 645) {
    r = 1;
    g = -(w - 645) / 65;
  } else {
    r = 1;
  }
  let att = 1;
  if (w < 420) att = 0.3 + 0.7 * (w - 380) / 40;
  else if (w > 700) att = 0.3 + 0.7 * (780 - w) / 80;
  return [
    Math.pow(clamp01(r * att), 0.8),
    Math.pow(clamp01(g * att), 0.8),
    Math.pow(clamp01(b * att), 0.8),
  ];
}

/**
 * Optical thin-film interference color across R (650nm), G (532nm), B (450nm).
 */
export function thinFilmRgb(
  thicknessNm: number,
  cosTheta: number,
  ior = 1.38
): [number, number, number] {
  const c = clamp01(Math.abs(cosTheta));
  const n = Math.max(1.0, Number.isFinite(ior) ? ior : 1.38);
  const sin2 = Math.max(0, 1 - c * c) / (n * n);
  const cosT = Math.sqrt(Math.max(0, 1 - sin2));
  const opd = 2 * n * Math.max(0, thicknessNm) * cosT;
  const phase = (wl: number) => 0.5 - 0.5 * Math.cos((Math.PI * 2 * opd) / wl);
  return [phase(650), phase(532), phase(450)];
}

/**
 * Schlick Fresnel reflectance approximation.
 */
export function fresnelSchlick(cosTheta: number, f0 = 0.04): number {
  const c = clamp01(cosTheta);
  const f = clamp01(f0);
  return f + (1 - f) * Math.pow(1 - c, 5);
}

/**
 * Multi-wave refractive caustics interference intensity in [0, 1].
 */
export function causticsField(x: number, y: number, t: number, scale = 2.0): number {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 2.0;
  let px = x * s;
  let py = y * s;
  let acc = 0;
  for (let i = 1; i <= 3; i++) {
    const fi = i;
    const nx = px + 0.65 * Math.sin(py * 1.7 + t * (0.9 + fi * 0.2));
    const ny = py + 0.65 * Math.cos(px * 1.7 - t * (0.7 + fi * 0.15));
    const v = Math.abs(Math.sin(nx + ny));
    acc += Math.pow(1 - v, 4) / fi;
    px = nx * 1.32;
    py = ny * 1.32;
  }
  return clamp01(acc * 0.85);
}

function sampleClamped(
  buf: Float32Array,
  w: number,
  h: number,
  fx: number,
  fy: number
): [number, number, number, number] {
  const x = Math.max(0, Math.min(w - 1, fx));
  const y = Math.max(0, Math.min(h - 1, fy));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = x - x0;
  const ty = y - y0;
  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  return [
    lerp(lerp(buf[i00], buf[i10], tx), lerp(buf[i01], buf[i11], tx), ty),
    lerp(lerp(buf[i00 + 1], buf[i10 + 1], tx), lerp(buf[i01 + 1], buf[i11 + 1], tx), ty),
    lerp(lerp(buf[i00 + 2], buf[i10 + 2], tx), lerp(buf[i01 + 2], buf[i11 + 2], tx), ty),
    lerp(lerp(buf[i00 + 3], buf[i10 + 3], tx), lerp(buf[i01 + 3], buf[i11 + 3], tx), ty),
  ];
}

/**
 * 5-band spectral prism dispersion weighted by `spectrumRgb`.
 */
export function dispersionBuffer(
  src: Float32Array,
  w: number,
  h: number,
  amount = 0.008,
  angle = 0
): Float32Array {
  const out = new Float32Array(src.length);
  const minDim = Math.min(w, h);
  const dx = Math.cos(angle) * amount * minDim;
  const dy = Math.sin(angle) * amount * minDim;
  const bands = [450, 500, 550, 600, 660];
  let wr = 0;
  let wg = 0;
  let wb = 0;
  const weights = bands.map((nm) => {
    const c = spectrumRgb(nm);
    wr += c[0];
    wg += c[1];
    wb += c[2];
    return c;
  });
  const invR = wr > 1e-6 ? 1 / wr : 1;
  const invG = wg > 1e-6 ? 1 / wg : 1;
  const invB = wb > 1e-6 ? 1 / wb : 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let k = 0; k < bands.length; k++) {
        const shift = (k / (bands.length - 1) - 0.5) * 2;
        const s = sampleClamped(src, w, h, x + dx * shift, y + dy * shift);
        const wk = weights[k];
        r += s[0] * wk[0];
        g += s[1] * wk[1];
        b += s[2] * wk[2];
      }
      const idx = (y * w + x) * 4;
      out[idx] = r * invR;
      out[idx + 1] = g * invG;
      out[idx + 2] = b * invB;
      out[idx + 3] = src[idx + 3];
    }
  }
  return out;
}

/**
 * Refracts `src` through the luminance gradient of `heightSrc`.
 */
export function refractBuffer(
  src: Float32Array,
  heightSrc: Float32Array,
  w: number,
  h: number,
  strength = 0.03
): Float32Array {
  const out = new Float32Array(src.length);
  const scale = strength * Math.min(w, h) * 2.5;
  const lumaAt = (x: number, y: number) => {
    const cx = Math.max(0, Math.min(w - 1, x));
    const cy = Math.max(0, Math.min(h - 1, y));
    const idx = (cy * w + cx) * 4;
    return 0.2126 * heightSrc[idx] + 0.7152 * heightSrc[idx + 1] + 0.0722 * heightSrc[idx + 2];
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gx = lumaAt(x + 1, y) - lumaAt(x - 1, y);
      const gy = lumaAt(x, y + 1) - lumaAt(x, y - 1);
      const s = sampleClamped(src, w, h, x - gx * scale, y - gy * scale);
      const idx = (y * w + x) * 4;
      out[idx] = s[0];
      out[idx + 1] = s[1];
      out[idx + 2] = s[2];
      out[idx + 3] = s[3];
    }
  }
  return out;
}

/**
 * Polygonal aperture bokeh blur (6-blade hexagon default).
 */
export function bokehBuffer(
  src: Float32Array,
  w: number,
  h: number,
  radius = 4,
  blades = 6
): Float32Array {
  const out = new Float32Array(src.length);
  const rad = Math.max(1, Math.min(10, Math.round(radius)));
  const nBlades = Math.max(3, Math.min(12, Math.round(blades)));
  const sector = (Math.PI * 2) / nBlades;
  const halfSector = sector * 0.5;
  const cosHalf = Math.cos(halfSector);

  const offsets: Array<[number, number]> = [];
  for (let dy = -rad; dy <= rad; dy++) {
    for (let dx = -rad; dx <= rad; dx++) {
      const d = Math.hypot(dx, dy);
      if (d === 0) {
        offsets.push([0, 0]);
        continue;
      }
      const a = Math.atan2(dy, dx);
      const rel = (((a % sector) + sector) % sector) - halfSector;
      const polyR = (rad * cosHalf) / Math.max(0.2, Math.cos(rel));
      if (d <= polyR) offsets.push([dx, dy]);
    }
  }
  const inv = offsets.length > 0 ? 1 / offsets.length : 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let k = 0; k < offsets.length; k++) {
        const sx = Math.max(0, Math.min(w - 1, x + offsets[k][0]));
        const sy = Math.max(0, Math.min(h - 1, y + offsets[k][1]));
        const si = (sy * w + sx) * 4;
        r += src[si];
        g += src[si + 1];
        b += src[si + 2];
      }
      const idx = (y * w + x) * 4;
      out[idx] = r * inv;
      out[idx + 1] = g * inv;
      out[idx + 2] = b * inv;
      out[idx + 3] = src[idx + 3];
    }
  }
  return out;
}

/**
 * Rotated 4-screen CMYK halftone print raster (C=15°, M=75°, Y=0°, K=45°).
 */
export function halftoneCmykBuffer(
  src: Float32Array,
  w: number,
  h: number,
  cellPx = 8,
  baseAngleDeg = 0
): Float32Array {
  const out = new Float32Array(src.length);
  const cell = Math.max(2, Math.min(64, cellPx));
  const dotCov = (x: number, y: number, deg: number, ink: number): number => {
    const a = ((deg + baseAngleDeg) * Math.PI) / 180;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const rx = (x * ca - y * sa) / cell;
    const ry = (x * sa + y * ca) / cell;
    const fx = rx - Math.floor(rx) - 0.5;
    const fy = ry - Math.floor(ry) - 0.5;
    const dist = Math.hypot(fx, fy);
    const radius = Math.sqrt(clamp01(ink)) * 0.55;
    return dist <= radius ? 1 : 0;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const r = clamp01(src[idx]);
      const g = clamp01(src[idx + 1]);
      const b = clamp01(src[idx + 2]);
      const k = 1 - Math.max(r, g, b);
      const denom = Math.max(1e-5, 1 - k);
      const c = (1 - r - k) / denom;
      const m = (1 - g - k) / denom;
      const yy = (1 - b - k) / denom;

      const dc = dotCov(x, y, 15, c);
      const dm = dotCov(x, y, 75, m);
      const dy = dotCov(x, y, 0, yy);
      const dk = dotCov(x, y, 45, k);
      out[idx] = (1 - dc) * (1 - dk);
      out[idx + 1] = (1 - dm) * (1 - dk);
      out[idx + 2] = (1 - dy) * (1 - dk);
      out[idx + 3] = src[idx + 3];
    }
  }
  return out;
}
