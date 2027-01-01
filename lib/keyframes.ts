// Keyframe animation engine (After Effects-style timeline).
// Linear interpolation today; easing plugs in later via the interpolator
// argument of sampleTrack / sampleAllTracks.

export interface Keyframe {
  id: string;
  /** Position on the timeline in seconds. */
  time: number;
  value: number;
}

export interface Track {
  /** Animatable parameter id (see lib/animatable-params.ts). */
  paramId: string;
  /** Sorted by time ascending — maintained by the store actions. */
  keyframes: Keyframe[];
}

/**
 * Interpolator between two keyframe values. `t` is the normalized position
 * between the keyframes (0..1). Easing functions will be implemented as
 * additional interpolators passed here.
 */
export type Interpolator = (a: number, b: number, t: number) => number;

export const linearInterpolation: Interpolator = (a, b, t) => a + (b - a) * t;

let keyframeIdCounter = 0;
export const createKeyframeId = () =>
  `kf_${Date.now().toString(36)}_${(keyframeIdCounter++).toString(36)}`;

export function sortKeyframes(keyframes: Keyframe[]): Keyframe[] {
  return [...keyframes].sort((a, b) => a.time - b.time);
}

/** Insert (or replace a keyframe within tolerance) keeping time order. */
export function upsertKeyframe(
  keyframes: Keyframe[],
  time: number,
  value: number,
  tolerance = 0.01,
): Keyframe[] {
  const existing = keyframes.findIndex(
    (k) => Math.abs(k.time - time) <= tolerance,
  );
  const next =
    existing >= 0
      ? keyframes.map((k, i) => (i === existing ? { ...k, value, time } : k))
      : [...keyframes, { id: createKeyframeId(), time, value }];
  return sortKeyframes(next);
}

/** Sample a single track at `time`. Clamps outside the keyframe range. */
export function sampleTrack(
  track: Track,
  time: number,
  interpolate: Interpolator = linearInterpolation,
): number | null {
  const { keyframes } = track;
  if (keyframes.length === 0) return null;
  if (keyframes.length === 1) return keyframes[0].value;

  const first = keyframes[0];
  const last = keyframes[keyframes.length - 1];
  if (time <= first.time) return first.value;
  if (time >= last.time) return last.value;

  for (let i = 0; i < keyframes.length - 1; i++) {
    const a = keyframes[i];
    const b = keyframes[i + 1];
    if (time >= a.time && time <= b.time) {
      const span = b.time - a.time;
      const t = span <= 0 ? 1 : (time - a.time) / span;
      return interpolate(a.value, b.value, t);
    }
  }
  return last.value;
}

/** Sample every track; returns paramId → value for tracks with keyframes. */
export function sampleAllTracks(
  tracks: Track[],
  time: number,
  interpolate: Interpolator = linearInterpolation,
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const track of tracks) {
    const value = sampleTrack(track, time, interpolate);
    if (value !== null) result[track.paramId] = value;
  }
  return result;
}

export const TIMELINE_MIN_DURATION = 5; // seconds
export const TIMELINE_MAX_DURATION = 300; // 5 minutes

/** Playhead resolution: positions snap to 10 ms steps (scrub + playback). */
export const TIMELINE_QUANTUM = 0.01; // seconds

export const quantizeTimelineTime = (t: number) =>
  Math.round(t / TIMELINE_QUANTUM) * TIMELINE_QUANTUM;

export const clampTimelineDuration = (d: number) =>
  Math.min(TIMELINE_MAX_DURATION, Math.max(TIMELINE_MIN_DURATION, d));
