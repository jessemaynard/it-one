import fs from 'node:fs';
import path from 'node:path';
import { deflateRawSync, constants } from 'node:zlib';
import type { ServerResponse } from 'node:http';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCompress from '@fastify/compress';
import type { Network, Snapshot } from '@ntl/shared';
import type { Store } from '../ingest/store.ts';
import type { Planner } from './planner.ts';
import type { BusModule } from '../bus/index.ts';
import { arrivals, overview, trainDetail } from './views.ts';

export interface AppState { store: Store; network: Network; planner: Planner; clock: () => number; source: 'live' | 'test' }

const MAX_STREAMS = 500;

/*
 * Each compressed stream is ONE gzip member that is never finished: a header, then independently
 * deflated, sync-flushed blocks. Independent blocks can be appended to any connection, so every
 * update is compressed once however many clients there are. (Concatenating whole gzip members
 * is rejected by browsers.)
 */
const GZIP_HEADER = Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3]);
const block = (text: string) => deflateRawSync(text, { finishFlush: constants.Z_SYNC_FLUSH });

export function createServer(state: () => AppState, opts: { dataDir: string; webDir: string; bus?: BusModule }) {
  const app = Fastify({ logger: false });
  app.register(fastifyCompress, { global: true, threshold: 2048 });

  let cached: { at: number; snapshot: Snapshot } | null = null;
  const current = () => {
    const now = state().clock();
    if (!cached || now - cached.at >= 2) cached = { at: now, snapshot: state().store.snapshot() };
    return cached.snapshot;
  };

  const clients = new Map<ServerResponse, boolean>(); // response -> gzip
  const frame = (s: Snapshot) => `event: snapshot\ndata: ${JSON.stringify(s)}\n\n`;
  const send = (res: ServerResponse, gzip: boolean, text: string, zipped?: Buffer) => {
    if (res.writableLength > 4_000_000) return res.destroy(); // slow consumer: it will reconnect
    res.write(gzip ? zipped ?? block(text) : text);
  };
  // a burst of reconnecting clients must not serialise and compress the same snapshot once each
  let last: { snapshot: Snapshot; text: string; zipped: () => Buffer } | null = null;
  const greeting = (snapshot: Snapshot) => {
    if (last?.snapshot !== snapshot) {
      let zipped: Buffer | null = null;
      const text = frame(snapshot);
      last = { snapshot, text, zipped: () => (zipped ??= block(text)) };
    }
    return last;
  };
  /** Push the newest snapshot to every connected client (compressed once). */
  const broadcast = () => {
    cached = null;
    const snapshot = current();
    state().store.record(snapshot);
    if (!clients.size) return;
    const text = frame(snapshot);
    const zipped = block(text);
    for (const [res, gzip] of clients) send(res, gzip, text, zipped);
  };

  const basemap = path.join(opts.dataDir, 'basemap');
  app.register(async (api) => {
    // lets the client skip files that are not installed instead of requesting them and logging 404s
    api.get('/basemap', () => ({ tiles: fs.existsSync(path.join(basemap, 'nyc.pmtiles')), rail: fs.existsSync(path.join(basemap, 'rail-structure.geojson')) }));
    api.get('/health', () => {
      const feeds = state().store.feedStatuses();
      return { ok: feeds.some((f) => f.kind === 'trips' && f.state === 'ok'), source: state().source, feeds };
    });
    api.get('/network', (_q, reply) => { reply.header('cache-control', 'public, max-age=3600'); return state().network; });
    api.get('/snapshot', () => current());
    api.get('/stream', (req, reply) => {
      if (clients.size >= MAX_STREAMS) return reply.code(503).send({ error: 'too many connections' });
      reply.hijack();
      const res = reply.raw;
      const gzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
      res.writeHead(200, {
        'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no',
        ...(gzip ? { 'content-encoding': 'gzip' } : {}),
      });
      if (gzip) res.write(GZIP_HEADER);
      clients.set(res, gzip);
      send(res, gzip, 'retry: 5000\n\n');
      const hello = greeting(current());
      send(res, gzip, hello.text, gzip ? hello.zipped() : undefined);
      res.on('close', () => clients.delete(res));
    });
    api.get<{ Params: { id: string } }>('/trains/:id', (req, reply) => trainDetail(state().store, req.params.id) ?? reply.code(404).send({ error: 'train no longer in the feed' }));
    api.get<{ Params: { id: string } }>('/stations/:id/arrivals', (req, reply) =>
      state().network.stations.some((s) => s.id === req.params.id)
        ? arrivals(state().store, req.params.id, state().clock())
        : reply.code(404).send({ error: 'unknown station' }));
    api.get('/alerts', () => ({ alerts: state().store.currentAlerts(), feed: state().store.feedStatuses().find((f) => f.kind === 'alerts')! }));
    api.get('/outages', () => ({ outages: state().store.outages, feed: state().store.feedStatuses().find((f) => f.kind === 'equipment')! }));
    api.get('/overview', () => overview(state().store, state().network, current()));
    api.get<{ Querystring: { minutes?: string } }>('/history', (req) => {
      const minutes = Math.min(1440, Math.max(1, Number(req.query.minutes) || 60));
      const { frames, from, to } = state().store.history.frames(state().clock() - minutes * 60);
      return { frames, availableFrom: from, availableTo: to };
    });
    api.get('/accuracy', () => ({
      ...state().store.history.accuracy(),
      note: 'Error = observed arrival (first "stopped at station" report) minus the prediction made earlier. Observations are limited to the feed publication cadence.',
    }));
    api.get<{ Querystring: { from?: string; to?: string } }>('/plan', (req, reply) => {
      const ids = new Set(state().network.stations.map((s) => s.id));
      const { from, to } = req.query;
      if (!from || !to || !ids.has(from) || !ids.has(to)) return reply.code(400).send({ error: 'from and to must be station ids' });
      return state().planner.plan(from, to, state().clock());
    });
    opts.bus?.routes(api);
    // keep idle connections alive through proxies
    const beat = setInterval(() => { for (const [res, gzip] of clients) send(res, gzip, ': ping\n\n'); }, 20_000);
    // preClose, not onClose: the latter only runs once every connection, including the streams, has ended
    api.addHook('preClose', async () => { clearInterval(beat); for (const res of clients.keys()) res.end(); });
  }, { prefix: '/api' });

  fs.mkdirSync(basemap, { recursive: true });
  app.register(fastifyStatic, {
    root: basemap, prefix: '/basemap/', decorateReply: false,
    // Chromium's HTTP cache can answer a range with an empty body after an aborted range request,
    // which leaves holes in the map. The service worker keeps its own copy for offline use.
    setHeaders: (reply: any, file: string) => { if (file.endsWith('.pmtiles')) reply.header('cache-control', 'no-store'); }, // v11 passes the Fastify reply
  });
  const web = fs.existsSync(path.join(opts.webDir, 'index.html'));
  if (web) app.register(fastifyStatic, { root: opts.webDir, prefix: '/' });
  app.setNotFoundHandler((req, reply) =>
    web && req.method === 'GET' && !/^\/(api|basemap)\//.test(req.url) ? reply.sendFile('index.html') : reply.code(404).send({ error: 'not found' }));

  return { app, broadcast };
}
