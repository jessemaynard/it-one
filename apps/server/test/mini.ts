/** A tiny, entirely fictional timetable and feed encoder used only by automated tests. */
import { strToU8, zipSync } from 'fflate';
import { FeedMessage } from '../src/ingest/decode.ts';
import { parseGtfs } from '../src/static/gtfs.ts';
import { buildNetwork } from '../src/static/network.ts';
import { StaticContext } from '../src/engine/context.ts';
import { serviceDayStart } from '../src/time.ts';

export const DATE = '20261222'; // a Tuesday
export const DAY = serviceDayStart(DATE);
export const T0 = DAY + 10 * 3600;

// five stations going north (A -> E) about 1.1 km apart, plus a crosstown branch X from C
const stops: [string, string, number, number][] = [
  ['101', 'Alpha', 40.70, -74.0], ['102', 'Bravo', 40.71, -74.0], ['103', 'Charlie', 40.72, -74.0],
  ['104', 'Delta', 40.73, -74.0], ['105', 'Echo', 40.74, -74.0], ['201', 'Xray', 40.72, -73.98],
];
const t = (s: number) => [s / 3600, (s % 3600) / 60, s % 60].map((v) => String(Math.floor(v)).padStart(2, '0')).join(':');

export function miniGtfsZip(): Uint8Array {
  const trips: [string, string, string, string, number, string[]][] = [
    // route, id, service, shape, start seconds, stops
    ['1', 'M_036000_1..N01R', 'Weekday', '1..N01R', 36000, ['101', '102', '103', '104', '105']],
    ['1', 'M_036600_1..N01R', 'Weekday', '1..N01R', 36600, ['101', '102', '103', '104', '105']],
    ['2', 'M_036300_2..N01R', 'Weekday', '1..N01R', 36300, ['101', '103', '105']],
    ['G', 'M_037200_G..N01R', 'Weekday', 'G..N01R', 37200, ['103', '201']],
    ['1', 'M_144000_1..N01R', 'Weekday', '1..N01R', 86700, ['101', '102']],
  ];
  const files: Record<string, string> = {
    'routes.txt': 'route_id,route_short_name,route_long_name,route_desc,route_color,route_text_color,route_sort_order\n1,1,One,"Local, all stops",D82233,FFFFFF,1\n2,2,Two,Express,D82233,FFFFFF,2\nG,G,Cross,"Says ""hi""",799534,FFFFFF,3\n',
    'stops.txt': `stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station\n${stops.map(([i, n, a, o]) => `${i},${n},${a},${o},1,\n${i}N,${n},${a},${o},,${i}`).join('\n')}\n`,
    'trips.txt': `route_id,trip_id,service_id,direction_id,shape_id\n${trips.map(([r, i, s, sh]) => `${r},${i},${s},0,${sh}`).join('\n')}\n`,
    'stop_times.txt': `trip_id,stop_id,arrival_time,departure_time,stop_sequence\n${trips.flatMap(([, id, , , start, ss]) => ss.map((s, i) => {
      const at = start + i * 120;
      return `${id},${s}N,${t(at)},${t(at + (i ? 30 : 0))},${i + 1}`;
    })).join('\n')}\n`,
    'shapes.txt': `shape_id,shape_pt_sequence,shape_pt_lat,shape_pt_lon\n${stops.slice(0, 5).map((s, i) => `1..N01R,${i},${s[2]},${s[3]}`).join('\n')}\nG..N01R,0,40.72,-74.0\nG..N01R,1,40.72,-73.98\n`,
    'transfers.txt': 'from_stop_id,to_stop_id,transfer_type,min_transfer_time\n101,101,2,180\n',
    'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWeekday,1,1,1,1,1,0,0,20261101,20270515\n',
    'calendar_dates.txt': 'service_id,date,exception_type\nWeekday,20261225,2\n',
    'feed_info.txt': 'feed_version\nmini-1\n',
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}

export function miniStatic() {
  const g = parseGtfs(miniGtfsZip());
  const { network, straight } = buildNetwork(g, g, T0);
  return { g, network, straight, ctx: new StaticContext(g, network) };
}

export interface FakeTrip {
  id: string;
  route?: string;
  assigned?: boolean;
  stops: [station: string, arrival: number, departure?: number][];
  vehicle?: { status?: number; station?: string; timestamp?: number };
}

export function encodeFeed(timestamp: number, trips: FakeTrip[]): Uint8Array {
  const entity = trips.flatMap((tr, n) => {
    const trip = {
      tripId: tr.id, startDate: DATE, routeId: tr.route ?? '1',
      '.transit_realtime.nyctTripDescriptor': { isAssigned: tr.assigned ?? true, direction: 1, trainId: `T${n}` },
    };
    const out: object[] = [{
      id: `u${n}`,
      tripUpdate: { trip, stopTimeUpdate: tr.stops.map(([s, a, d]) => ({ stopId: `${s}N`, arrival: { time: a }, departure: { time: d ?? a }, '.transit_realtime.nyctStopTimeUpdate': { actualTrack: '1' } })) },
    }];
    if (tr.vehicle) {
      out.push({ id: `v${n}`, vehicle: {
        trip, timestamp: tr.vehicle.timestamp ?? timestamp, ...(tr.vehicle.station ? { stopId: `${tr.vehicle.station}N` } : {}),
        ...(tr.vehicle.status === undefined ? {} : { currentStatus: tr.vehicle.status }),
      } });
    }
    return out;
  });
  return FeedMessage.encode(FeedMessage.fromObject({ header: { gtfsRealtimeVersion: '1.0', timestamp }, entity })).finish();
}

export const STATUS = { INCOMING_AT: 0, STOPPED_AT: 1, IN_TRANSIT_TO: 2 };
