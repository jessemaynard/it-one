import type { LngLat, Segment } from './contracts.ts';

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

export function distance(a: LngLat, b: LngLat): number {
  const x = rad(b[0] - a[0]) * Math.cos(rad((a[1] + b[1]) / 2));
  const y = rad(b[1] - a[1]);
  return Math.hypot(x, y) * R;
}

export interface Path { coords: LngLat[]; cum: number[]; length: number }

export function makePath(coords: LngLat[]): Path {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + distance(coords[i - 1], coords[i]));
  return { coords, cum, length: cum[cum.length - 1] ?? 0 };
}

/** Concatenate segment geometry. Unknown keys are skipped. */
export function pathFromSegments(keys: string[], segments: Record<string, Segment>): Path {
  const coords: LngLat[] = [];
  for (const k of keys) {
    const s = segments[k];
    if (!s) continue;
    coords.push(...(coords.length ? s.coords.slice(1) : s.coords));
  }
  return makePath(coords);
}

/** Point and compass bearing (degrees) at distance d, clamped to the path. */
export function pointAlong(p: Path, d: number): { position: LngLat; bearing: number } | null {
  const n = p.coords.length;
  if (n === 0) return null;
  if (n === 1) return { position: p.coords[0], bearing: 0 };
  const t = Math.max(0, Math.min(d, p.length));
  let lo = 1, hi = n - 1;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (p.cum[m] < t) lo = m + 1; else hi = m;
  }
  const a = p.coords[lo - 1], b = p.coords[lo];
  const span = p.cum[lo] - p.cum[lo - 1];
  const f = span ? (t - p.cum[lo - 1]) / span : 0;
  const bearing = (Math.atan2((b[0] - a[0]) * Math.cos(rad(a[1])), b[1] - a[1]) * 180) / Math.PI;
  return { position: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], bearing: (bearing + 360) % 360 };
}
