/** Extracts the four bus services from the MTA Brooklyn bus GTFS into a small JSON file. */
import { unzipSync, strFromU8 } from 'fflate';
import type { BusServiceId, BusNetwork, LngLat } from '@ntl/shared';
import { eachRow, gtfsSeconds } from '../static/csv.ts';
import { activeServices, type Gtfs } from '../static/gtfs.ts';

export const BUS_ZIP = 'gtfs_b.zip';
export const BUS_JSON = 'bus.json';
export const BUS_ROUTES = ['B6', 'B82', 'B82+'];

export const SERVICES: BusNetwork['services'] = [
  { id: 'B6', label: 'B6', color: '#ee352e' },
  { id: 'B6-LTD', label: 'B6 LTD', color: '#ff8a80' },
  { id: 'B82', label: 'B82', color: '#6cbe45' },
  { id: 'B82-SBS', label: 'B82 SBS', color: '#35c4d0' },
];

/** Limited trips share the B6 route id and are told apart by their headsign. */
export const serviceOf = (routeId: string, headsign = ''): BusServiceId =>
  routeId === 'B82+' ? 'B82-SBS' : routeId === 'B82' ? 'B82' : /^LIMITED\b/i.test(headsign) ? 'B6-LTD' : 'B6';

export interface BusTrip { id: string; service: BusServiceId; serviceId: string; headsign: string; stops: string[]; times: number[] }
export interface BusData {
  network: BusNetwork;
  trips: BusTrip[];
  calendar: Gtfs['calendar'];
  exceptions: [string, [string, number][]][];
}

/** Lines of a large file without turning the whole of it into one string. */
function eachLine(bytes: Uint8Array, cb: (line: Uint8Array) => void) {
  for (let start = 0; start < bytes.length;) {
    let end = bytes.indexOf(10, start);
    if (end < 0) end = bytes.length;
    cb(bytes.subarray(start, bytes[end - 1] === 13 ? end - 1 : end));
    start = end + 1;
  }
}

export function parseBus(zip: Uint8Array): BusData {
  const files = unzipSync(zip);
  const text = (n: string) => (files[n] ? strFromU8(files[n]) : '');

  const trips = new Map<string, BusTrip & { shape: string; rows: [number, string, number][] }>();
  eachRow(text('trips.txt'), (r) => {
    if (!BUS_ROUTES.includes(r.route_id)) return;
    trips.set(r.trip_id, { id: r.trip_id, service: serviceOf(r.route_id, r.trip_headsign), serviceId: r.service_id, headsign: r.trip_headsign ?? '', shape: r.shape_id, stops: [], times: [], rows: [] });
  });

  let columns: string[] | null = null;
  const decoder = new TextDecoder();
  eachLine(files['stop_times.txt'], (bytes) => {
    if (!columns) { columns = decoder.decode(bytes).replace(/^\uFEFF/, '').split(','); return; }
    const comma = bytes.indexOf(44);
    // trip_id is the first column in MTA files; checked before decoding the whole line
    if (columns[0] === 'trip_id' && !trips.has(decoder.decode(bytes.subarray(0, comma)))) return;
    const cells = decoder.decode(bytes).split(',');
    const at = (name: string) => cells[columns!.indexOf(name)];
    trips.get(at('trip_id'))?.rows.push([Number(at('stop_sequence')), at('stop_id'), gtfsSeconds(at('departure_time') || at('arrival_time'))]);
  });

  const used = new Map<string, Set<BusServiceId>>();
  for (const t of trips.values()) {
    t.rows.sort((a, b) => a[0] - b[0]);
    t.stops = t.rows.map((r) => r[1]);
    t.times = t.rows.map((r) => r[2]);
    for (const s of t.stops) (used.get(s) ?? used.set(s, new Set()).get(s)!).add(t.service);
  }

  const stops: BusNetwork['stops'] = [];
  eachRow(text('stops.txt'), (r) => {
    const services = used.get(r.stop_id);
    if (services) stops.push({ id: r.stop_id, name: r.stop_name, lon: +r.stop_lon, lat: +r.stop_lat, services: [...services] });
  });

  // one path per service and direction: the shape most trips follow
  const counts = new Map<string, Map<string, number>>();
  const headsigns = new Map<string, string>();
  for (const t of trips.values()) {
    const key = `${t.service}|${t.shape.slice(0, 1)}|${t.headsign}`;
    const m = counts.get(key) ?? counts.set(key, new Map()).get(key)!;
    m.set(t.shape, (m.get(t.shape) ?? 0) + 1);
    headsigns.set(t.shape, t.headsign);
  }
  const chosen = new Map([...counts].map(([key, m]) => [[...m].sort((a, b) => b[1] - a[1])[0][0], key.split('|')[0] as BusServiceId]));
  const points = new Map<string, [number, LngLat][]>();
  eachRow(text('shapes.txt'), (r) => {
    if (!chosen.has(r.shape_id)) return;
    (points.get(r.shape_id) ?? points.set(r.shape_id, []).get(r.shape_id)!).push([+r.shape_pt_sequence, [+r.shape_pt_lon, +r.shape_pt_lat]]);
  });
  const paths = [...points].map(([shape, p]) => ({ service: chosen.get(shape)!, headsign: headsigns.get(shape)!, coords: p.sort((a, b) => a[0] - b[0]).map((x) => x[1]) }));

  const calendar: Gtfs['calendar'] = [];
  eachRow(text('calendar.txt'), (r) => calendar.push({
    serviceId: r.service_id, start: r.start_date, end: r.end_date,
    days: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].map((d) => r[d] === '1'),
  }));
  const exceptions = new Map<string, [string, number][]>();
  eachRow(text('calendar_dates.txt'), (r) => (exceptions.get(r.date) ?? exceptions.set(r.date, []).get(r.date)!).push([r.service_id, +r.exception_type]));
  let version = '';
  eachRow(text('feed_info.txt'), (r) => { version = r.feed_version; });

  return {
    network: { version, services: SERVICES, stops, paths },
    trips: [...trips.values()].filter((t) => t.stops.length > 1).map(({ shape: _shape, rows: _rows, ...t }) => t),
    calendar,
    exceptions: [...exceptions],
  };
}

export function busActive(data: BusData, date: string): Set<string> {
  const exceptions = new Map(data.exceptions.map(([d, list]) => [d, new Map(list)]));
  return activeServices({ calendar: data.calendar, exceptions } as Gtfs, date);
}
