/**
 * How stable are positions against a running server? For every train present in consecutive
 * snapshots, compare where the old and the new motion plan put it at the same instant.
 * `npx tsx apps/server/bench/live-consistency.ts [minutes]`. Measures self-consistency, not truth.
 */
import { distance, distanceAt, pathFromSegments, pointAlong, type LngLat, type Network, type Snapshot, type Train } from '@ntl/shared';

const base = process.env.APP_URL ?? 'http://127.0.0.1:8787';
const get = async <T>(p: string) => (await (await fetch(base + p)).json()) as T;
const network = await get<Network>('/api/network');
const where = (t: Train, at: number): LngLat | null => {
  const d = distanceAt(t.keyframes, at);
  return d === null ? null : pointAlong(pathFromSegments(t.path, network.segments), d)?.position ?? null;
};
const end = Date.now() + Number(process.argv[2] ?? 8) * 60_000;
let prev: Snapshot | null = null;
const jumps: number[] = [];
const big: string[] = [];
const classes: Record<string, number> = {};
let snapshots = 0, rerouted = 0, total = 0, vanished = 0, appeared = 0;
while (Date.now() < end) {
  const s = await get<Snapshot>('/api/snapshot');
  if (!prev || s.feeds.some((f, i) => f.feedTimestamp !== prev!.feeds[i].feedTimestamp)) {
    snapshots++;
    for (const t of s.trains) { classes[t.classification] = (classes[t.classification] ?? 0) + 1; total++; if (t.rerouted) rerouted++; }
    if (prev) {
      const old = new Map(prev.trains.map((t) => [t.id, t]));
      for (const t of s.trains) {
        const o = old.get(t.id);
        old.delete(t.id);
        if (!o) { appeared++; continue; }
        const a = where(o, s.generatedAt), b = where(t, s.generatedAt);
        if (!a || !b) continue;
        const j = distance(a, b);
        jumps.push(j);
        if (j > 1200 && big.length < 8) big.push(`${t.routeId} ${t.tripId} ${Math.round(j)} m: ${o.lastStationId}>${o.nextStationId} [${o.status}] -> ${t.lastStationId}>${t.nextStationId} [${t.status}]`);
      }
      vanished += old.size;
    }
    prev = s;
  }
  await new Promise((r) => setTimeout(r, 10_000));
}
jumps.sort((a, b) => a - b);
const q = (p: number) => Math.round(jumps[Math.floor((jumps.length - 1) * p)] ?? 0);
console.log({ snapshots, comparisons: jumps.length, medianJumpM: q(0.5), p90: q(0.9), p99: q(0.99), max: q(1), over500m: jumps.filter((j) => j > 500).length, appeared, vanished });
console.log('classification share', Object.fromEntries(Object.entries(classes).map(([k, v]) => [k, +(v / total).toFixed(3)])), 'rerouted share', +(rerouted / total).toFixed(3));
console.log(big.join('\n'));
console.log('accuracy', JSON.stringify(await get('/api/accuracy')));
