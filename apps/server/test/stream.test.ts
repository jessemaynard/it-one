import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createGunzip, constants } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Planner } from '../src/api/planner.ts';
import { createServer } from '../src/api/server.ts';
import { History } from '../src/ingest/history.ts';
import { Store } from '../src/ingest/store.ts';
import { MTA_SUBWAY_FEEDS } from '../src/providers/mta-subway.ts';
import { miniStatic, T0 } from './mini.ts';

describe('live stream', () => {
  it('stays one valid gzip stream across several broadcasts', async () => {
    const s = miniStatic();
    const store = new Store(s.ctx, MTA_SUBWAY_FEEDS, new History(':memory:', 1), 'test', () => T0);
    const state = { store, network: s.network, planner: new Planner(s.ctx), clock: () => T0, source: 'test' as const };
    const { app, broadcast } = createServer(() => state, { dataDir: '/tmp/ntl-test-data', webDir: '/nonexistent' });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.server.address() as AddressInfo;

    const received = await new Promise<string>((resolve, reject) => {
      const req = http.get({ port, host: '127.0.0.1', path: '/api/stream', headers: { 'accept-encoding': 'gzip' } }, (res) => {
        const gunzip = createGunzip({ finishFlush: constants.Z_SYNC_FLUSH });
        let text = '', sent = 0;
        gunzip.on('data', (c) => {
          text += c;
          const frames = text.split('event: snapshot').length - 1;
          if (frames >= 3) { req.destroy(); resolve(text); } else if (frames > sent) { sent = frames; broadcast(); }
        });
        gunzip.on('error', reject);
        res.pipe(gunzip);
      });
    });
    expect(received.match(/event: snapshot/g)!.length).toBeGreaterThanOrEqual(3);
    await app.close();
  });

  it('closes promptly while a client is still connected', async () => {
    const s = miniStatic();
    const store = new Store(s.ctx, MTA_SUBWAY_FEEDS, new History(':memory:', 1), 'test', () => T0);
    const state = { store, network: s.network, planner: new Planner(s.ctx), clock: () => T0, source: 'test' as const };
    const { app } = createServer(() => state, { dataDir: '/tmp/ntl-test-data', webDir: '/nonexistent' });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.server.address() as AddressInfo;
    const { ended } = await new Promise<{ ended: Promise<void> }>((resolve) => {
      http.get({ port, host: '127.0.0.1', path: '/api/stream' }, (res) => {
        res.resume();
        resolve({ ended: new Promise<void>((done) => res.on('close', () => done())) });
      });
    });
    await app.close();
    await ended;
  }, 3000);
});
