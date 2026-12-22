/** Timetable-based station-to-station routing (connection scan) over the supplemented GTFS. */
import type { PlanLeg, PlanResponse } from '@ntl/shared';
import type { StaticContext } from '../engine/context.ts';
import { addDays, nyDate, serviceDayStart } from '../time.ts';

interface Conn { from: string; to: string; dep: number; arr: number; trip: number; routeId: string; dest: string }
const CHANGE_SECONDS = 120;

export class Planner {
  private cache = new Map<string, Conn[]>();
  private walk = new Map<string, { to: string; seconds: number }[]>();

  constructor(private ctx: StaticContext) {
    for (const t of ctx.gtfs.transfers) {
      if (t.from === t.to) continue;
      (this.walk.get(t.from) ?? this.walk.set(t.from, []).get(t.from)!).push({ to: t.to, seconds: t.seconds });
    }
  }

  /** Connections departing in [start, start + 3 h], including trips from the previous service day. */
  private connections(start: number): Conn[] {
    const date = nyDate(start);
    const key = `${date}|${Math.floor(start / 3600)}`;
    let c = this.cache.get(key);
    if (c) return c;
    c = [];
    const lo = Math.floor(start / 3600) * 3600, hi = lo + 4 * 3600;
    let n = 0;
    for (const d of [addDays(date, -1), date, addDays(date, 1)]) {
      const base = serviceDayStart(d), active = this.ctx.activeServices(d);
      for (const t of this.ctx.gtfs.trips) {
        if (!active.has(t.serviceId) || base + t.dep[0] > hi || base + t.arr[t.arr.length - 1] < lo) continue;
        n++;
        for (let i = 1; i < t.stops.length; i++) {
          const dep = base + t.dep[i - 1];
          if (dep >= lo && dep < hi) c.push({ from: t.stops[i - 1], to: t.stops[i], dep, arr: base + t.arr[i], trip: n, routeId: t.routeId, dest: t.stops[t.stops.length - 1] });
        }
      }
    }
    c.sort((a, b) => a.dep - b.dep || a.arr - b.arr);
    if (this.cache.size > 4) this.cache.clear();
    this.cache.set(key, c);
    return c;
  }

  private earliest(from: string, to: string, start: number): PlanLeg[] | null {
    type Via = { kind: 'ride'; board: Conn; alight: Conn; stops: number } | { kind: 'walk'; from: string; depart: number };
    const best = new Map<string, number>([[from, start]]);
    const via = new Map<string, Via>();
    const boarded = new Map<number, { conn: Conn; stops: number }>();
    const relaxWalk = (station: string, time: number) => {
      for (const w of this.walk.get(station) ?? []) {
        const a = time + w.seconds;
        if (a < (best.get(w.to) ?? Infinity)) { best.set(w.to, a); via.set(w.to, { kind: 'walk', from: station, depart: time }); }
      }
    };
    relaxWalk(from, start);
    for (const c of this.connections(start)) {
      if (c.dep < start) continue;
      if (c.dep >= (best.get(to) ?? Infinity)) break;
      let b = boarded.get(c.trip);
      if (!b) {
        const at = best.get(c.from);
        if (at === undefined) continue;
        const margin = via.get(c.from)?.kind === 'ride' ? CHANGE_SECONDS : 0;
        if (at + margin > c.dep) continue;
        boarded.set(c.trip, (b = { conn: c, stops: 0 }));
      }
      b.stops++;
      if (c.arr < (best.get(c.to) ?? Infinity)) {
        best.set(c.to, c.arr);
        via.set(c.to, { kind: 'ride', board: b.conn, alight: c, stops: b.stops });
        relaxWalk(c.to, c.arr);
      }
    }
    if (!via.has(to)) return null;
    const legs: PlanLeg[] = [];
    let at = to;
    for (let guard = 0; at !== from && guard < 40; guard++) {
      const v = via.get(at);
      if (!v) return null;
      if (v.kind === 'walk') {
        legs.unshift({ kind: 'transfer', routeId: null, fromStationId: v.from, toStationId: at, depart: v.depart, arrive: best.get(at)!, stops: 0, headsignStationId: null });
        at = v.from;
      } else {
        legs.unshift({ kind: 'ride', routeId: v.board.routeId, fromStationId: v.board.from, toStationId: v.alight.to, depart: v.board.dep, arrive: v.alight.arr, stops: v.stops, headsignStationId: v.board.dest });
        at = v.board.from;
      }
    }
    return at === from ? legs : null;
  }

  plan(from: string, to: string, now: number): PlanResponse {
    const itineraries: PlanResponse['itineraries'] = [];
    let start = now;
    for (let i = 0; i < 3 && from !== to; i++) {
      const legs = this.earliest(from, to, start);
      if (!legs) break;
      const rides = legs.filter((l) => l.kind === 'ride');
      itineraries.push({ depart: legs[0].depart, arrive: legs[legs.length - 1].arrive, transfers: Math.max(0, rides.length - 1), legs });
      if (!rides.length) break;
      start = rides[0].depart + 1;
    }
    return { itineraries, basis: 'schedule', note: 'Based on the published timetable including planned service changes; it does not account for current delays.' };
  }
}
