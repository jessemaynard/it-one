import { describe, expect, it } from 'vitest';
import { distanceAt } from '@ntl/shared';
import { decodeFeed } from '../src/ingest/decode.ts';
import { estimate, updateMemory, type Memory } from '../src/engine/estimate.ts';
import { encodeFeed, miniStatic, STATUS, T0, type FakeTrip } from './mini.ts';

const { ctx } = miniStatic();
const len = (k: string) => ctx.segments[k].length;

function run(trip: FakeTrip, feedTime = T0 + 180, now = feedTime, mem?: Memory) {
  const d = decodeFeed(encodeFeed(feedTime, [trip])).trips[0];
  return estimate(d, feedTime, now, 'f', ctx, mem ?? updateMemory(undefined, d, feedTime));
}
const id = '036000_1..N01R';

describe('decoder', () => {
  it('reads NYCT extensions and treats an absent status as in transit, distinct from INCOMING_AT', () => {
    const [a, b] = decodeFeed(encodeFeed(T0, [
      { id, stops: [['102', T0 + 60]], vehicle: { station: '102' } },
      { id: '036600_1..N01R', assigned: false, stops: [['102', T0 + 600]], vehicle: { station: '102', status: STATUS.INCOMING_AT } },
    ])).trips;
    expect(a.assigned).toBe(true);
    expect(a.stops[0].actualTrack).toBe('1');
    expect(a.vehicle!.status).toBe('IN_TRANSIT_TO');
    expect(b.assigned).toBe(false);
    expect(b.vehicle!.status).toBe('INCOMING_AT');
  });
  it('rejects garbage and feeds without a timestamp', () => {
    expect(() => decodeFeed(new TextEncoder().encode('<html>error</html>'))).toThrow();
    expect(() => decodeFeed(encodeFeed(0, []))).toThrow(/timestamp/);
  });
});

describe('position engine', () => {
  it('interpolates between stations while in transit', () => {
    const t = run({ id, stops: [['103', T0 + 240], ['104', T0 + 360]], vehicle: { status: STATUS.IN_TRANSIT_TO, station: '103' } })!;
    expect(t.classification).toBe('estimated');
    expect(t.path).toEqual(['102>103', '103>104']);
    const d = distanceAt(t.keyframes, T0 + 180)!;
    expect(d).toBeGreaterThan(0);
    expect(d).toBeLessThan(len('102>103'));
    expect(t.nextStationId).toBe('103');
  });
  it('never moves a train past an unconfirmed station, however late the prediction', () => {
    const t = run({ id, stops: [['103', T0 + 200], ['104', T0 + 320]], vehicle: { status: STATUS.IN_TRANSIT_TO, station: '103' } })!;
    expect(distanceAt(t.keyframes, T0 + 10_000)).toBeCloseTo(len('102>103'), 0);
    const late = run({ id, stops: [['103', T0 + 100]], vehicle: { status: STATUS.IN_TRANSIT_TO, station: '103' } })!;
    expect(distanceAt(late.keyframes, T0 + 10_000)!).toBeLessThan(len('102>103'));
  });
  it('holds a stopped train and only moves it after the predicted departure', () => {
    const t = run({ id, stops: [['103', T0 + 170, T0 + 210], ['104', T0 + 330]], vehicle: { status: STATUS.STOPPED_AT, station: '103' } })!;
    const here = len('102>103');
    expect(distanceAt(t.keyframes, T0 + 200)).toBeCloseTo(here, 0);
    expect(distanceAt(t.keyframes, T0 + 9999)).toBeCloseTo(here + len('103>104'), 0);
    expect(t.lastStationId).toBe('103');
    expect(t.nextStationId).toBe('104');
  });
  it('does not draw a scheduled departure still waiting at its origin', () => {
    expect(run({ id: '036600_1..N01R', stops: [['101', T0 + 600], ['102', T0 + 720]] })).toBeNull();
  });
  it('follows an express pattern over skipped stations', () => {
    const t = run({ id: '036300_2..N01R', route: '2', stops: [['103', T0 + 420], ['105', T0 + 540]], vehicle: { status: STATUS.IN_TRANSIT_TO, station: '103' } }, T0 + 360)!;
    expect(t.path).toEqual(['101>103', '103>105']);
    expect(t.rerouted).toBe(false);
  });
  it('flags a reroute when the route is not timetabled between those stations', () => {
    const t = run({ id, stops: [['201', T0 + 400]], vehicle: { status: STATUS.IN_TRANSIT_TO, station: '201' } }, T0 + 300,
      T0 + 300, { nextStationId: '201', lastStationId: '103', leftAt: T0 + 290 })!;
    expect(t.rerouted).toBe(true);
    expect(t.path).toEqual(['103>201']);
  });
  it('classifies unassigned trips as schedule-only', () => {
    const t = run({ id, assigned: false, stops: [['103', T0 + 240], ['104', T0 + 360]] })!;
    expect(t.classification).toBe('schedule');
    expect(t.assigned).toBe(false);
  });
  it('freezes stale trains and drops abandoned ones', () => {
    const trip: FakeTrip = { id, stops: [['103', T0 + 400], ['104', T0 + 520]], vehicle: { status: STATUS.IN_TRANSIT_TO, station: '103' } };
    const stale = run(trip, T0 + 180, T0 + 350)!;
    expect(stale.classification).toBe('stale');
    expect(stale.keyframes).toHaveLength(1);
    expect(run(trip, T0 + 180, T0 + 900)).toBeNull();
    const silent = run({ ...trip, vehicle: { status: STATUS.STOPPED_AT, station: '103', timestamp: T0 - 400 } })!;
    expect(silent.classification).toBe('stale');
  });
  it('remembers the station a train has left', () => {
    const before = decodeFeed(encodeFeed(T0 + 60, [{ id, stops: [['102', T0 + 120], ['103', T0 + 240]] }])).trips[0];
    const after = decodeFeed(encodeFeed(T0 + 150, [{ id, stops: [['103', T0 + 240]] }])).trips[0];
    const mem = updateMemory(updateMemory(undefined, before, T0 + 60), after, T0 + 150);
    expect(mem).toMatchObject({ nextStationId: '103', lastStationId: '102', leftAt: T0 + 150 });
    const t = estimate(after, T0 + 150, T0 + 150, 'f', ctx, mem)!;
    expect(distanceAt(t.keyframes, T0 + 150)).toBeCloseTo(0, 0);
  });
  it('ignores trips whose feed is long dead', () => {
    expect(run({ id, stops: [['103', T0 + 240]] }, T0, T0 + 700)).toBeNull();
  });
});
