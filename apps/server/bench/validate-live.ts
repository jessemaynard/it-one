/** Check this app's assumptions against the live MTA feeds: `npx tsx apps/server/bench/validate-live.ts`. */
import { config } from '../src/config.ts';
import { loadStatic } from '../src/load.ts';
import { MTA_SUBWAY_FEEDS } from '../src/providers/mta-subway.ts';
import { decodeFeed, FeedMessage } from '../src/ingest/decode.ts';
import { fetchFeed } from '../src/ingest/poller.ts';
import { parseAlerts, parseEquipment } from '../src/ingest/notices.ts';
import { now } from '../src/time.ts';

const { network, ctx } = await loadStatic(config.dataDir, config.gtfsBaseUrl, now(), () => {});
const stations = new Set(network.stations.map((s) => s.id));
const routes = new Set(network.routes.map((r) => r.id));
const t = now();

console.log('feed | age s | trips | assigned | with vehicle | with status | coords | with track | timetable match | unknown stops | unknown routes');
for (const f of MTA_SUBWAY_FEEDS) {
  const body = await fetchFeed(`${config.mtaBaseUrl}/${f.path}`);
  if (f.kind === 'trips') {
    const d = decodeFeed(body);
    const n = d.trips.length;
    const count = (p: (x: (typeof d.trips)[0]) => unknown) => d.trips.filter(p).length;
    const unknownStops = new Set(d.trips.flatMap((x) => x.stops.map((s) => s.stationId)).filter((s) => !stations.has(s)));
    const unknownRoutes = new Set(d.trips.map((x) => x.routeId).filter((r) => !routes.has(r)));
    const misses = d.trips.filter((x) => !ctx.matchTrip(x.tripId, x.startDate));
    console.log([f.id, t - d.timestamp, n, count((x) => x.assigned), count((x) => x.vehicle), count((x) => x.vehicle?.status), count((x) => x.vehicle?.position),
      count((x) => x.stops.some((s) => s.actualTrack || s.scheduledTrack)), n - misses.length, [...unknownStops].join(' ') || '-', [...unknownRoutes].join(' ') || '-'].join(' | '));
    const raw: any = FeedMessage.decode(body);
    console.log('   sample ids:', d.trips.slice(0, 2).map((x) => `${x.routeId} ${x.tripId} ${x.startDate}`).join(', '), '| unmatched e.g.', misses.slice(0, 3).map((x) => x.tripId).join(' ') || '-',
      '| nyct version', raw.header['.transit_realtime.nyctFeedHeader']?.nyctSubwayVersion);
  } else {
    const json = JSON.parse(new TextDecoder().decode(body));
    if (f.kind === 'alerts') {
      const r = parseAlerts(json, t);
      const types: Record<string, string> = {};
      for (const a of r.alerts) types[a.type] = a.severity;
      console.log(`alerts: ${json.entity.length} entities, ${r.alerts.length} kept, ${r.alerts.filter((a) => a.activeNow).length} active; with routes ${r.alerts.filter((a) => a.routeIds.length).length}; unknown route ids ${[...new Set(r.alerts.flatMap((a) => a.routeIds).filter((x) => !routes.has(x)))].join(' ') || '-'}`);
      console.log('   types -> severity', JSON.stringify(types));
    } else {
      const o = parseEquipment(json, network);
      console.log(`equipment: ${json.length} rows, ${o.length} current outages, ${o.filter((x) => x.stationIds.length).length} matched to a station`);
      console.log('   unmatched:', o.filter((x) => !x.stationIds.length).map((x) => `${x.stationName} [${x.routes}]`).slice(0, 25).join('; '));
      console.log('   row keys:', Object.keys(json[0] ?? {}).join(','));
    }
  }
}
