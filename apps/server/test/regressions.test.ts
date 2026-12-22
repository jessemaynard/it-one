import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Planner } from '../src/api/planner.ts';
import { serviceDayStart } from '../src/time.ts';
import { createServer } from '../src/api/server.ts';
import { distanceAt } from '@ntl/shared';
import { decodeFeed, FeedMessage } from '../src/ingest/decode.ts';
import { estimate, updateMemory } from '../src/engine/estimate.ts';
import { History } from '../src/ingest/history.ts';
import { Store } from '../src/ingest/store.ts';
import { MTA_SUBWAY_FEEDS as feeds } from '../src/providers/mta-subway.ts';
import { DATE, encodeFeed, miniStatic, STATUS, T0, type FakeTrip } from './mini.ts';

const { ctx } = miniStatic();
const id = '036000_1..N01R';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ntl-'));
const decode = (t: number, trip: FakeTrip) => decodeFeed(encodeFeed(t, [trip])).trips[0];
const store = (time: () => number) => new Store(ctx, feeds, new History(':memory:', 24), 'test', time);
const raw = (entity: object[]) => FeedMessage.encode(FeedMessage.fromObject({ header: { gtfsRealtimeVersion: '1.0', timestamp: T0 }, entity })).finish();

describe('decoder', () => {
  it('drops cancelled trips and skipped stops', () => {
    const stu = (s: string, scheduleRelationship = 0) => ({ stopId: `${s}N`, arrival: { time: T0 + 60 }, scheduleRelationship });
    const { trips } = decodeFeed(raw([
      { id: 'a', tripUpdate: { trip: { tripId: 'x', startDate: DATE, routeId: '1', scheduleRelationship: 3 }, stopTimeUpdate: [stu('102')] } },
      { id: 'b', tripUpdate: { trip: { tripId: id, startDate: DATE, routeId: '5X' }, stopTimeUpdate: [stu('102', 1), stu('103')] } },
    ]));
    expect(trips).toHaveLength(1);
    expect(trips[0].routeId).toBe('5');
    expect(trips[0].stops.map((s) => s.stationId)).toEqual(['103']);
  });
});

describe('position engine', () => {
  it('does not treat a skipped station as passed', () => {
    const before = decode(T0, { id, stops: [['103', T0 + 400], ['104', T0 + 520]] });
    const after = decode(T0 + 30, { id, stops: [['104', T0 + 520]] });
    const mem = updateMemory(updateMemory(undefined, before, T0), after, T0 + 30);
    expect(mem.lastStationId).toBeNull();
    expect(mem.leftAt).toBeNull();
  });

  it('does not borrow a later station\'s arrival time for a station dropped from predictions', () => {
    const trip = decode(T0, { id, stops: [['104', T0 + 300]], vehicle: { status: STATUS.IN_TRANSIT_TO, station: '103' } });
    const t = estimate(trip, T0, T0, 'f', ctx, updateMemory(undefined, trip, T0))!;
    expect(t.nextArrival).toBeNull();
    expect(distanceAt(t.keyframes, T0 + 80)!).toBeLessThan(ctx.segments['102>103'].length);
  });

  it('freezes a stale train on the same curve the client animates', () => {
    const trip = decode(T0, { id, stops: [['103', T0 + 100]], vehicle: { status: STATUS.IN_TRANSIT_TO, station: '103' } });
    const mem = updateMemory(undefined, trip, T0);
    const live = estimate(trip, T0, T0, 'f', ctx, mem)!;
    const stale = estimate(trip, T0, T0 + 95, 'f', ctx, mem)!;
    expect(stale.classification).toBe('stale');
    expect(stale.keyframes[0].d).toBeCloseTo(distanceAt(live.keyframes, T0)!, 6);
  });

  it('draws source coordinates rather than an inferred path', () => {
    const trip = decode(T0, { id, stops: [['103', T0 + 100]], vehicle: { status: STATUS.IN_TRANSIT_TO, station: '103' } });
    trip.vehicle!.position = [-74, 40.715];
    const t = estimate(trip, T0, T0, 'f', ctx, updateMemory(undefined, trip, T0))!;
    expect(t).toMatchObject({ classification: 'reported', keyframes: [], path: [], reportedPosition: [-74, 40.715] });
  });

  it('matches a trip whose path variant is not running today', () => {
    expect(ctx.matchTrip('036000_1..N99R', DATE)?.id).toBe('M_036000_1..N01R');
  });
});

describe('alerts', () => {
  const alertsFeed = feeds.find((f) => f.kind === 'alerts')!;
  const body = new TextEncoder().encode(JSON.stringify({ header: { timestamp: T0 }, entity: [
    { id: 'ends', alert: { header_text: { translation: [{ language: 'en', text: 'a' }] }, active_period: [{ start: T0 - 10, end: T0 + 100 }] } },
    { id: 'later', alert: { header_text: { translation: [{ language: 'en', text: 'b' }] }, active_period: [{ start: T0 + 100 }] } },
  ] }));

  it('re-evaluates activity periods after download', () => {
    let time = T0;
    const s = store(() => time);
    s.apply(alertsFeed, body);
    time = T0 + 200;
    expect(s.currentAlerts().map((a) => [a.id, a.activeNow])).toEqual([['later', true]]);
  });

  it('stays usable while unchanged but still being fetched', () => {
    let time = T0 + 7200;
    const s = store(() => time);
    s.apply(alertsFeed, body);
    expect(s.feedStatuses().find((f) => f.id === 'alerts')!.state).toBe('ok');
    time += 700;
    expect(s.feedStatuses().find((f) => f.id === 'alerts')!.state).toBe('stale');
  });
});

describe('basemap', () => {
  it('serves tile ranges that browsers must not cache', async () => {
    fs.mkdirSync(path.join(dir, 'basemap'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'basemap/nyc.pmtiles'), 'PMTiles-test-bytes');
    const state = { store: store(() => T0), network: miniStatic().network, planner: new Planner(ctx), clock: () => T0, source: 'test' as const };
    const { app } = createServer(() => state, { dataDir: dir, webDir: '/nonexistent' });
    const r = await app.inject({ url: '/basemap/nyc.pmtiles', headers: { range: 'bytes=0-6' } });
    expect([r.statusCode, r.body, r.headers['cache-control']]).toEqual([206, 'PMTiles', 'no-store']);
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('dates and ids', () => {
  it('keeps service days correct across both daylight-saving changes', () => {
    // 08:00 local must be 8 h after the GTFS service day start on the day the clocks change
    expect(serviceDayStart('20270314') + 8 * 3600).toBe(Date.UTC(2027, 2, 14, 12) / 1000);
    expect(serviceDayStart('20261101') + 8 * 3600).toBe(Date.UTC(2026, 10, 1, 13) / 1000);
  });

  it('reads direction from single-dot shuttle and Staten Island trip ids', () => {
    const entity = ['033600_SI.S03R', '021000_GS.N01R'].map((tripId, i) => (
      { id: `${i}`, tripUpdate: { trip: { tripId, startDate: DATE, routeId: i ? 'GS' : 'SS' }, stopTimeUpdate: [{ stopId: '102S', arrival: { time: T0 } }] } }
    ));
    expect(decodeFeed(raw(entity)).trips.map((t) => [t.routeId, t.direction])).toEqual([['SI', 'S'], ['GS', 'N']]);
  });
});
