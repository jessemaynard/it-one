import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';
import { now } from './time.ts';
import { loadStatic } from './load.ts';
import { download, STATIC_FILES } from './static/build.ts';
import { MTA_SUBWAY_FEEDS as feeds } from './providers/mta-subway.ts';
import { Store } from './ingest/store.ts';
import { History } from './ingest/history.ts';
import { startPolling } from './ingest/poller.ts';
import { Planner } from './api/planner.ts';
import { createServer, type AppState } from './api/server.ts';
import { BusModule, buildBusData, loadBusData } from './bus/index.ts';
import { BusLive } from './bus/live.ts';
import { loadEntrances, type Entrances } from './doors/index.ts';

const log = (m: string) => console.log(`${new Date().toISOString()} ${m}`);

const first = await loadStatic(config.dataDir, config.gtfsBaseUrl, now(), log);
const history = new History(path.join(config.dataDir, 'history', `${config.source}.db`), config.historyHours);
const store = new Store(first.ctx, feeds, history, config.source, now);
let state: AppState = { store, network: first.network, planner: new Planner(first.ctx), clock: now, source: config.source };

let busData = loadBusData(config.dataDir);
if (!busData) {
  try { busData = await buildBusData(path.join(config.dataDir, 'static'), config.gtfsBaseUrl); }
  catch (e) { log(`bus module off: ${(e as Error).message}`); }
}
const busLive = new BusLive(() => busData, { key: config.busKey, baseUrl: config.busBaseUrl, test: config.busTest, now, log });
let entrances: Entrances = new Map();
try { entrances = await loadEntrances(config.dataDir, config.entrancesUrl); }
catch (e) { log(`no door estimates: ${(e as Error).message}`); }
const bus = new BusModule(busData, busLive, () => ({ ctx: state.store.context, subway: state.planner }), now, entrances);
busLive.start(config.pollSeconds);
log(config.busKey ? 'live bus feeds on' : 'no MTA_BUS_KEY: buses use the timetable only');

const { app, broadcast } = createServer(() => state, { ...config, bus });

// several feeds update within a few seconds of each other: publish them together
let pending: NodeJS.Timeout | null = null;
const publish = () => { pending ??= setTimeout(() => { pending = null; broadcast(); }, 3000); };
// feeds in backoff publish rarely: keep clients' stale markings current regardless
const heartbeat = setInterval(publish, 30_000);
const stop = startPolling(feeds, store, config.mtaBaseUrl, (f) => (f.kind === 'trips' ? config.pollSeconds : f.kind === 'alerts' ? config.alertsPollSeconds : 300), publish, log);

// the supplemented timetable is republished throughout the day
const refresh = setInterval(async () => {
  try {
    for (const f of STATIC_FILES) await download(`${config.gtfsBaseUrl}/${f}`, path.join(config.dataDir, 'static', f));
    const next = await loadStatic(config.dataDir, config.gtfsBaseUrl, now(), log);
    store.setContext(next.ctx);
    state = { ...state, network: next.network, planner: new Planner(next.ctx) };
    log(`timetable refreshed: ${next.network.gtfsVersion}`);
  } catch (e) { log(`timetable refresh failed, keeping current: ${(e as Error).message}`); }
}, 6 * 3600 * 1000);

await app.listen({ port: config.port, host: config.host });
log(`listening on http://${config.host}:${config.port} (source: ${config.source})${fs.existsSync(path.join(config.webDir, 'index.html')) ? '' : ' - web app not built'}`);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sig, async () => { stop(); busLive.stop(); clearInterval(refresh); clearInterval(heartbeat); await app.close(); history.close(); process.exit(0); });
}
