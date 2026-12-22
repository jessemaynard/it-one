import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Planner } from '../src/api/planner.ts';
import { CommutePlanner, stopTimes } from '../src/bus/commute.ts';
import { parseBus, serviceOf } from '../src/bus/data.ts';
import { BusLive } from '../src/bus/live.ts';
import { serviceDayStart } from '../src/time.ts';

const csv = (...rows: string[]) => strToU8(rows.join('\r\n') + '\r\n');
const zip = zipSync({
  'trips.txt': csv('route_id,service_id,trip_id,trip_headsign,direction_id,shape_id', 'B6,WD,t1,EAST,0,S1', 'B6,WD,t2,LIMITED EAST,0,S1', 'B82+,WD,t3,SELECT BUS,0,S1', 'B61,WD,x,OTHER,0,S9'),
  'stop_times.txt': csv('trip_id,arrival_time,departure_time,stop_id,stop_sequence', 't1,08:00:00,08:00:00,a,1', 't1,08:10:00,08:10:00,b,2', 't2,08:05:00,08:05:00,a,1', 't2,08:11:00,08:11:00,b,2', 't3,09:00:00,09:00:00,a,1', 't3,09:08:00,09:08:00,b,2', 'x,08:00:00,08:00:00,z,1'),
  'stops.txt': csv('stop_id,stop_name,stop_lat,stop_lon', 'a,"A AV, NORTH",40.6000,-73.9900', 'b,B AV,40.6000,-73.9500', 'z,UNUSED,40.7,-73.9'),
  'shapes.txt': csv('shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', 'S1,40.6,-73.99,1', 'S1,40.6,-73.95,2'),
  'calendar.txt': csv('service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', 'WD,1,1,1,1,1,0,0,20260101,20261231'),
});

const data = parseBus(zip);
const day = serviceDayStart('20261222');
const ctx = { gtfs: { stops: new Map(), transfers: [], trips: [] }, activeServices: () => new Set<string>() } as never;
const live = (key = 'k') => new BusLive(() => data, { key, baseUrl: '', test: false, now: () => day + 8 * 3600 - 60, log: () => {} });
const planner = (l: BusLive) => new CommutePlanner(ctx, new Planner(ctx), data, l);
const home = { name: 'Home', lon: -73.9901, lat: 40.6001 };
const work = { name: 'Work', lon: -73.9501, lat: 40.6001 };

describe('bus module', () => {
  it('keeps only the four services, telling Limited from local by headsign', () => {
    expect(data.trips.map((t) => t.service)).toEqual(['B6', 'B6-LTD', 'B82-SBS']);
    expect(data.network.stops.map((s) => s.id)).toEqual(['a', 'b']);
    expect(data.network.stops[0].name).toBe('A AV, NORTH');
    expect(serviceOf('B82', 'x')).toBe('B82');
  });

  it('plans walk, bus, walk from the timetable', () => {
    const [first] = planner(live()).plan(home, work, day + 8 * 3600 - 60).options;
    expect(first.legs.map((l) => [l.kind, l.route, l.source])).toEqual([['walk', null, 'estimate'], ['bus', 'B6', 'timetable'], ['walk', null, 'estimate']]);
    expect(first.legs[1].depart).toBe(day + 8 * 3600);
    expect(first.legs[0].arrive).toBe(first.legs[1].depart);
  });

  it('uses live predictions and only reports buses from a current feed', () => {
    const l = live();
    const at = day + 8 * 3600 - 70;
    const trip = { tripId: 't1', routeId: 'B6' };
    l.ingest(
      { header: { timestamp: at }, entity: [{ vehicle: { trip, vehicle: { id: 'v1' }, position: { latitude: 40.6, longitude: -73.98 }, timestamp: at } }, { vehicle: { trip: { routeId: 'B61' }, position: { latitude: 40.6, longitude: -73.9 } } }] },
      { header: { timestamp: at }, entity: [{ tripUpdate: { trip, stopTimeUpdate: [{ stopId: 'a', departure: { time: day + 8 * 3600 + 120 } }, { stopId: 'b', arrival: { time: day + 8 * 3600 + 540 } }] } }] },
    );
    expect(l.state()).toMatchObject({ live: 'on', vehicles: [{ id: 'v1', service: 'B6', headsign: 'EAST' }] });
    const legs = planner(l).plan(home, work, day + 8 * 3600 - 60).options.flatMap((o) => o.legs);
    expect(legs.find((x) => x.route === 'B6')).toMatchObject({ source: 'live', depart: day + 8 * 3600 + 120 });
  });

  it('carries a next-stop delay on to later stops and drops passed ones', () => {
    const trip = { id: 't', service: 'B6' as const, serviceId: 'WD', headsign: '', stops: ['a', 'b', 'c'], times: [100, 200, 300] };
    expect(stopTimes(trip, 0, new Map([['b', 260]]))).toEqual([null, { time: 260, live: true }, { time: 360, live: true }]);
    expect(stopTimes(trip, 0, new Map([['b', 90_000]]))[0]).toEqual({ time: 100, live: false });
  });

  it('shows no buses without a key', () => {
    expect(live('').state()).toEqual({ live: 'no-key', updatedAt: null, vehicles: [] });
  });
});
