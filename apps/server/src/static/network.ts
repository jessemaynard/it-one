import { distance, makePath, type Complex, type Direction, type LngLat, type Network, type Segment, type Station } from '@ntl/shared';
import type { Gtfs } from './gtfs.ts';

export const segKey = (a: string, b: string) => `${a}>${b}`;

/** Closest point on the polyline at or after vertex `from`: returns segment index, fraction and error (m). */
function project(line: LngLat[], p: LngLat, from: number) {
  let best = { i: from, f: 0, err: Infinity };
  const k = Math.cos((p[1] * Math.PI) / 180);
  for (let i = from; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    const dx = (b[0] - a[0]) * k, dy = b[1] - a[1];
    const len = dx * dx + dy * dy;
    const f = len ? Math.max(0, Math.min(1, (((p[0] - a[0]) * k) * dx + (p[1] - a[1]) * dy) / len)) : 0;
    const err = distance(p, [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
    if (err < best.err) best = { i, f, err };
  }
  return best;
}

const lerp = (a: LngLat, b: LngLat, f: number): LngLat => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
const round = (c: LngLat): LngLat => [Math.round(c[0] * 1e6) / 1e6, Math.round(c[1] * 1e6) / 1e6];

/** Geometry between two stations cut from a shape, or null if the shape does not pass both in order. */
export function cutShape(shape: LngLat[], a: LngLat, b: LngLat, maxError = 350): LngLat[] | null {
  if (shape.length < 2) return null;
  const pa = project(shape, a, 0);
  const pb = project(shape, b, pa.i);
  if (pa.err > maxError || pb.err > maxError || (pb.i === pa.i && pb.f <= pa.f)) return null;
  const out = [lerp(shape[pa.i], shape[pa.i + 1], pa.f)];
  for (let i = pa.i + 1; i <= pb.i; i++) out.push(shape[i]);
  out.push(lerp(shape[pb.i], shape[pb.i + 1], pb.f));
  return out.map(round).filter((c, i, arr) => i === 0 || c[0] !== arr[i - 1][0] || c[1] !== arr[i - 1][1]);
}

export function buildSegments(g: Gtfs): { segments: Record<string, Segment>; straight: string[] } {
  const segments: Record<string, Segment> = {};
  const routes = new Map<string, Set<string>>();
  const missing = new Set<string>();
  const seen = new Set<string>();
  const pos = (id: string): LngLat => { const s = g.stops.get(id)!; return [s.lon, s.lat]; };

  for (const t of g.trips) {
    for (let i = 1; i < t.stops.length; i++) {
      const a = t.stops[i - 1], b = t.stops[i];
      if (a === b || !g.stops.has(a) || !g.stops.has(b)) continue;
      const key = segKey(a, b);
      let r = routes.get(key);
      if (!r) routes.set(key, (r = new Set()));
      r.add(t.routeId);
      if (segments[key]) continue;
      const memo = `${key}|${t.shapeId}`;
      if (!t.shapeId || seen.has(memo)) { missing.add(key); continue; }
      seen.add(memo);
      const coords = cutShape(g.shapes.get(t.shapeId) ?? [], pos(a), pos(b));
      if (coords && coords.length > 1) segments[key] = { coords, length: Math.round(makePath(coords).length), routes: [] };
      else missing.add(key);
    }
  }
  const straight: string[] = [];
  for (const key of missing) {
    if (segments[key]) continue;
    const [a, b] = key.split('>');
    const rev = segments[segKey(b, a)];
    const coords = rev ? [...rev.coords].reverse() : [pos(a), pos(b)];
    if (!rev) straight.push(key);
    segments[key] = { coords, length: Math.round(makePath(coords).length), routes: [] };
  }
  for (const [key, r] of routes) if (segments[key]) segments[key].routes = [...r].sort();
  return { segments, straight };
}

function complexesOf(g: Gtfs): Complex[] {
  const parent = new Map<string, string>([...g.stops.keys()].map((k) => [k, k]));
  const find = (x: string): string => { let p = parent.get(x)!; while (p !== x) { x = p; p = parent.get(x)!; } return x; };
  for (const t of g.transfers) if (parent.has(t.from) && parent.has(t.to)) parent.set(find(t.from), find(t.to));
  const groups = new Map<string, string[]>();
  for (const id of g.stops.keys()) { const r = find(id); groups.set(r, [...(groups.get(r) ?? []), id]); }
  return [...groups.values()].map((ids) => {
    ids.sort();
    const names = [...new Set(ids.map((i) => g.stops.get(i)!.name))];
    return { id: ids[0], name: names.join(' / '), stationIds: ids };
  });
}

/**
 * `regular` (base timetable) defines which routes normally serve a station and the line diagrams;
 * `supp` (supplemented, includes planned service changes) contributes every drawable segment.
 */
export function buildNetwork(regular: Gtfs, supp: Gtfs, builtAt: number): { network: Network; straight: string[] } {
  const merged: Gtfs = { ...supp, trips: [...supp.trips, ...regular.trips], shapes: new Map([...regular.shapes, ...supp.shapes]), stops: new Map([...regular.stops, ...supp.stops]) };
  const { segments, straight } = buildSegments(merged);
  const complexes = complexesOf(merged);
  const complexOf = new Map(complexes.flatMap((c) => c.stationIds.map((s) => [s, c.id] as const)));

  const stationRoutes = new Map<string, Set<string>>();
  const patterns = new Map<string, { routeId: string; direction: Direction; stationIds: string[]; tripCount: number }>();
  for (const t of regular.trips) {
    for (const s of t.stops) (stationRoutes.get(s) ?? stationRoutes.set(s, new Set()).get(s)!).add(t.routeId);
    const k = `${t.routeId}|${t.direction}|${t.stops.join(',')}`;
    const p = patterns.get(k);
    if (p) p.tripCount++;
    else patterns.set(k, { routeId: t.routeId, direction: t.direction, stationIds: t.stops, tripCount: 1 });
  }
  const order = new Map(regular.routes.map((r) => [r.id, r.sortOrder]));
  const stations: Station[] = [...merged.stops.values()].map((s) => ({
    ...s,
    routes: [...(stationRoutes.get(s.id) ?? [])].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)),
    complexId: complexOf.get(s.id) ?? s.id,
    borough: null, neighborhood: null, ada: null, adaNotes: null,
  }));

  // keep the longest patterns per route/direction, most used first, at most three
  const grouped = new Map<string, Network['linePatterns']>();
  for (const p of patterns.values()) {
    const k = `${p.routeId}|${p.direction}`;
    grouped.set(k, [...(grouped.get(k) ?? []), p]);
  }
  const linePatterns = [...grouped.values()].flatMap((ps) => ps.sort((a, b) => b.tripCount - a.tripCount).slice(0, 3));

  return { network: { gtfsVersion: supp.version, builtAt, routes: regular.routes, stations, complexes, segments, linePatterns }, straight };
}
