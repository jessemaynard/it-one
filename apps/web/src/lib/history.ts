import type { HistoryFrame } from '@ntl/shared';

/** Recorded positions at time t. Moves between consecutive frames only; gaps are not bridged. */
export function historyAt(frames: HistoryFrame[], t: number, maxGap = 120): HistoryFrame['trains'] {
  let lo = 0, hi = frames.length - 1;
  if (hi < 0 || t < frames[0].t) return [];
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (frames[m].t <= t) lo = m; else hi = m - 1;
  }
  const a = frames[lo], b = frames[lo + 1];
  if (t - a.t > maxGap) return [];
  if (!b || b.t - a.t > maxGap) return a.trains;
  const f = (t - a.t) / (b.t - a.t);
  const later = new Map(b.trains.map((x) => [x.id, x]));
  return a.trains.map((x) => {
    const y = later.get(x.id);
    return y ? { ...x, lon: x.lon + (y.lon - x.lon) * f, lat: x.lat + (y.lat - x.lat) * f } : x;
  });
}
