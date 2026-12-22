/**
 * Turns snapshot keyframes into the position shown on screen.
 *  - positions come only from keyframes (distanceAt clamps, so nothing is extrapolated)
 *  - a new snapshot is blended in from whatever is currently displayed
 *  - a small backwards correction holds the train still until the estimate catches up
 */
import {
  distance, distanceAt, pathFromSegments, pointAlong,
  type LngLat, type Path, type Segment, type Train,
} from '@ntl/shared';
import { evidenceTime, expired } from './freshness.ts';

export const BLEND_SECONDS = 3;
/** backwards corrections smaller than this are held, larger ones are shown */
export const HOLD_METERS = 250;
/** jumps longer than this are not animated (a blend would cross the city) */
export const SNAP_METERS = 2500;

export interface Geometry { path: Path; keys: string[]; starts: number[] }

const cache = new WeakMap<Record<string, Segment>, Map<string, Geometry>>();

export function geometryFor(keys: string[], segments: Record<string, Segment>): Geometry {
  let m = cache.get(segments);
  if (!m) cache.set(segments, (m = new Map()));
  const id = keys.join('|');
  let g = m.get(id);
  if (!g) {
    // with a segment missing (timetable changed under us) distances would be wrong: draw nothing
    const present = keys.every((k) => segments[k]) ? keys : [];
    const path = pathFromSegments(present, segments);
    const starts: number[] = [];
    let at = 0;
    let vertex = 0;
    for (const k of present) {
      starts.push(at);
      vertex += segments[k].coords.length - (starts.length > 1 ? 1 : 0);
      at = path.cum[vertex - 1] ?? at;
    }
    g = { path, keys: present, starts };
    if (m.size > 4000) m.clear();
    m.set(id, g);
  }
  return g;
}

export function segmentAt(g: Geometry, d: number): number {
  let i = g.starts.length - 1;
  while (i > 0 && g.starts[i] > d) i--;
  return i;
}

/** Re-express a distance on one path as a distance on another, via the shared segment. */
export function mapDistance(from: Geometry, d: number, to: Geometry): number | null {
  if (from === to) return d;
  if (!from.keys.length) return null;
  const i = segmentAt(from, d);
  const j = to.keys.indexOf(from.keys[i]);
  return j < 0 ? null : to.starts[j] + (d - from.starts[i]);
}

export interface Shown {
  train: Train;
  position: LngLat;
  bearing: number;
  d: number | null;
  geometry: Geometry | null;
}

interface State extends Shown {
  blendStart: number;
  gap: number; // metres still to make up along the path (target - shown) when the blend began
  from: LngLat | null; // free-space blend when the old position is not on the new path
  holding: boolean;
}

const smooth = (f: number) => f * f * (3 - 2 * f);

export class MotionController {
  private states = new Map<string, State>();

  /** Replace the train list. `now` is corrected server time in seconds. */
  update(trains: Train[], segments: Record<string, Segment>, now: number) {
    const next = new Map<string, State>();
    for (const train of trains) {
      if (train.classification === 'unknown' || expired(train, now)) continue;
      let geometry: Geometry | null = null;
      let target: number | null = null;
      if (train.keyframes.length) {
        const g = geometryFor(train.path, segments);
        if (g.path.coords.length) { geometry = g; target = distanceAt(train.keyframes, evidenceTime(train, now)); }
      }
      const point = geometry && target !== null
        ? pointAlong(geometry.path, target)
        : train.reportedPosition ? { position: train.reportedPosition, bearing: train.direction === 'N' ? 0 : 180 } : null;
      if (!point) continue;
      const prev = this.states.get(train.id);
      const s: State = {
        train, geometry, d: geometry ? target : null, position: point.position, bearing: point.bearing,
        blendStart: now, gap: 0, from: null, holding: false,
      };
      if (prev) {
        const mapped = geometry && prev.geometry && prev.d !== null ? mapDistance(prev.geometry, prev.d, geometry) : null;
        if (mapped !== null && target !== null && geometry) {
          const gap = target - mapped;
          // stale evidence is shown where it is supported, not held further along
          if (gap < 0 && -gap <= HOLD_METERS && train.classification !== 'stale') { s.holding = true; s.d = mapped; }
          else if (Math.abs(gap) <= SNAP_METERS) { s.gap = gap; s.d = mapped; }
          const p = pointAlong(geometry.path, s.d!)!;
          s.position = p.position;
          s.bearing = p.bearing;
        } else if (distance(prev.position, point.position) <= SNAP_METERS) {
          s.from = prev.position;
          s.position = prev.position;
          s.bearing = prev.bearing;
        }
      }
      next.set(train.id, s);
    }
    this.states = next;
  }

  /** Advance every train to `now`. */
  frame(now: number): Shown[] {
    const out: Shown[] = [];
    for (const s of this.states.values()) {
      if (expired(s.train, now)) continue;
      this.step(s, now);
      out.push(s);
    }
    return out;
  }

  get(id: string, now: number): Shown | null {
    const s = this.states.get(id);
    if (!s) return null;
    this.step(s, now);
    return s;
  }

  private step(s: State, now: number) {
    const f = Math.max(0, Math.min(1, (now - s.blendStart) / BLEND_SECONDS));
    if (s.geometry && s.d !== null && !s.from) {
      const target = distanceAt(s.train.keyframes, evidenceTime(s.train, now))!;
      let d: number;
      if (s.holding) {
        d = Math.max(s.d, target);
        if (target >= s.d) s.holding = false;
      } else {
        d = target - s.gap * (1 - smooth(f));
        // forward corrections must never step back while blending in
        if (s.gap >= 0) d = Math.max(d, s.d);
      }
      if (d === s.d) return;
      s.d = d;
      const p = pointAlong(s.geometry.path, d)!;
      s.position = p.position;
      s.bearing = p.bearing;
      return;
    }
    if (s.from) {
      const t = s.geometry ? distanceAt(s.train.keyframes, evidenceTime(s.train, now))! : null;
      const p = s.geometry ? pointAlong(s.geometry.path, t!)! : { position: s.train.reportedPosition!, bearing: s.bearing };
      const e = smooth(f);
      s.position = [s.from[0] + (p.position[0] - s.from[0]) * e, s.from[1] + (p.position[1] - s.from[1]) * e];
      s.bearing = p.bearing;
      if (f >= 1) { s.from = null; s.d = t; }
    }
  }
}
