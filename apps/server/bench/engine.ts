/** Backend performance measurement. Needs `npm run data` first and the test fixture running on :8790. */
import { gzipSync } from 'node:zlib';
import { config } from '../src/config.ts';
import { loadStatic } from '../src/load.ts';
import { MTA_SUBWAY_FEEDS } from '../src/providers/mta-subway.ts';
import { Store } from '../src/ingest/store.ts';
import { History } from '../src/ingest/history.ts';
import { fetchFeed } from '../src/ingest/poller.ts';
import { Planner } from '../src/api/planner.ts';
import { now } from '../src/time.ts';

const time = <T>(f: () => T): [T, number] => { const t = performance.now(); const r = f(); return [r, performance.now() - t]; };
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

let t = performance.now();
const { network, ctx } = await loadStatic(config.dataDir, config.gtfsBaseUrl, now(), () => {});
console.log(`static load: ${((performance.now() - t) / 1000).toFixed(1)} s, rss ${Math.round(process.memoryUsage().rss / 1e6)} MB`);
const json = JSON.stringify(network);
console.log(`network payload: ${Math.round(json.length / 1024)} KB, gzip ${Math.round(gzipSync(json).length / 1024)} KB`);

const store = new Store(ctx, MTA_SUBWAY_FEEDS, new History(':memory:', 1), 'test', now);
const base = process.env.MTA_BASE_URL ?? 'http://127.0.0.1:8790';
const bodies = await Promise.all(MTA_SUBWAY_FEEDS.map(async (f) => [f, await fetchFeed(`${base}/${f.path}`)] as const));
const [, apply] = time(() => bodies.forEach(([f, b]) => store.apply(f, b)));
console.log(`decode + apply all feeds: ${apply.toFixed(0)} ms`);
const builds = Array.from({ length: 20 }, () => time(() => store.snapshot()));
const snap = JSON.stringify(builds[0][0]);
console.log(`snapshot: ${builds[0][0].trains.length} trains, median ${median(builds.map((b) => b[1])).toFixed(1)} ms, ${Math.round(snap.length / 1024)} KB, gzip ${(gzipSync(snap).length / 1024).toFixed(1)} KB`);
const planner = new Planner(ctx);
const [, cold] = time(() => planner.plan('101', 'D43', now()));
const [, warm] = time(() => planner.plan('101', 'D43', now()));
console.log(`trip plan (Van Cortlandt Park - Coney Island): cold ${cold.toFixed(0)} ms, warm ${warm.toFixed(0)} ms`);
