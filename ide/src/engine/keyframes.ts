/**
 * Per-parameter keyframe automation tracks synced deterministically to timeline playback.
 */

export type KeyframeEase = 'linear' | 'smooth' | 'step';

export interface KeyframePoint {
  /** Normalized timeline position in [0, 1]. */
  t: number;
  value: number;
  ease: KeyframeEase;
}

export type KeyframeTrackMap = Record<string, KeyframePoint[]>;
export type KeyframeStore = Record<string, KeyframeTrackMap>;

export function sortKeyframes(track: KeyframePoint[]): KeyframePoint[] {
  return [...track].sort((a, b) => a.t - b.t);
}

/**
 * Evaluates a keyframe track at normalized time `normT` in [0, 1].
 * Returns `null` if the track is empty.
 */
export function evaluateKeyframeTrack(
  track: KeyframePoint[] | undefined,
  normT: number
): number | null {
  if (!track || track.length === 0) return null;
  const t = Math.max(0, Math.min(1, normT));
  if (track.length === 1 || t <= track[0].t) return track[0].value;
  const last = track[track.length - 1];
  if (t >= last.t) return last.value;

  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i];
    const b = track[i + 1];
    if (t >= a.t && t <= b.t) {
      const span = b.t - a.t;
      if (span <= 1e-6) return b.value;
      const u = (t - a.t) / span;
      if (a.ease === 'step') return a.value;
      if (a.ease === 'smooth') {
        const s = u * u * (3 - 2 * u);
        return a.value + (b.value - a.value) * s;
      }
      return a.value + (b.value - a.value) * u;
    }
  }
  return last.value;
}

/**
 * Inserts or updates a keyframe near `normT` (within `epsilon`).
 */
export function upsertKeyframe(
  track: KeyframePoint[] | undefined,
  normT: number,
  value: number,
  ease: KeyframeEase = 'smooth',
  epsilon = 0.015
): KeyframePoint[] {
  const clampedT = Number(Math.max(0, Math.min(1, normT)).toFixed(4));
  const list = track ? [...track] : [];
  const existingIdx = list.findIndex((kf) => Math.abs(kf.t - clampedT) <= epsilon);
  if (existingIdx >= 0) {
    list[existingIdx] = { t: list[existingIdx].t, value, ease: list[existingIdx].ease };
  } else {
    list.push({ t: clampedT, value, ease });
  }
  return sortKeyframes(list);
}

/**
 * Toggles a keyframe at `normT`: removes it if one exists within `epsilon`, otherwise inserts it.
 */
export function toggleKeyframeAt(
  track: KeyframePoint[] | undefined,
  normT: number,
  value: number,
  ease: KeyframeEase = 'smooth',
  epsilon = 0.02
): KeyframePoint[] {
  const clampedT = Number(Math.max(0, Math.min(1, normT)).toFixed(4));
  const list = track ? [...track] : [];
  const existingIdx = list.findIndex((kf) => Math.abs(kf.t - clampedT) <= epsilon);
  if (existingIdx >= 0) {
    list.splice(existingIdx, 1);
    return sortKeyframes(list);
  }
  list.push({ t: clampedT, value, ease });
  return sortKeyframes(list);
}

/**
 * Cycles the easing curve of the keyframe nearest `normT` (linear -> smooth -> step).
 */
export function cycleKeyframeEase(
  track: KeyframePoint[] | undefined,
  normT: number,
  epsilon = 0.03
): KeyframePoint[] | null {
  if (!track || track.length === 0) return null;
  const idx = track.findIndex((kf) => Math.abs(kf.t - normT) <= epsilon);
  if (idx < 0) return null;
  const order: KeyframeEase[] = ['smooth', 'linear', 'step'];
  const cur = track[idx];
  const nextEase = order[(order.indexOf(cur.ease) + 1) % order.length];
  const copy = [...track];
  copy[idx] = { ...cur, ease: nextEase };
  return copy;
}
