/** The bus module: loads the data, keeps the live feeds and serves /api/bus and /api/commute. */
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Place } from '@ntl/shared';
import type { Planner } from '../api/planner.ts';
import type { StaticContext } from '../engine/context.ts';
import { download } from '../static/build.ts';
import { CommutePlanner } from './commute.ts';
import { BUS_JSON, BUS_ZIP, parseBus, type BusData } from './data.ts';
import { BusLive } from './live.ts';
import type { Entrances } from '../doors/index.ts';

/** `npm run data`: fetch the Brooklyn bus timetable and keep only what the module needs. */
export async function buildBusData(dir: string, gtfsBaseUrl: string) {
  const zip = path.join(dir, BUS_ZIP);
  await download(`${gtfsBaseUrl}/${BUS_ZIP}`, zip);
  const data = parseBus(fs.readFileSync(zip));
  fs.writeFileSync(path.join(dir, BUS_JSON), JSON.stringify(data));
  fs.rmSync(zip);
  return data;
}

export function loadBusData(dataDir: string): BusData | null {
  try { return JSON.parse(fs.readFileSync(path.join(dataDir, 'static', BUS_JSON), 'utf8')) as BusData; }
  catch { return null; }
}

const place = (v: any): Place | null =>
  v && Number.isFinite(v.lon) && Number.isFinite(v.lat) && v.lat > 40.4 && v.lat < 41 && v.lon > -74.3 && v.lon < -73.6
    ? { name: String(v.name ?? '').slice(0, 80), lon: v.lon, lat: v.lat } : null;

export class BusModule {
  private planner: { for: Planner; value: CommutePlanner } | null = null;

  constructor(private data: BusData | null, readonly live: BusLive, private context: () => { ctx: StaticContext; subway: Planner }, private clock: () => number, private entrances: Entrances = new Map()) {}

  private commute() {
    const { ctx, subway } = this.context();
    if (!this.data) return null;
    if (this.planner?.for !== subway) this.planner = { for: subway, value: new CommutePlanner(ctx, subway, this.data, this.live, this.entrances) };
    return this.planner.value;
  }

  routes(api: FastifyInstance) {
    const missing = { error: 'bus data is not installed: run npm run data' };
    api.get('/bus/network', (_q, reply) => this.data?.network ?? reply.code(404).send(missing));
    api.get('/bus/vehicles', () => this.live.state());
    api.get<{ Params: { id: string } }>('/bus/stops/:id/arrivals', (req, reply) =>
      this.commute()?.arrivals(req.params.id, this.clock()) ?? reply.code(404).send(missing));
    // POST so that home and work locations never appear in URLs or proxy logs
    api.post<{ Body: { from?: unknown; to?: unknown } }>('/commute', (req, reply) => {
      const from = place(req.body?.from), to = place(req.body?.to);
      if (!from || !to) return reply.code(400).send({ error: 'from and to must be places in New York City' });
      return this.commute()?.plan(from, to, this.clock()) ?? reply.code(404).send(missing);
    });
  }
}
