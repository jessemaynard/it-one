/**
 * TEST ONLY. Serves protobuf feeds synthesised from the published timetable on the MTA's URL
 * paths, so the whole pipeline can be exercised and load tested without the live service.
 * The app server reports source="test" whenever MTA_BASE_URL points here, and the UI says so.
 *
 *   npx tsx apps/server/test/fixture/feed-server.ts      (port 8790)
 *   MTA_BASE_URL=http://127.0.0.1:8790 npm start
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { config } from '../../src/config.ts';
import { FeedMessage } from '../../src/ingest/decode.ts';
import { MTA_SUBWAY_FEEDS } from '../../src/providers/mta-subway.ts';
import { activeServices, parseGtfs } from '../../src/static/gtfs.ts';
import { addDays, now, nyDate, serviceDayStart } from '../../src/time.ts';

const g = parseGtfs(fs.readFileSync(path.join(config.dataDir, 'static/gtfs_supplemented.zip')));

function tripFeed(routes: string[]): Uint8Array {
  const t = now();
  const entity: object[] = [];
  const today = nyDate(t);
  for (const date of [addDays(today, -1), today]) {
    const base = serviceDayStart(date), active = activeServices(g, date);
    for (const trip of g.trips) {
      if (!routes.includes(trip.routeId) || !active.has(trip.serviceId)) continue;
      const start = base + trip.dep[0], end = base + trip.arr[trip.arr.length - 1];
      if (t > end || t < start - 600) continue;
      const next = trip.arr.findIndex((a, i) => base + Math.max(a, trip.dep[i]) > t);
      if (next < 0) continue;
      const desc = {
        tripId: trip.id.slice(trip.id.indexOf('_') + 1), startDate: date, routeId: trip.routeId,
        '.transit_realtime.nyctTripDescriptor': { isAssigned: t >= start - 60, direction: trip.direction === 'N' ? 1 : 3, trainId: 'TEST' },
      };
      entity.push({ id: `t${entity.length}`, tripUpdate: { trip: desc, stopTimeUpdate: trip.stops.slice(next).map((s, i) => ({
        stopId: `${s}${trip.direction}`, arrival: { time: base + trip.arr[next + i] }, departure: { time: base + trip.dep[next + i] },
      })) } });
      if (t >= start) {
        const stopped = base + trip.arr[next] <= t;
        entity.push({ id: `v${entity.length}`, vehicle: { trip: desc, stopId: `${trip.stops[next]}${trip.direction}`, currentStatus: stopped ? 1 : 2, timestamp: t - 10 } });
      }
    }
  }
  return FeedMessage.encode(FeedMessage.fromObject({ header: { gtfsRealtimeVersion: '1.0', timestamp: t }, entity })).finish();
}

const down = new Set((process.env.DOWN_FEEDS ?? '').split(',').filter(Boolean));

http.createServer((req, res) => {
  const feed = MTA_SUBWAY_FEEDS.find((f) => req.url === `/${f.path}`);
  if (!feed || down.has(feed.id)) return void res.writeHead(503).end('unavailable');
  if (feed.kind === 'trips') return void res.end(tripFeed(feed.routes));
  const t = now();
  if (feed.kind === 'alerts') {
    return void res.end(JSON.stringify({ header: { timestamp: t }, entity: [{ id: 'test-1', alert: {
      header_text: { translation: [{ language: 'en', text: 'TEST FIXTURE: sample delay notice on the 1' }] },
      informed_entity: [{ route_id: '1' }], 'transit_realtime.mercury_alert': { alert_type: 'Delays', updated_at: t },
    } }] }));
  }
  res.end(JSON.stringify([{ equipment: 'TEST001', station: 'Times Sq-42 St', trainno: '1/2/3/7', equipmenttype: 'EL', serving: 'TEST FIXTURE elevator', ADA: 'Y', reason: 'Test' }]));
}).listen(Number(process.env.FIXTURE_PORT ?? 8790), '127.0.0.1', () => console.log('TEST feed fixture on :8790'));
