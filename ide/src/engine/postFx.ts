/**
 * Non-destructive post-FX grading pass applied cleanly to viewport previews
 * and raster/video/GIF exports alike.
 */

export interface PostFxSettings {
  enabled: boolean;
  exposure: number; // 0.5 .. 2.0 (default 1.0)
  gamma: number; // 0.6 .. 2.2 (default 1.0)
  saturation: number; // 0.0 .. 2.0 (default 1.0)
  bloom: number; // 0.0 .. 1.0 (default 0.0)
  vignette: number; // 0.0 .. 1.0 (default 0.0)
  grain: number; // 0.0 .. 0.4 (default 0.0)
}

export const DEFAULT_POST_FX: PostFxSettings = {
  enabled: false,
  exposure: 1.0,
  gamma: 1.0,
  saturation: 1.0,
  bloom: 0.0,
  vignette: 0.0,
  grain: 0.0,
};

export function isPostFxActive(fx: PostFxSettings | undefined): boolean {
  if (!fx || !fx.enabled) return false;
  return (
    Math.abs(fx.exposure - 1.0) > 1e-3 ||
    Math.abs(fx.gamma - 1.0) > 1e-3 ||
    Math.abs(fx.saturation - 1.0) > 1e-3 ||
    fx.bloom > 1e-3 ||
    fx.vignette > 1e-3 ||
    fx.grain > 1e-3
  );
}

/**
 * Applies exposure, saturation, gamma, subtle film grain, bloom glow, and vignette
 * in-place to a 2D canvas context. Reuses a small scratch canvas for bloom.
 */
let scratchCanvas: HTMLCanvasElement | null = null;
let scratchCtx: CanvasRenderingContext2D | null = null;

function getScratch(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  if (!scratchCanvas) {
    scratchCanvas = document.createElement('canvas');
    scratchCtx = scratchCanvas.getContext('2d');
  }
  if (!scratchCanvas || !scratchCtx) return null;
  if (scratchCanvas.width !== w || scratchCanvas.height !== h) {
    scratchCanvas.width = w;
    scratchCanvas.height = h;
  }
  return [scratchCanvas, scratchCtx];
}

export function applyPostFxToCanvas(
  canvas: HTMLCanvasElement,
  fx: PostFxSettings,
  seed = 0
): void {
  if (!isPostFxActive(fx)) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  if (w <= 0 || h <= 0) return;

  // 1. Soft bloom via downsampled additive blur
  if (fx.bloom > 0.01) {
    const bw = Math.max(8, Math.round(w * 0.25));
    const bh = Math.max(8, Math.round(h * 0.25));
    const scratch = getScratch(bw, bh);
    if (scratch) {
      const [sc, sctx] = scratch;
      sctx.clearRect(0, 0, bw, bh);
      sctx.filter = `blur(${Math.max(2, Math.round(4 + fx.bloom * 10))}px) brightness(1.15)`;
      sctx.drawImage(canvas, 0, 0, bw, bh);
      sctx.filter = 'none';
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.85, fx.bloom * 0.72);
      ctx.drawImage(sc, 0, 0, w, h);
      ctx.restore();
    }
  }

  // 2. Per-pixel exposure, saturation, gamma, and grain
  const needsPixelPass =
    Math.abs(fx.exposure - 1.0) > 1e-3 ||
    Math.abs(fx.gamma - 1.0) > 1e-3 ||
    Math.abs(fx.saturation - 1.0) > 1e-3 ||
    fx.grain > 1e-3;

  if (needsPixelPass) {
    const img = ctx.getImageData(0, 0, w, h);
    const data = img.data;
    const exp = Math.max(0.1, fx.exposure);
    const sat = Math.max(0, fx.saturation);
    const invGamma = 1 / Math.max(0.1, fx.gamma);
    const useGamma = Math.abs(fx.gamma - 1.0) > 1e-3;
    const grainAmp = fx.grain * 42;
    let rng = ((Math.floor(seed * 9973) + 1337) | 0) >>> 0;

    for (let i = 0; i < data.length; i += 4) {
      let r = (data[i] / 255) * exp;
      let g = (data[i + 1] / 255) * exp;
      let b = (data[i + 2] / 255) * exp;

      if (Math.abs(sat - 1.0) > 1e-3) {
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = lum + (r - lum) * sat;
        g = lum + (g - lum) * sat;
        b = lum + (b - lum) * sat;
      }

      if (useGamma) {
        r = r > 0 ? Math.pow(r, invGamma) : 0;
        g = g > 0 ? Math.pow(g, invGamma) : 0;
        b = b > 0 ? Math.pow(b, invGamma) : 0;
      }

      let dr = r * 255;
      let dg = g * 255;
      let db = b * 255;

      if (grainAmp > 0.01) {
        rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
        const n = ((rng >>> 24) / 255 - 0.5) * grainAmp;
        dr += n;
        dg += n;
        db += n;
      }

      data[i] = dr < 0 ? 0 : dr > 255 ? 255 : dr;
      data[i + 1] = dg < 0 ? 0 : dg > 255 ? 255 : dg;
      data[i + 2] = db < 0 ? 0 : db > 255 ? 255 : db;
    }
    ctx.putImageData(img, 0, 0);
  }

  // 3. Radial vignette
  if (fx.vignette > 0.01) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const outer = Math.hypot(cx, cy);
    const grad = ctx.createRadialGradient(cx, cy, outer * 0.35, cx, cy, outer);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.92, fx.vignette * 0.88).toFixed(3)})`);
    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

/** Builds a fast CSS filter string for live WebGL preview when only simple grading is active. */
export function buildCssFilterForPostFx(fx: PostFxSettings): string | undefined {
  if (!isPostFxActive(fx)) return undefined;
  const parts: string[] = [];
  if (Math.abs(fx.exposure - 1.0) > 1e-3) parts.push(`brightness(${fx.exposure.toFixed(3)})`);
  if (Math.abs(fx.saturation - 1.0) > 1e-3) parts.push(`saturate(${fx.saturation.toFixed(3)})`);
  if (Math.abs(fx.gamma - 1.0) > 1e-3) {
    const c = Math.max(0.5, Math.min(2, 1 / fx.gamma));
    parts.push(`contrast(${c.toFixed(3)})`);
  }
  return parts.length > 0 ? parts.join(' ') : undefined;
}
