import type { Keyframe } from './contracts.ts';

/** Distance along the path at time t. Holds at the first/last keyframe: never extrapolates. */
export function distanceAt(kf: Keyframe[], t: number): number | null {
  if (!kf.length) return null;
  if (t <= kf[0].t) return kf[0].d;
  for (let i = 1; i < kf.length; i++) {
    const a = kf[i - 1], b = kf[i];
    if (t <= b.t) {
      if (b.t === a.t) return b.d;
      const f = (t - a.t) / (b.t - a.t);
      // smoothstep on moving legs approximates acceleration/braking; endpoints are unchanged
      const e = a.d === b.d ? f : f * f * (3 - 2 * f);
      return a.d + (b.d - a.d) * e;
    }
  }
  return kf[kf.length - 1].d;
}
