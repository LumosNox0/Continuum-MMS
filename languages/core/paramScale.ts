import { FbmslParamDecl, FbmslParamScale } from './types';

/**
 * Standard logarithmic and exponential parameter scaling helpers.
 *
 * Distinction:
 * - `log` (logarithmic domain): equal slider travel covers equal *ratios*
 *   (e.g. octaves with base 2, decades/music Hz with base 10, natural base e).
 *   Requires positive bounds (falls back gracefully to linear if min <= 0).
 *   Forward: v(s) = min * (max / min)^s
 *   Inverse: s(v) = log_b(v / min) / log_b(max / min)
 *
 * - `exp` (exponential response curve): works for *any* range including 0 or
 *   negative values. Concentrates fine precision near `min` and accelerates
 *   toward `max`.
 *   For base `b` (default `e` ≈ 2.71828, or preset `10`):
 *   k = ln(b) * (b === Math.E ? Math.E : 1) -> gentle for exp(e), steep for exp(10)
 *   Forward: t = (exp(k * s) - 1) / (exp(k) - 1), v(s) = min + (max - min) * t
 *   Inverse: s(v) = ln(1 + t * (exp(k) - 1)) / k
 */

export function resolveParamScalePreset(
  kind: 'log' | 'exp',
  rawArg?: string | number
): FbmslParamScale {
  if (rawArg === undefined || rawArg === null || rawArg === '') {
    return kind === 'log'
      ? { kind: 'log', base: 10, preset: '10' }
      : { kind: 'exp', base: Math.E, preset: 'e' };
  }

  if (typeof rawArg === 'number' && Number.isFinite(rawArg) && rawArg > 1) {
    const preset =
      Math.abs(rawArg - Math.E) < 1e-4
        ? 'e'
        : Math.abs(rawArg - 10) < 1e-4
        ? '10'
        : Math.abs(rawArg - 2) < 1e-4
        ? '2'
        : String(rawArg);
    return { kind, base: rawArg, preset };
  }

  const key = String(rawArg).trim().toLowerCase();
  if (kind === 'log') {
    if (key === '10' || key === 'music' || key === 'freq' || key === 'decade' || key === 'dec') {
      return { kind: 'log', base: 10, preset: key === '10' ? '10' : key };
    }
    if (key === '2' || key === 'octave' || key === 'oct') {
      return { kind: 'log', base: 2, preset: key === '2' ? '2' : key };
    }
    if (key === 'e' || key === 'ln' || key === 'nat' || key === 'natural') {
      return { kind: 'log', base: Math.E, preset: 'e' };
    }
    const n = Number(key);
    if (Number.isFinite(n) && n > 1) {
      return { kind: 'log', base: n, preset: String(n) };
    }
    return { kind: 'log', base: 10, preset: '10' };
  }

  // kind === 'exp'
  if (key === 'e' || key === 'nat' || key === 'natural') {
    return { kind: 'exp', base: Math.E, preset: 'e' };
  }
  if (key === '10' || key === 'decade' || key === 'dec') {
    return { kind: 'exp', base: 10, preset: '10' };
  }
  if (key === '2' || key === 'oct' || key === 'octave') {
    return { kind: 'exp', base: 2, preset: '2' };
  }
  const n = Number(key);
  if (Number.isFinite(n) && n > 1) {
    return { kind: 'exp', base: n, preset: String(n) };
  }
  return { kind: 'exp', base: Math.E, preset: 'e' };
}

function getExpCurvature(base: number): number {
  const b = Number.isFinite(base) && base > 1 ? base : Math.E;
  // Base e gives a natural k ≈ 2.72 feel; base 10 gives a stronger k ≈ 4.6 steep curve;
  // base 2 gives a gentle k ≈ 1.39 curve.
  return Math.max(0.25, Math.min(12, Math.log(b) * 2.0));
}

export function sliderToParamValue(
  norm: number,
  param: Pick<FbmslParamDecl, 'min' | 'max' | 'step' | 'scale'>
): number {
  const s = Math.max(0, Math.min(1, Number.isFinite(norm) ? norm : 0));
  const { min, max, scale } = param;
  if (!(max > min)) return min;

  let raw: number;
  if (!scale || scale.kind === 'linear') {
    raw = min + (max - min) * s;
  } else if (scale.kind === 'log') {
    if (min > 0 && max > 0) {
      const b = scale.base && scale.base > 1 ? scale.base : 10;
      const logMin = Math.log(min) / Math.log(b);
      const logMax = Math.log(max) / Math.log(b);
      raw = Math.pow(b, logMin + (logMax - logMin) * s);
    } else {
      // Safe shifted log mapping for ranges touching 0 or negative
      const k = getExpCurvature(scale.base ?? 10);
      const t = (Math.exp(k * s) - 1) / (Math.exp(k) - 1);
      raw = min + (max - min) * t;
    }
  } else {
    const k = getExpCurvature(scale.base ?? Math.E);
    const t = (Math.exp(k * s) - 1) / (Math.exp(k) - 1);
    raw = min + (max - min) * t;
  }

  // Clamp strictly into [min, max]
  const clamped = Math.max(min, Math.min(max, raw));
  if (param.step > 0 && (!scale || scale.kind === 'linear')) {
    return Math.max(min, Math.min(max, min + Math.round((clamped - min) / param.step) * param.step));
  }
  return clamped;
}

export function paramValueToSlider(
  value: number,
  param: Pick<FbmslParamDecl, 'min' | 'max' | 'scale'>
): number {
  const { min, max, scale } = param;
  if (!(max > min)) return 0;
  const v = Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));

  if (!scale || scale.kind === 'linear') {
    return (v - min) / (max - min);
  }
  if (scale.kind === 'log') {
    if (min > 0 && max > 0) {
      const b = scale.base && scale.base > 1 ? scale.base : 10;
      const logMin = Math.log(min) / Math.log(b);
      const logMax = Math.log(max) / Math.log(b);
      if (Math.abs(logMax - logMin) < 1e-12) return 0;
      return Math.max(0, Math.min(1, (Math.log(v) / Math.log(b) - logMin) / (logMax - logMin)));
    }
    const k = getExpCurvature(scale.base ?? 10);
    const t = (v - min) / (max - min);
    return Math.max(0, Math.min(1, Math.log(1 + t * (Math.exp(k) - 1)) / k));
  }
  const k = getExpCurvature(scale.base ?? Math.E);
  const t = (v - min) / (max - min);
  return Math.max(0, Math.min(1, Math.log(1 + t * (Math.exp(k) - 1)) / k));
}

export function formatParamScaleBadge(scale?: FbmslParamScale): string | null {
  if (!scale || scale.kind === 'linear') return null;
  const b = scale.base ?? (scale.kind === 'log' ? 10 : Math.E);
  const sub =
    Math.abs(b - Math.E) < 1e-4
      ? 'e'
      : Math.abs(b - 10) < 1e-4
      ? '10'
      : Math.abs(b - 2) < 1e-4
      ? '2'
      : String(Number(b.toFixed(2)));
  return `${scale.kind}${sub === '10' ? '₁₀' : sub === '2' ? '₂' : sub === 'e' ? 'ₑ' : `(${sub})`}`;
}

export function formatParamScaleSyntax(scale?: FbmslParamScale): string {
  if (!scale || scale.kind === 'linear') return '';
  if (!scale.preset) return scale.kind;
  return `${scale.kind}(${scale.preset})`;
}
