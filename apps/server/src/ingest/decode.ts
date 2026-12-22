import path from 'node:path';
import { fileURLToPath } from 'node:url';
import protobuf from 'protobufjs';
import type { Direction, VehicleStatus, LngLat } from '@ntl/shared';
import { parentId } from '../static/gtfs.ts';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../proto');
const root = new protobuf.Root();
root.resolvePath = (_origin, target) => (path.isAbsolute(target) ? target : path.join(dir, target));
root.loadSync(path.join(dir, 'nyct-subway.proto'));
root.resolveAll();
export const FeedMessage = root.lookupType('transit_realtime.FeedMessage');

export interface RtStop {
  stationId: string;
  arrival: number | null;
  departure: number | null;
  scheduledTrack: string | null;
  actualTrack: string | null;
}
export interface RtTrip {
  tripId: string;
  startDate: string;
  routeId: string;
  direction: Direction;
  assigned: boolean;
  stops: RtStop[];
  vehicle: { status: VehicleStatus | null; stationId: string | null; timestamp: number | null; position: LngLat | null } | null;
}
export interface RtFeed { timestamp: number; trips: RtTrip[]; skipped: number }

/** Ids the feeds use that the static timetable does not list. */
export const normalizeRoute = (id: string) => (id === 'SS' ? 'SI' : id === '5X' ? '5' : id);
const CANCELED = 3; // TripDescriptor.schedule_relationship
const SKIPPED = 1; // StopTimeUpdate.schedule_relationship
const STATUS: VehicleStatus[] = ['INCOMING_AT', 'STOPPED_AT', 'IN_TRANSIT_TO'];
const num = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const n = typeof v === 'number' ? v : Number(String(v));
  return Number.isFinite(n) && n > 0 ? n : null;
};
// protobufjs names extension fields by their fully qualified name
const camel = (s: string) => s.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
const ext = (o: any, name: string) => o?.[`.transit_realtime.${camel(name)}`];
const has = (o: any, k: string) => Object.prototype.hasOwnProperty.call(o, k) && o[k] !== null;

/** Decode one NYCT trip-update/vehicle feed. Throws on malformed protobuf or a missing timestamp. */
export function decodeFeed(bytes: Uint8Array): RtFeed {
  const msg: any = FeedMessage.decode(bytes);
  const timestamp = num(msg.header?.timestamp);
  if (!timestamp) throw new Error('feed header has no timestamp');

  const trips = new Map<string, RtTrip>();
  let skipped = 0;
  const get = (d: any): RtTrip | null => {
    if (!d?.tripId || !d.routeId) return null;
    const nyct = ext(d, 'nyct_trip_descriptor');
    const startDate = d.startDate || '';
    const key = `${d.tripId}|${startDate}`;
    let t = trips.get(key);
    if (!t) {
      const m = /\.\.?([NS])/.exec(d.tripId);
      const direction: Direction = nyct && has(nyct, 'direction') ? (nyct.direction === 3 ? 'S' : 'N') : m?.[1] === 'S' ? 'S' : 'N';
      trips.set(key, (t = { tripId: d.tripId, startDate, routeId: normalizeRoute(d.routeId), direction, assigned: false, stops: [], vehicle: null }));
    }
    if (nyct?.isAssigned) t.assigned = true;
    return t;
  };

  const canceled = new Set<string>();
  for (const e of msg.entity) {
    if (e.isDeleted) continue;
    const descriptor = e.tripUpdate?.trip ?? e.vehicle?.trip;
    if (descriptor?.scheduleRelationship === CANCELED) canceled.add(`${descriptor.tripId}|${descriptor.startDate || ''}`);
    if (e.tripUpdate) {
      const t = get(e.tripUpdate.trip);
      if (!t) { skipped++; continue; }
      t.stops = [];
      for (const s of e.tripUpdate.stopTimeUpdate ?? []) {
        if (!s.stopId || s.scheduleRelationship === SKIPPED) continue;
        const n = ext(s, 'nyct_stop_time_update');
        const arrival = num(s.arrival?.time), departure = num(s.departure?.time);
        if (arrival === null && departure === null) continue;
        t.stops.push({ stationId: parentId(s.stopId), arrival, departure, scheduledTrack: n?.scheduledTrack || null, actualTrack: n?.actualTrack || null });
      }
    }
    if (e.vehicle) {
      const v = e.vehicle;
      const t = get(v.trip);
      if (!t) { skipped++; continue; }
      // NYCT lists trains that have not started with a future "last movement" time: not an observation
      if ((num(v.timestamp) ?? 0) > timestamp + 60) continue;
      const position: LngLat | null = v.position && v.position.latitude > 40 && v.position.latitude < 41.5 && v.position.longitude < -73 && v.position.longitude > -75
        ? [v.position.longitude, v.position.latitude] : null;
      t.vehicle = {
        // GTFS-Realtime: an absent status means IN_TRANSIT_TO the named stop (most NYCT feeds omit it)
        status: has(v, 'currentStatus') ? STATUS[v.currentStatus] ?? null : v.stopId ? 'IN_TRANSIT_TO' : null,
        stationId: v.stopId ? parentId(v.stopId) : null,
        timestamp: num(v.timestamp),
        position,
      };
    }
  }
  for (const key of canceled) trips.delete(key);
  return { timestamp, trips: [...trips.values()], skipped };
}
