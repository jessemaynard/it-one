import type { Segment, Train } from '@ntl/shared';
import { describe, expect, it } from 'vitest';
import { BLEND_SECONDS, geometryFor, mapDistance, MotionController } from '../src/lib/motionController.ts';

// three 1 km segments heading east along one latitude
const lon = (m: number) => -73.9 + m / 84_200;
const seg = (a: number, b: number): Segment => ({ coords: [[lon(a), 40.75], [lon(b), 40.75]], length: b - a, routes: ['1'] });
const segments = { 'a>b': seg(0, 1000), 'b>c': seg(1000, 2000), 'c>d': seg(2000, 3000) };

const train = (keyframes: Train['keyframes'], path = ['a>b', 'b>c', 'c>d'], extra: Partial<Train> = {}): Train => ({
  id: 't', tripId: 't', routeId: '1', direction: 'N', destinationId: null, classification: 'estimated', assigned: true, basis: '',
  status: null, statusStationId: null, lastStationId: null, nextStationId: null, nextArrival: null, path, keyframes,
  reportedPosition: null, feedId: 'f', feedTimestamp: 0, vehicleTimestamp: null, rerouted: false, ...extra,
});
const x = (p: [number, number]) => (p[0] + 73.9) * 84_200;

describe('geometry', () => {
  it('maps a distance onto a path that has dropped a passed segment', () => {
    const from = geometryFor(['a>b', 'b>c'], segments);
    const to = geometryFor(['b>c', 'c>d'], segments);
    expect(mapDistance(from, from.starts[1] + 100, to)).toBeCloseTo(100, 5);
    expect(mapDistance(from, 10, to)).toBeNull();
  });
});

describe('MotionController', () => {
  it('never extrapolates past the last keyframe', () => {
    const m = new MotionController();
    m.update([train([{ t: 0, d: 0 }, { t: 10, d: 500 }])], segments, 0);
    expect(x(m.frame(1000)[0].position)).toBeCloseTo(500, -1);
  });

  it('does not draw unknown or unplaceable trains', () => {
    const m = new MotionController();
    m.update([train([{ t: 0, d: 0 }], undefined, { classification: 'unknown' })], segments, 0);
    expect(m.frame(0)).toHaveLength(0);
    m.update([train([])], segments, 0);
    expect(m.frame(0)).toHaveLength(0);
  });

  it('holds instead of moving backwards for a small correction', () => {
    const m = new MotionController();
    m.update([train([{ t: 0, d: 800 }])], segments, 0);
    m.update([train([{ t: 0, d: 700 }, { t: 100, d: 1700 }])], segments, 0);
    let last = 0;
    for (let t = 0; t <= 100; t += 0.5) {
      const now = x(m.frame(t)[0].position);
      expect(now).toBeGreaterThanOrEqual(last - 1e-6);
      if (t < 5) expect(now).toBeCloseTo(800, -1);
      last = now;
    }
    expect(last).toBeCloseTo(1700, -1);
  });

  it('blends a forward correction without jumping', () => {
    const m = new MotionController();
    m.update([train([{ t: 0, d: 200 }])], segments, 0);
    m.update([train([{ t: 0, d: 600 }])], segments, 0);
    expect(x(m.frame(0)[0].position)).toBeCloseTo(200, -1);
    const mid = x(m.frame(BLEND_SECONDS / 2)[0].position);
    expect(mid).toBeGreaterThan(300);
    expect(mid).toBeLessThan(500);
    expect(x(m.frame(BLEND_SECONDS)[0].position)).toBeCloseTo(600, -1);
  });

  it('keeps position when the path drops the segment behind the train', () => {
    const m = new MotionController();
    m.update([train([{ t: 0, d: 1200 }])], segments, 0);
    m.update([train([{ t: 0, d: 200 }], ['b>c', 'c>d'])], segments, 0);
    expect(x(m.frame(0)[0].position)).toBeCloseTo(1200, -1);
  });

  it('uses reported coordinates when there is no path', () => {
    const m = new MotionController();
    m.update([train([], [], { classification: 'reported', reportedPosition: [-73.9, 40.75] })], segments, 0);
    expect(m.frame(0)[0].position).toEqual([-73.9, 40.75]);
  });
});

describe('evidence limits without new snapshots', () => {
  const plan = [{ t: 1000, d: 0 }, { t: 1200, d: 2000 }];

  it('stops advancing once the feed is stale and removes the train when it expires', () => {
    const m = new MotionController();
    m.update([train(plan, undefined, { feedTimestamp: 1000 })], segments, 1000);
    const limit = x(m.frame(1090)[0].position);
    expect(x(m.frame(1200)[0].position)).toBeCloseTo(limit, 5);
    expect(limit).toBeLessThan(1000);
    expect(m.frame(1601)).toHaveLength(0);
  });

  it('draws nothing for a path with geometry it does not have', () => {
    const m = new MotionController();
    m.update([train([{ t: 0, d: 1500 }], ['a>b', 'b>zz', 'c>d'])], segments, 0);
    expect(m.frame(0)).toHaveLength(0);
  });

  it('does not hold a stale train further along than it is supported', () => {
    const m = new MotionController();
    m.update([train([{ t: 0, d: 800 }])], segments, 0);
    m.update([train([{ t: 0, d: 700 }], undefined, { classification: 'stale' })], segments, 0);
    expect(x(m.frame(BLEND_SECONDS)[0].position)).toBeCloseTo(700, -1);
  });
});
