/**
 * Door-to-door routing over walking, the four bus services and the subway (connection scan).
 * Subway times are the timetable; bus times use live predictions when there are any.
 * Walking is estimated from straight-line distance and does not know the street grid.
 */
import { distance, type BusArrival, type CommuteLeg, type CommuteResponse, type LngLat, type Place } from '@ntl/shared';
import type { Planner } from '../api/planner.ts';
import type { StaticContext } from '../engine/context.ts';
import { addDays, nyDate, serviceDayStart } from '../time.ts';
import { busActive, type BusData, type BusTrip } from './data.ts';
import type { BusLive } from './live.ts';
import { doorAdvice, type Entrances } from '../doors/index.ts';

const WALK_SPEED = 1.25; // m/s
const DETOUR = 1.3; // streets are longer than the straight line
export const walkSeconds = (metres: number) => Math.round((metres * DETOUR) / WALK_SPEED);
const HORIZON = 4 * 3600;

interface Conn { from: string; to: string; dep: number; arr: number; trip: string; route: string; kind: 'bus' | 'subway'; headsign: string; live: boolean }
interface Node { id: string; name: string; lon: number; lat: number }
type Via =
  | { kind: 'walk'; from: string | null; depart: number }
  | { kind: 'ride'; path: string[]; depart: number; conn: Conn };

/**
 * When a trip is at each of its stops. With a live prediction, stops before the first predicted one
 * have been passed (null), and a delay carries on to later stops until the next prediction, as
 * GTFS-Realtime specifies; the MTA often reports only the next stop.
 */
export function stopTimes(trip: BusTrip, base: number, predicted: Map<string, number> | null): ({ time: number; live: boolean } | null)[] {
  let first = predicted ? trip.stops.findIndex((s) => predicted.has(s)) : -1;
  // a prediction far from this day's schedule belongs to another run of the same trip id
  if (first >= 0 && Math.abs(predicted!.get(trip.stops[first])! - (base + trip.times[first])) > 3600) first = -1;
  if (first < 0) return trip.times.map((t) => ({ time: base + t, live: false }));
  let delay = 0, previous = 0;
  return trip.stops.map((stop, i) => {
    if (i < first) return null;
    const at = predicted!.get(stop);
    if (at !== undefined) delay = at - (base + trip.times[i]);
    previous = Math.max(previous, at ?? base + trip.times[i] + delay);
    return { time: previous, live: true };
  });
}

export class CommutePlanner {
  private nodes = new Map<string, Node>();
  private walks = new Map<string, { to: string; seconds: number }[]>();

  constructor(private ctx: StaticContext, private subway: Planner, private bus: BusData, private live: BusLive, private entrances: Entrances = new Map()) {
    for (const s of bus.network.stops) this.nodes.set(`B:${s.id}`, { id: `B:${s.id}`, name: s.name, lon: s.lon, lat: s.lat });
    for (const s of ctx.gtfs.stops.values()) this.nodes.set(`S:${s.id}`, { id: `S:${s.id}`, name: s.name, lon: s.lon, lat: s.lat });
    const link = (a: string, b: string, seconds: number) => (this.walks.get(a) ?? this.walks.set(a, []).get(a)!).push({ to: b, seconds });
    for (const t of ctx.gtfs.transfers) if (t.from !== t.to) link(`S:${t.from}`, `S:${t.to}`, t.seconds);
    const buses = [...this.nodes.values()].filter((n) => n.id.startsWith('B:'));
    for (const a of buses) {
      for (const b of this.nodes.values()) {
        if (a === b) continue;
        const d = distance([a.lon, a.lat], [b.lon, b.lat]);
        if (b.id.startsWith('B:')) { if (d <= 250) link(a.id, b.id, walkSeconds(d)); }
        // getting between the street and a platform takes extra time
        else if (d <= 400) { link(a.id, b.id, walkSeconds(d) + 90); link(b.id, a.id, walkSeconds(d) + 90); }
      }
    }
  }

  private busConnections(start: number): Conn[] {
    const out: Conn[] = [];
    const date = nyDate(start);
    for (const d of [addDays(date, -1), date, addDays(date, 1)]) {
      const base = serviceDayStart(d), active = busActive(this.bus, d);
      for (const t of this.bus.trips) {
        if (!active.has(t.serviceId) || base + t.times[0] > start + HORIZON || base + t.times[t.times.length - 1] < start - 1800) continue;
        const times = stopTimes(t, base, this.live.predicted(t.id));
        for (let i = 1; i < t.stops.length; i++) {
          const a = times[i - 1], b = times[i];
          if (a && b && a.time >= start && a.time < start + HORIZON) out.push({ from: `B:${t.stops[i - 1]}`, to: `B:${t.stops[i]}`, dep: a.time, arr: b.time, trip: `${d}|${t.id}`, route: t.service, kind: 'bus', headsign: t.headsign, live: a.live });
        }
      }
    }
    return out;
  }

  private connections(start: number): Conn[] {
    const rail: Conn[] = this.subway.connections(start)
      .filter((c) => c.dep >= start)
      .map((c) => ({ from: `S:${c.from}`, to: `S:${c.to}`, dep: c.dep, arr: c.arr, trip: `S${c.trip}`, route: c.routeId, kind: 'subway', headsign: this.ctx.gtfs.stops.get(c.dest)?.name ?? '', live: false }));
    return rail.concat(this.busConnections(start)).sort((a, b) => a.dep - b.dep || a.arr - b.arr);
  }

  /** Stops within walking reach of a point; the nearest few when none are close. */
  private near(p: Place) {
    const all = [...this.nodes.values()].map((n) => ({ id: n.id, metres: distance([p.lon, p.lat], [n.lon, n.lat]) })).sort((a, b) => a.metres - b.metres);
    const close = all.filter((n) => n.metres <= 1200);
    return new Map((close.length >= 3 ? close : all.filter((n) => n.metres <= 3000).slice(0, 5)).map((n) => [n.id, walkSeconds(n.metres)]));
  }

  private earliest(conns: Conn[], from: Place, to: Place, start: number): CommuteLeg[] | null {
    const access = this.near(from), egress = this.near(to);
    const best = new Map<string, number>();
    const via = new Map<string, Via>();
    let goal = Infinity, last: string | null = null;
    const reach = (node: string, time: number, how: Via) => {
      if (time >= (best.get(node) ?? Infinity)) return false;
      best.set(node, time);
      via.set(node, how);
      const out = egress.get(node);
      // the destination is only reached after riding something
      if (out !== undefined && how.kind === 'ride' && time + out < goal) { goal = time + out; last = node; }
      return true;
    };
    for (const [node, seconds] of access) reach(node, start + seconds, { kind: 'walk', from: null, depart: start });

    const boarded = new Map<string, { conn: Conn; path: string[] }>();
    for (const c of conns) {
      if (c.dep < start) continue;
      if (c.dep >= goal) break;
      let b = boarded.get(c.trip);
      if (!b) {
        const at = best.get(c.from);
        if (at === undefined || at + (via.get(c.from)!.kind === 'ride' ? 90 : 30) > c.dep) continue;
        boarded.set(c.trip, (b = { conn: c, path: [c.from] }));
      }
      // a loop or a repeated stop would tangle the way back
      if (b.path.includes(c.to)) continue;
      b.path.push(c.to);
      if (!reach(c.to, c.arr, { kind: 'ride', path: [...b.path], depart: b.conn.dep, conn: c })) continue;
      for (const w of this.walks.get(c.to) ?? []) reach(w.to, c.arr + w.seconds, { kind: 'walk', from: c.to, depart: c.arr });
    }
    if (!last) return null;

    const point = (id: string): Place => { const n = this.nodes.get(id)!; return { name: n.name, lon: n.lon, lat: n.lat }; };
    const line = (...places: Place[]): LngLat[] => places.map((p) => [p.lon, p.lat]);
    const walk = (a: Place, b: Place, depart: number, arrive: number): CommuteLeg => ({ kind: 'walk', route: null, from: a, to: b, depart, arrive, stops: 0, headsign: null, source: 'estimate', coords: line(a, b) });
    const legs: CommuteLeg[] = [walk(point(last), to, best.get(last)!, goal)];
    let at: string | null = last;
    const stationsOf = new Map<CommuteLeg, [string, string]>();
    for (let guard = 0; at && guard < 30; guard++) {
      const v: Via | undefined = via.get(at);
      if (!v) return null;
      if (v.kind === 'walk') {
        legs.unshift(walk(v.from ? point(v.from) : from, point(at), v.depart, best.get(at)!));
        at = v.from;
      } else {
        const board: string = v.path[0];
        const ride: CommuteLeg = {
          kind: v.conn.kind, route: v.conn.route, from: point(board), to: point(at), depart: v.depart, arrive: v.conn.arr, stops: v.path.length - 1,
          headsign: v.conn.headsign, source: v.conn.live ? 'live' : 'timetable', coords: line(...v.path.map(point)),
        };
        stationsOf.set(ride, [v.path[v.path.length - 2].slice(2), at.slice(2)]);
        legs.unshift(ride);
        at = board;
      }
    }
    if (at) return null;
    // where to be on each train, given where the rider goes after getting off
    legs.forEach((leg, i) => {
      if (leg.kind !== 'subway') return;
      const [previousId, stationId] = stationsOf.get(leg)!;
      const walking = legs[i + 1]?.kind === 'walk' ? legs[i + 1] : null;
      const after = legs[walking ? i + 2 : i + 1];
      leg.door = doorAdvice({
        entrances: this.entrances, stationId, previousId, routeId: leg.route!, station: [leg.to.lon, leg.to.lat],
        track: this.ctx.segments?.[`${previousId}>${stationId}`]?.coords ?? leg.coords.slice(-2),
        target: walking ? [walking.to.lon, walking.to.lat] : null,
        changeTo: after?.kind === 'subway' ? after.route : null,
      });
    });
    // leave as late as still catches the first ride
    const first = legs.findIndex((l) => l.kind !== 'walk');
    let time = legs[first].depart;
    for (let i = first - 1; i >= 0; i--) {
      const seconds = legs[i].arrive - legs[i].depart;
      legs[i] = { ...legs[i], arrive: time, depart: time - seconds };
      time -= seconds;
    }
    return legs;
  }

  plan(from: Place, to: Place, now: number): CommuteResponse {
    const conns = this.connections(now);
    const options: CommuteResponse['options'] = [];
    const seen = new Set<string>();
    let start = now;
    for (let i = 0; i < 8 && options.length < 3; i++) {
      const legs = this.earliest(conns, from, to, start);
      if (!legs) break;
      const signature = legs.filter((l) => l.kind !== 'walk').map((l) => `${l.route}@${l.depart}`).join();
      if (!seen.has(signature)) {
        seen.add(signature);
        options.push({ depart: legs[0].depart, arrive: legs[legs.length - 1].arrive, legs });
      }
      start = legs[0].depart + 60;
    }
    const metres = distance([from.lon, from.lat], [to.lon, to.lat]);
    const onFoot = walkSeconds(metres);
    if (metres <= 2500 && (!options.length || now + onFoot <= options[0].arrive)) {
      options.unshift({ depart: now, arrive: now + onFoot, legs: [{ kind: 'walk', route: null, from, to, depart: now, arrive: now + onFoot, stops: 0, headsign: null, source: 'estimate', coords: [[from.lon, from.lat], [to.lon, to.lat]] }] });
    }
    return { options, note: 'Covers walking, the B6 and B82 buses and the subway; no other buses. Subway times are the timetable. Walking is estimated from straight-line distance.' };
  }

  arrivals(stopId: string, now: number, limit = 8): BusArrival[] {
    return this.busConnections(now)
      .filter((c) => c.from === `B:${stopId}`)
      .sort((a, b) => a.dep - b.dep)
      .slice(0, limit)
      .map((c) => ({ service: c.route as BusArrival['service'], headsign: c.headsign, time: c.dep, source: c.live ? 'live' : 'timetable' }));
  }
}
