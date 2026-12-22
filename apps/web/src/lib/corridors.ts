/**
 * Lays out route geometry so that services sharing a street stay distinguishable:
 * each colour on a corridor gets its own lateral slot.
 */
import { distance, makePath, pointAlong, type LngLat, type Network, type Segment } from '@ntl/shared';

export interface Line {
  id: string; // "<a>~<b>|<color>"
  color: string;
  routes: string[];
  coords: LngLat[];
  slot: number; // lateral offset in line widths, right of the canonical direction
}
export interface SegmentLayout { slot: Record<string, number>; reversed: boolean }
export interface Layout { lines: Line[]; segments: Record<string, SegmentLayout> }

const CELL_LAT = 0.0004; // ~45 m
const CELL_LON = 0.00052;
const cell = (p: LngLat) => [Math.floor(p[0] / CELL_LON), Math.floor(p[1] / CELL_LAT)] as const;

export function samplesOf(coords: LngLat[], step = 30): LngLat[] {
  const path = makePath(coords);
  const n = Math.max(1, Math.ceil(path.length / step));
  const out: LngLat[] = [];
  for (let i = 0; i <= n; i++) out.push(pointAlong(path, (path.length * i) / n)!.position);
  return out;
}

const orient = (key: string) => {
  const [a, b] = key.split('>');
  return { pair: a < b ? `${a}~${b}` : `${b}~${a}`, reversed: a > b };
};

export function layoutNetwork(network: Pick<Network, 'segments' | 'routes'>): Layout {
  const colorOf = new Map(network.routes.map((r) => [r.id, r.color.toUpperCase()]));
  const order = [...new Set([...network.routes].sort((a, b) => a.sortOrder - b.sortOrder).map((r) => r.color.toUpperCase()))];

  const pairs = new Map<string, { coords: LngLat[]; colors: Map<string, Set<string>>; samples: LngLat[] }>();
  for (const [key, seg] of Object.entries(network.segments)) {
    if (seg.coords.length < 2) continue;
    const { pair, reversed } = orient(key);
    let p = pairs.get(pair);
    if (!p) {
      const coords = reversed ? [...seg.coords].reverse() : seg.coords;
      pairs.set(pair, (p = { coords, colors: new Map(), samples: samplesOf(coords) }));
    }
    for (const r of seg.routes) {
      const c = colorOf.get(r);
      if (!c) continue;
      if (!p.colors.has(c)) p.colors.set(c, new Set());
      p.colors.get(c)!.add(r);
    }
  }

  const grid = new Map<string, Set<string>>();
  for (const p of pairs.values()) {
    for (const s of p.samples) {
      const [x, y] = cell(s);
      const k = `${x},${y}`;
      let set = grid.get(k);
      if (!set) grid.set(k, (set = new Set()));
      for (const c of p.colors.keys()) set.add(c);
    }
  }

  const lines: Line[] = [];
  const slots = new Map<string, Record<string, number>>();
  for (const [pair, p] of pairs) {
    const hits = new Map<string, number>();
    for (const s of p.samples) {
      const [x, y] = cell(s);
      const near = new Set<string>();
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) grid.get(`${x + i},${y + j}`)?.forEach((c) => near.add(c));
      for (const c of near) hits.set(c, (hits.get(c) ?? 0) + 1);
    }
    // a colour belongs to this corridor if it runs alongside for most of the segment
    const present = order.filter((c) => p.colors.has(c) || (hits.get(c) ?? 0) >= p.samples.length * 0.6);
    const slot: Record<string, number> = {};
    for (const [color, routes] of p.colors) {
      slot[color] = present.indexOf(color) - (present.length - 1) / 2;
      lines.push({ id: `${pair}|${color}`, color, routes: [...routes], coords: p.coords, slot: slot[color] });
    }
    slots.set(pair, slot);
  }

  const segments: Layout['segments'] = {};
  for (const key of Object.keys(network.segments)) {
    const { pair, reversed } = orient(key);
    segments[key] = { slot: slots.get(pair) ?? {}, reversed };
  }
  return { lines, segments };
}

/** Move a point `metres` to the right of a compass bearing. */
export function offsetRight(p: LngLat, bearing: number, metres: number): LngLat {
  const a = ((bearing + 90) * Math.PI) / 180;
  const lat = 111195;
  return [p[0] + (metres * Math.sin(a)) / (lat * Math.cos((p[1] * Math.PI) / 180)), p[1] + (metres * Math.cos(a)) / lat];
}

/** Douglas-Peucker, tolerance in metres. Endpoints are preserved. */
export function simplify(coords: LngLat[], tolerance: number): LngLat[] {
  if (coords.length < 3) return coords;
  const a = coords[0], b = coords[coords.length - 1];
  const k = Math.cos((a[1] * Math.PI) / 180);
  const bx = (b[0] - a[0]) * k, by = b[1] - a[1];
  const len2 = bx * bx + by * by;
  let worst = 0, at = 0;
  for (let i = 1; i < coords.length - 1; i++) {
    const px = (coords[i][0] - a[0]) * k, py = coords[i][1] - a[1];
    const f = len2 ? Math.max(0, Math.min(1, (px * bx + py * by) / len2)) : 0;
    const d = distance(coords[i], [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
    if (d > worst) { worst = d; at = i; }
  }
  if (worst <= tolerance) return [a, b];
  return [...simplify(coords.slice(0, at + 1), tolerance).slice(0, -1), ...simplify(coords.slice(at), tolerance)];
}

export type Structure = 'underground' | 'elevated' | 'at_grade';

/** Look up the tagged structure of the nearest mapped track for points along the network. */
export function structureIndex(features: { geometry: { type: string; coordinates: unknown }; properties: Record<string, unknown> | null }[]) {
  const grid = new Map<string, { p: LngLat; s: Structure }[]>();
  for (const f of features) {
    const s = f.properties?.structure as Structure;
    if (s !== 'underground' && s !== 'elevated' && s !== 'at_grade') continue;
    const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates as LngLat[]]
      : f.geometry.type === 'MultiLineString' ? (f.geometry.coordinates as LngLat[][]) : [];
    for (const line of lines) {
      for (const p of samplesOf(line, 25)) {
        const [x, y] = cell(p);
        const k = `${x},${y}`;
        (grid.get(k) ?? grid.set(k, []).get(k)!).push({ p, s });
      }
    }
  }
  return (p: LngLat): Structure | null => {
    const [x, y] = cell(p);
    let best: Structure | null = null, bd = 60;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const c of grid.get(`${x + i},${y + j}`) ?? []) {
        const d = distance(p, c.p);
        if (d < bd) { bd = d; best = c.s; }
      }
    }
    return best;
  };
}

/** Schematic heights in metres. Not surveyed depths. */
export const LEVEL: Record<Structure, number> = { elevated: 90, at_grade: 0, underground: -110 };

export function segmentLevels(segments: Record<string, Segment>, lookup: ((p: LngLat) => Structure | null) | null) {
  const out = new Map<string, [number, number, number][]>();
  for (const [key, seg] of Object.entries(segments)) {
    const pts = samplesOf(seg.coords, 40);
    let last: Structure = 'underground';
    out.set(key, pts.map((p) => {
      last = lookup?.(p) ?? last;
      return [p[0], p[1], LEVEL[last]];
    }));
  }
  return out;
}
