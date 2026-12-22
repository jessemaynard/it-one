import { unzipSync, strFromU8 } from 'fflate';
import type { Direction, LngLat, Route } from '@ntl/shared';
import { eachRow, gtfsSeconds } from './csv.ts';
import { addDays, weekday } from '../time.ts';

export interface SchedTrip {
  id: string;
  routeId: string;
  serviceId: string;
  direction: Direction;
  shapeId: string;
  stops: string[];       // parent station ids
  arr: number[];         // seconds after service day start
  dep: number[];
}

export interface Gtfs {
  version: string;
  routes: Route[];
  stops: Map<string, { id: string; name: string; lon: number; lat: number }>; // parent stations only
  trips: SchedTrip[];
  shapes: Map<string, LngLat[]>;
  transfers: { from: string; to: string; seconds: number }[];
  calendar: { serviceId: string; days: boolean[]; start: string; end: string }[];
  exceptions: Map<string, Map<string, number>>; // date -> serviceId -> 1 added | 2 removed
}

export const parentId = (stopId: string) => stopId.replace(/[NS]$/, '');

export function parseGtfs(zip: Uint8Array): Gtfs {
  const files = unzipSync(zip);
  const text = (n: string) => (files[n] ? strFromU8(files[n]) : '');

  const routes: Route[] = [];
  eachRow(text('routes.txt'), (r) => routes.push({
    id: r.route_id, shortName: r.route_short_name, longName: r.route_long_name, description: r.route_desc ?? '',
    color: `#${r.route_color || '808183'}`, textColor: `#${r.route_text_color || 'FFFFFF'}`, sortOrder: Number(r.route_sort_order || 0),
  }));
  routes.sort((a, b) => a.sortOrder - b.sortOrder);

  const stops: Gtfs['stops'] = new Map();
  eachRow(text('stops.txt'), (r) => {
    if (r.location_type === '1') stops.set(r.stop_id, { id: r.stop_id, name: r.stop_name, lon: +r.stop_lon, lat: +r.stop_lat });
  });

  const byTrip = new Map<string, SchedTrip>();
  eachRow(text('trips.txt'), (r) => byTrip.set(r.trip_id, {
    id: r.trip_id, routeId: r.route_id, serviceId: r.service_id, direction: r.direction_id === '1' ? 'S' : 'N',
    shapeId: r.shape_id ?? '', stops: [], arr: [], dep: [],
  }));
  // rows are grouped by trip and ordered by stop_sequence in MTA files; sort defensively anyway
  const seq = new Map<SchedTrip, number[]>();
  eachRow(text('stop_times.txt'), (r) => {
    const t = byTrip.get(r.trip_id);
    if (!t) return;
    if (!t.stops.length) {
      const m = /[.]([NS])[^.]*$/.exec(t.id);
      t.direction = (m?.[1] ?? r.stop_id.slice(-1)) === 'S' ? 'S' : 'N';
      seq.set(t, []);
    }
    t.stops.push(parentId(r.stop_id));
    t.arr.push(gtfsSeconds(r.arrival_time || r.departure_time));
    t.dep.push(gtfsSeconds(r.departure_time || r.arrival_time));
    seq.get(t)!.push(+r.stop_sequence);
  });
  for (const [t, s] of seq) {
    if (s.every((v, i) => i === 0 || v > s[i - 1])) continue;
    const order = s.map((_, i) => i).sort((a, b) => s[a] - s[b]);
    t.stops = order.map((i) => t.stops[i]); t.arr = order.map((i) => t.arr[i]); t.dep = order.map((i) => t.dep[i]);
  }

  const raw = new Map<string, [number, LngLat][]>();
  eachRow(text('shapes.txt'), (r) => {
    let a = raw.get(r.shape_id);
    if (!a) raw.set(r.shape_id, (a = []));
    a.push([+r.shape_pt_sequence, [+r.shape_pt_lon, +r.shape_pt_lat]]);
  });
  const shapes = new Map([...raw].map(([k, v]) => [k, v.sort((a, b) => a[0] - b[0]).map((x) => x[1])]));

  const transfers: Gtfs['transfers'] = [];
  eachRow(text('transfers.txt'), (r) => transfers.push({ from: parentId(r.from_stop_id), to: parentId(r.to_stop_id), seconds: +r.min_transfer_time || 180 }));

  const calendar: Gtfs['calendar'] = [];
  eachRow(text('calendar.txt'), (r) => calendar.push({
    serviceId: r.service_id, start: r.start_date, end: r.end_date,
    days: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].map((d) => r[d] === '1'),
  }));
  const exceptions: Gtfs['exceptions'] = new Map();
  eachRow(text('calendar_dates.txt'), (r) => {
    let m = exceptions.get(r.date);
    if (!m) exceptions.set(r.date, (m = new Map()));
    m.set(r.service_id, +r.exception_type);
  });

  let version = '';
  eachRow(text('feed_info.txt'), (r) => { version = r.feed_version; });

  return { version, routes, stops, trips: [...byTrip.values()].filter((t) => t.stops.length > 1), shapes, transfers, calendar, exceptions };
}

export function activeServices(g: Gtfs, date: string): Set<string> {
  const out = new Set<string>();
  const dow = weekday(date);
  for (const c of g.calendar) if (date >= c.start && date <= c.end && c.days[dow]) out.add(c.serviceId);
  for (const [s, type] of g.exceptions.get(date) ?? []) type === 1 ? out.add(s) : out.delete(s);
  return out;
}

export { addDays };
