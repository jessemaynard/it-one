import { describe, expect, it } from 'vitest';
import { History } from '../src/ingest/history.ts';
import { backoffSeconds } from '../src/ingest/poller.ts';
import { parseAlerts, parseEquipment, severityOf } from '../src/ingest/notices.ts';
import { Store } from '../src/ingest/store.ts';
import { MTA_SUBWAY_FEEDS as feeds } from '../src/providers/mta-subway.ts';
import { Planner } from '../src/api/planner.ts';
import { createServer } from '../src/api/server.ts';
import { arrivals, overview } from '../src/api/views.ts';
import { encodeFeed, miniStatic, STATUS, T0 } from './mini.ts';

const s = miniStatic();
const feed = feeds[0];
const id = '036000_1..N01R';

function setup() {
  let time = T0;
  const clock = () => time;
  const store = new Store(s.ctx, feeds, new History(':memory:', 24), 'test', clock);
  return { store, clock, set: (t: number) => { time = t; } };
}

describe('store', () => {
  it('keeps the last good data when a newer payload is bad or older', () => {
    const { store, set } = setup();
    store.apply(feed, encodeFeed(T0, [{ id, stops: [['102', T0 + 60]] }]));
    expect(() => store.apply(feed, new TextEncoder().encode('oops'))).toThrow();
    expect(() => store.apply(feed, encodeFeed(T0 - 50, []))).toThrow(/older/);
    expect(() => store.apply(feed, encodeFeed(T0 + 9999, []))).toThrow(/future/);
    expect(store.trips.size).toBe(1);
    set(T0 + 120);
    expect(store.feedStatuses()[0].state).toBe('stale');
    expect(store.trains()[0].classification).toBe('stale');
    set(T0 + 700);
    expect(store.feedStatuses()[0].state).toBe('down');
    expect(store.trains()).toEqual([]);
  });
  it('removes trips that leave the feed', () => {
    const { store, set } = setup();
    store.apply(feed, encodeFeed(T0, [{ id, stops: [['102', T0 + 60]] }]));
    set(T0 + 30);
    store.apply(feed, encodeFeed(T0 + 30, []));
    expect(store.trips.size).toBe(0);
  });
  it('measures prediction error at first observed arrival', () => {
    const { store, set } = setup();
    store.apply(feed, encodeFeed(T0, [{ id, stops: [['103', T0 + 90]], vehicle: { status: STATUS.IN_TRANSIT_TO, station: '103' } }]));
    set(T0 + 90);
    store.apply(feed, encodeFeed(T0 + 90, [{ id, stops: [['103', T0 + 100]], vehicle: { status: STATUS.STOPPED_AT, station: '103', timestamp: T0 + 80 } }]));
    expect(store.history.accuracy().buckets[0]).toMatchObject({ leadMinutes: '0-2', samples: 1, meanBiasSeconds: -10 });
  });
  it('records frames and returns them', () => {
    const { store, set } = setup();
    set(T0 + 30);
    store.apply(feed, encodeFeed(T0 + 30, [{ id, stops: [['102', T0 + 90]], vehicle: { status: STATUS.IN_TRANSIT_TO, station: '102' } }]));
    store.record(store.snapshot());
    const { frames } = store.history.frames(T0);
    expect(frames).toHaveLength(1);
    expect(frames[0].trains[0].lat).toBeGreaterThan(40.69);
  });
  it('requires enough observations before trusting historical run times', () => {
    const h = new History(':memory:', 24);
    for (let i = 0; i < 7; i++) h.addRun('a>b', T0 + i, 100);
    expect(h.runTime('a>b')).toBeNull();
    h.addRun('a>b', T0 + 9, 100);
    expect(h.runTime('a>b')).toBe(100);
  });
  it('builds arrivals and overview', () => {
    const { store } = setup();
    store.apply(feed, encodeFeed(T0, [
      { id, stops: [['102', T0 + 60]], vehicle: { status: STATUS.IN_TRANSIT_TO, station: '102' } },
      { id: '036600_1..N01R', assigned: false, stops: [['101', T0 + 600], ['102', T0 + 720]] },
    ]));
    const a = arrivals(store, '102', T0);
    expect(a.north.map((x) => x.classification)).toEqual(['estimated', 'schedule']);
    const o = overview(store, s.network, store.snapshot());
    expect(o.totals).toMatchObject({ trains: 1, assigned: 1 });
    expect(o.stationsWithApproachingTrain).toBe(1);
  });
});

describe('poller', () => {
  it('backs off exponentially with a ceiling', () => {
    expect([0, 1, 2, 9].map((n) => backoffSeconds(30, n))).toEqual([30, 60, 120, 300]);
  });
});

describe('notices', () => {
  it('parses alerts, drops expired ones and ranks by activity', () => {
    const text = (t: string) => ({ translation: [{ language: 'en-html', text: `<p>${t}</p>` }, { language: 'en', text: t }] });
    const { alerts } = parseAlerts({ header: { timestamp: T0 }, entity: [
      { id: 'old', alert: { header_text: text('gone'), active_period: [{ start: T0 - 100, end: T0 - 50 }] } },
      { id: 'future', alert: { header_text: text('later'), active_period: [{ start: T0 + 100 }], 'transit_realtime.mercury_alert': { alert_type: 'Planned - Part Suspended' } } },
      { id: 'now', alert: { header_text: text('delays'), informed_entity: [{ route_id: '1' }, { stop_id: '102N' }], 'transit_realtime.mercury_alert': { alert_type: 'Delays' } } },
    ] }, T0);
    expect(alerts.map((a) => a.id)).toEqual(['now', 'future']);
    expect(alerts[0]).toMatchObject({ routeIds: ['1'], stationIds: ['102'], severity: 'major', header: 'delays', activeNow: true });
    expect(severityOf('Station Notice')).toBe('info');
    expect(severityOf('Planned - Reroute')).toBe('minor');
  });
  it('matches outages to stations only on exact name and shared route', () => {
    const [a, b] = parseEquipment([
      { equipment: 'EL1', station: 'Bravo', trainno: '1', equipmenttype: 'EL', ADA: 'Y' },
      { equipment: 'ES2', station: 'Bravo', trainno: 'G', equipmenttype: 'ES' },
    ], s.network);
    expect(a).toMatchObject({ kind: 'elevator', ada: true, stationIds: ['102'] });
    expect(b.stationIds).toEqual([]);
  });
});

describe('planner', () => {
  const planner = new Planner(s.ctx);
  it('plans a ride and a change of train', () => {
    const r = planner.plan('101', '201', T0 - 60);
    expect(r.basis).toBe('schedule');
    const rides = r.itineraries[0].legs.filter((l) => l.kind === 'ride');
    expect(rides.map((l) => l.routeId)).toEqual(['1', 'G']);
    expect(r.itineraries[0].transfers).toBe(1);
  });
  it('finds after-midnight service from the previous service day', () => {
    const r = planner.plan('101', '102', T0 + 14 * 3600);
    expect(r.itineraries[0].legs[0].depart).toBe(T0 + 14 * 3600 + 300);
  });
  it('returns nothing rather than inventing a route', () => {
    expect(planner.plan('105', '101', T0).itineraries).toEqual([]);
  });
});

describe('http api', () => {
  it('serves the contract endpoints', async () => {
    const { store, clock } = setup();
    store.apply(feed, encodeFeed(T0, [{ id, stops: [['102', T0 + 60]], vehicle: { status: STATUS.IN_TRANSIT_TO, station: '102' } }]));
    const state = { store, network: s.network, planner: new Planner(s.ctx), clock, source: 'test' as const };
    const { app } = createServer(() => state, { dataDir: '/tmp/ntl-test-data', webDir: '/nonexistent' });
    const get = async (url: string) => { const r = await app.inject(url); return [r.statusCode, r.json()] as const; };
    expect((await get('/api/snapshot'))[1]).toMatchObject({ source: 'test', trains: [{ routeId: '1' }] });
    expect((await get(`/api/trains/${encodeURIComponent(`${id}|20261222`)}`))[1].upcoming).toHaveLength(1);
    expect((await get('/api/trains/nope'))[0]).toBe(404);
    expect((await get('/api/stations/102/arrivals'))[1].north).toHaveLength(1);
    expect((await get('/api/stations/999/arrivals'))[0]).toBe(404);
    expect((await get('/api/plan?from=101&to=bad'))[0]).toBe(400);
    for (const u of ['network', 'alerts', 'outages', 'overview', 'history', 'accuracy', 'health']) expect((await get(`/api/${u}`))[0]).toBe(200);
    expect((await get('/basemap/missing.pmtiles'))[0]).toBe(404);
    expect((await get('/api/basemap'))[1]).toEqual({ tiles: false, rail: false });
    await app.close();
  });
});
