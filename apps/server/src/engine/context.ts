import type { Direction, Network, Segment } from '@ntl/shared';
import { activeServices, type Gtfs, type SchedTrip } from '../static/gtfs.ts';
import { segKey } from '../static/network.ts';
import { addDays } from '../time.ts';

/** Indexed static data the position engine needs. */
export class StaticContext {
  readonly segments: Record<string, Segment>;
  private adjacency = new Map<string, { to: string; length: number }[]>();
  private byKey = new Map<string, SchedTrip[]>();      // "<origin time>_<route>..<N|S><variant>"
  private byLoose = new Map<string, SchedTrip[]>();    // "<origin time>_<route>..<N|S>"
  private prevByRoute = new Map<string, Map<string, number>>(); // route|dir|station -> previous station counts
  private runTimes = new Map<string, number[]>();      // segment key -> scheduled seconds
  private routePairs = new Map<string, Set<string>>(); // route -> segment keys in base/supplemented timetable
  private services = new Map<string, Set<string>>();
  private pathMemo = new Map<string, string[] | null>();

  constructor(readonly gtfs: Gtfs, readonly network: Network) {
    this.segments = network.segments;
    for (const [k, s] of Object.entries(this.segments)) {
      const [from, to] = k.split('>');
      (this.adjacency.get(from) ?? this.adjacency.set(from, []).get(from)!).push({ to, length: s.length });
    }
    for (const t of gtfs.trips) {
      const suffix = normalizeTripId(t.id.slice(t.id.indexOf('_') + 1));
      push(this.byKey, suffix, t);
      push(this.byLoose, loosen(suffix), t);
      let pairs = this.routePairs.get(t.routeId);
      if (!pairs) this.routePairs.set(t.routeId, (pairs = new Set()));
      for (let i = 1; i < t.stops.length; i++) {
        const key = segKey(t.stops[i - 1], t.stops[i]);
        pairs.add(key);
        const pk = `${t.routeId}|${t.direction}|${t.stops[i]}`;
        let m = this.prevByRoute.get(pk);
        if (!m) this.prevByRoute.set(pk, (m = new Map()));
        m.set(t.stops[i - 1], (m.get(t.stops[i - 1]) ?? 0) + 1);
        const rt = this.runTimes.get(key);
        const secs = t.arr[i] - t.dep[i - 1];
        if (!rt) this.runTimes.set(key, [secs]); else if (rt.length < 41) rt.push(secs);
      }
    }
    for (const [k, v] of this.runTimes) this.runTimes.set(k, [v.sort((a, b) => a - b)[v.length >> 1]]);
  }

  activeServices(date: string): Set<string> {
    let s = this.services.get(date);
    if (!s) this.services.set(date, (s = activeServices(this.gtfs, date)));
    return s;
  }

  /** Match a real-time trip id (e.g. "012150_1..S03R") to the timetable for its service date. */
  matchTrip(tripId: string, startDate: string): SchedTrip | null {
    const id = normalizeTripId(tripId);
    const lists = [this.byKey.get(id), this.byLoose.get(loosen(id))];
    if (!startDate) return (lists[0] ?? lists[1])?.[0] ?? null;
    // exact id first, then ignoring the path variant;
    // trips starting after midnight belong to the previous service date (>24:00:00 times)
    for (const candidates of lists) {
      for (const date of [startDate, addDays(startDate, -1)]) {
        const active = this.activeServices(date);
        const hit = candidates?.find((t) => active.has(t.serviceId));
        if (hit) return hit;
      }
    }
    return null;
  }

  hasStation(id: string): boolean {
    return this.gtfs.stops.has(id);
  }

  /** Most common scheduled predecessor of `station` for this route and direction. */
  usualPrevious(routeId: string, direction: Direction, station: string): string | null {
    const m = this.prevByRoute.get(`${routeId}|${direction}|${station}`);
    if (!m) return null;
    return [...m].sort((a, b) => b[1] - a[1])[0][0];
  }

  /** Median scheduled running time; falls back to a distance-based figure for unscheduled pairs. */
  scheduledRun(from: string, to: string): number {
    const known = this.runTimes.get(segKey(from, to))?.[0];
    if (known && known > 0) return known;
    const len = this.pathBetween(from, to)?.reduce((n, k) => n + this.segments[k].length, 0) ?? 800;
    return Math.max(45, Math.round(len / 8));
  }

  /** Whether this route is timetabled to run directly between the two stations. */
  isScheduledPair(routeId: string, from: string, to: string): boolean {
    return this.routePairs.get(routeId)?.has(segKey(from, to)) ?? false;
  }

  /** Segment keys leading from one station to another: the direct one, or the shortest chain of them. */
  pathBetween(from: string, to: string): string[] | null {
    if (from === to) return [];
    const direct = segKey(from, to);
    if (this.segments[direct]) return [direct];
    const memo = this.pathMemo.get(direct);
    if (memo !== undefined) return memo;
    const dist = new Map([[from, 0]]), prev = new Map<string, string>(), open = new Set([from]);
    while (open.size) {
      let u = '', best = Infinity;
      for (const n of open) if (dist.get(n)! < best) { best = dist.get(n)!; u = n; }
      open.delete(u);
      if (u === to || best > 30_000) break;
      for (const e of this.adjacency.get(u) ?? []) {
        const d = best + e.length;
        if (d < (dist.get(e.to) ?? Infinity)) { dist.set(e.to, d); prev.set(e.to, u); open.add(e.to); }
      }
    }
    let result: string[] | null = null;
    if (prev.has(to)) {
      result = [];
      for (let n = to; n !== from; n = prev.get(n)!) result.unshift(segKey(prev.get(n)!, n));
    }
    this.pathMemo.set(direct, result);
    return result;
  }

  /** Any segment arriving at / leaving a station, used to place a train that has no usable neighbour. */
  anySegmentAt(station: string): { key: string; atEnd: boolean } | null {
    const out = this.adjacency.get(station)?.[0];
    if (out) return { key: segKey(station, out.to), atEnd: false };
    const inbound = Object.keys(this.segments).find((k) => k.endsWith(`>${station}`));
    return inbound ? { key: inbound, atEnd: true } : null;
  }
}

/** The SIR feed writes "SI.S03R" where the timetable writes "SI..S03R". */
const normalizeTripId = (id: string) => id.replace(/\.+(?=[NS])/, '..');
const loosen = (id: string) => id.replace(/(\.\.?[NS]).*$/, '$1');
function push<T>(m: Map<string, T[]>, k: string, v: T) { (m.get(k) ?? m.set(k, []).get(k)!).push(v); }
