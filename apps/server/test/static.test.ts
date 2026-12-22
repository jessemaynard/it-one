import { describe, expect, it } from 'vitest';
import { distanceAt, pathFromSegments, pointAlong } from '@ntl/shared';
import { eachRow, gtfsSeconds } from '../src/static/csv.ts';
import { activeServices } from '../src/static/gtfs.ts';
import { cutShape } from '../src/static/network.ts';
import { addDays, nyDate, serviceDayStart } from '../src/time.ts';
import { DATE, miniStatic } from './mini.ts';

describe('time', () => {
  it('uses noon-minus-12h for service days, including DST transitions', () => {
    expect(serviceDayStart('20261222')).toBe(Date.UTC(2026, 11, 22, 5) / 1000);
    expect(serviceDayStart('20260308')).toBe(Date.UTC(2026, 2, 8, 4) / 1000); // spring forward
    expect(serviceDayStart('20261101')).toBe(Date.UTC(2026, 10, 1, 5) / 1000); // fall back
  });
  it('keeps the New York calendar date around midnight and steps across years', () => {
    expect(nyDate(Date.UTC(2026, 11, 23, 4, 59) / 1000)).toBe('20261222');
    expect(nyDate(Date.UTC(2026, 11, 23, 5, 1) / 1000)).toBe('20261223');
    expect(addDays('20261231', 1)).toBe('20270101');
  });
  it('accepts hours past 24', () => expect(gtfsSeconds('25:10:05')).toBe(90605));
});

describe('gtfs', () => {
  it('parses quoted CSV', () => {
    const rows: Record<string, string>[] = [];
    eachRow('a,b\r\n"x, y","say ""hi"""\r\n', (r) => rows.push(r));
    expect(rows).toEqual([{ a: 'x, y', b: 'say "hi"' }]);
  });
  it('applies calendar exceptions', () => {
    const { g } = miniStatic();
    expect(activeServices(g, DATE).has('Weekday')).toBe(true);
    expect(activeServices(g, '20261225').has('Weekday')).toBe(false);
    expect(activeServices(g, '20261226').size).toBe(0); // Saturday
  });
});

describe('network', () => {
  it('cuts directional segments along shapes, including express pairs', () => {
    const { network, straight } = miniStatic();
    expect(straight).toEqual([]);
    expect(network.segments['101>102'].length).toBeGreaterThan(1050);
    expect(network.segments['101>102'].length).toBeLessThan(1180);
    expect(network.segments['101>103'].length).toBeGreaterThan(2100);
    expect(network.segments['101>103'].routes).toEqual(['2']);
    expect(network.stations.find((s) => s.id === '103')!.routes).toEqual(['1', '2', 'G']);
  });
  it('refuses to cut a shape that does not pass both stations in order', () => {
    const shape: [number, number][] = [[-74, 40.7], [-74, 40.72]];
    expect(cutShape(shape, [-74, 40.71], [-74, 40.7])).toBeNull();
    expect(cutShape(shape, [-73.9, 40.7], [-74, 40.72])).toBeNull();
  });
  it('matches real-time trip ids and after-midnight trips to the timetable', () => {
    const { ctx } = miniStatic();
    expect(ctx.matchTrip('036000_1..N01R', DATE)?.id).toBe('M_036000_1..N01R');
    expect(ctx.matchTrip('036000_1..N', DATE)?.id).toBe('M_036000_1..N01R');
    expect(ctx.matchTrip('144000_1..N01R', addDays(DATE, 1))?.id).toBe('M_144000_1..N01R');
    expect(ctx.matchTrip('036000_1..N01R', '20261226')).toBeNull();
  });
  it('routes around pairs with no direct segment', () => {
    const { ctx } = miniStatic();
    expect(ctx.pathBetween('102', '104')).toEqual(['102>103', '103>104']);
    expect(ctx.pathBetween('105', '101')).toBeNull();
  });
});

describe('shared motion', () => {
  it('never extrapolates beyond keyframes', () => {
    const kf = [{ t: 10, d: 0 }, { t: 20, d: 100 }];
    expect(distanceAt(kf, 5)).toBe(0);
    expect(distanceAt(kf, 15)).toBe(50);
    expect(distanceAt(kf, 1000)).toBe(100);
    expect(distanceAt([], 1)).toBeNull();
  });
  it('clamps points to the path', () => {
    const { network } = miniStatic();
    const p = pathFromSegments(['101>102', '102>103'], network.segments);
    expect(pointAlong(p, -5)!.position[1]).toBeCloseTo(40.7, 4);
    expect(pointAlong(p, 1e9)!.position[1]).toBeCloseTo(40.72, 4);
    expect(pointAlong(p, p.length / 2)!.bearing).toBeCloseTo(0, 0);
  });
});
