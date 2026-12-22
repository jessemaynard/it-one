import type { HistoryFrame, Route, Segment, Snapshot, Station, Train } from '@ntl/shared';
import { describe, expect, it } from 'vitest';
import { layoutNetwork, offsetRight, simplify } from '../src/lib/corridors.ts';
import { countdown, directionLabel } from '../src/lib/format.ts';
import { clockOffset, health } from '../src/lib/freshness.ts';
import { historyAt } from '../src/lib/history.ts';
import { defaultPrefs, loadPrefs } from '../src/lib/prefs.ts';
import { nearest, search, trainVisible } from '../src/lib/search.ts';
import { buildUrl, NO_FILTERS, parseUrl } from '../src/lib/urlState.ts';

const station = (id: string, name: string, extra: Partial<Station> = {}): Station => ({
  id, name, lon: -73.98, lat: 40.75, routes: ['1'], complexId: id, borough: 'Manhattan', neighborhood: 'Midtown', ada: null, adaNotes: null, ...extra,
});
const route = (id: string, color: string, sortOrder: number): Route => ({ id, shortName: id, longName: `${id} line`, description: '', color, textColor: '#FFFFFF', sortOrder });

describe('url state', () => {
  it('round-trips', () => {
    const state = { view: 'alerts' as const, mode: 'underground' as const, station: '127', train: null, filters: { ...NO_FILTERS, routes: ['A', 'C'], borough: 'Queens' as const, direction: 'S' as const, disrupted: true, destination: '142' } };
    expect(parseUrl(buildUrl(state))).toEqual(state);
  });
  it('rejects junk', () => {
    const s = parseUrl('?view=nope&mode=x&boro=Mars&dir=E');
    expect(s).toMatchObject({ view: 'map', mode: null, filters: NO_FILTERS });
  });
});

describe('preferences', () => {
  it('survives corrupt and mistyped storage', () => {
    const base = defaultPrefs();
    expect(loadPrefs('{', base)).toEqual(base);
    expect(loadPrefs('{"theme":"light","favStations":"127","extra":1}', base)).toEqual({ ...base, theme: 'light' });
  });
  it('starts low-power devices in 2D', () => expect(defaultPrefs({ lowPower: true }).mode).toBe('2d'));
});

describe('freshness', () => {
  const snap = (age: number, state: 'ok' | 'down' = 'ok'): Snapshot => ({
    generatedAt: 1000, source: 'live', trains: [],
    feeds: [{ id: 'ace', label: 'A C E', routes: ['A', 'C', 'E'], kind: 'trips', state, feedTimestamp: 1000 - age, lastSuccess: 1000 - age, lastAttempt: 1000, error: null, entityCount: 1 }],
  });
  it('is live only when connected and recent', () => {
    expect(health(snap(10), 'open', 1000).level).toBe('live');
    expect(health(snap(200), 'open', 1000).level).toBe('stale');
    expect(health(snap(10), 'retrying', 1000).level).toBe('stale');
    expect(health(null, 'retrying', 1000).banner).toMatch(/No live trains/);
  });
  it('names the routes of a failed feed', () => expect(health(snap(10, 'down'), 'open', 1000).banner).toContain('A, C, E'));
  it('takes the least delayed clock sample', () => expect(clockOffset([-20, -1, -8])).toBe(-1));
});

describe('search and filters', () => {
  const stations = [station('127', 'Times Sq-42 St'), station('635', '14 St-Union Sq', { neighborhood: 'Union Square' })];
  const routes = [route('1', '#EE352E', 1), route('A', '#0039A6', 2)];
  it('matches ordinals, street words and neighborhoods', () => {
    expect(search('42nd street', routes, stations, [])[0]).toMatchObject({ kind: 'station', id: '127' });
    expect(search('union', routes, stations, []).map((h) => h.kind)).toContain('neighborhood');
    expect(search('a', routes, stations, [])[0]).toMatchObject({ kind: 'route', id: 'A' });
    expect(search('   ', routes, stations, [])).toEqual([]);
  });
  it('filters trains', () => {
    const t = { routeId: '1', direction: 'N', destinationId: '635', nextStationId: '127' } as Train;
    const ctx = { stations: new Map(stations.map((s) => [s.id, s])), disruptedRoutes: new Set(['A']) };
    expect(trainVisible(t, NO_FILTERS, ctx)).toBe(true);
    expect(trainVisible(t, { ...NO_FILTERS, routes: ['A'] }, ctx)).toBe(false);
    expect(trainVisible(t, { ...NO_FILTERS, direction: 'S' }, ctx)).toBe(false);
    expect(trainVisible(t, { ...NO_FILTERS, borough: 'Queens' }, ctx)).toBe(false);
    expect(trainVisible(t, { ...NO_FILTERS, disrupted: true }, ctx)).toBe(false);
    expect(trainVisible(t, { ...NO_FILTERS, destination: '635' }, ctx)).toBe(true);
  });
  it('orders stations by distance', () => {
    const far = station('x', 'Far', { lat: 40.9 });
    expect(nearest([far, stations[0]], -73.98, 40.75)[0].station.id).toBe('127');
  });
});

describe('route layout', () => {
  const line = (lat: number, routeIds: string[], reverse = false): Segment => {
    const coords: [number, number][] = [[-73.99, lat], [-73.98, lat]];
    return { coords: reverse ? coords.reverse() : coords, length: 840, routes: routeIds };
  };
  it('gives colours on one corridor separate slots and same-colour routes one line', () => {
    const layout = layoutNetwork({
      routes: [route('1', '#EE352E', 1), route('2', '#EE352E', 2), route('A', '#0039A6', 3)],
      segments: { 'a>b': line(40.75, ['1', '2']), 'b>a': line(40.75, ['1', '2'], true), 'c>d': line(40.75005, ['A']), 'e>f': line(40.8, ['A']) },
    });
    expect(layout.lines).toHaveLength(3);
    const slot = (id: string) => layout.lines.find((l) => l.id.startsWith(id))!.slot;
    expect(slot('a~b')).toBe(-0.5);
    expect(slot('c~d')).toBe(0.5);
    expect(slot('e~f')).toBe(0);
    expect(layout.segments['b>a'].reversed).toBe(true);
  });
  it('offsets to the right of travel', () => expect(offsetRight([-73.9, 40.7], 0, 100)[0]).toBeGreaterThan(-73.9));
  it('simplifies but keeps endpoints and real corners', () => {
    const out = simplify([[0, 0], [0.001, 0.000001], [0.002, 0], [0.002, 0.002]], 30);
    expect(out).toEqual([[0, 0], [0.002, 0], [0.002, 0.002]]);
  });
});

describe('history and labels', () => {
  const frame = (t: number, lon: number): HistoryFrame => ({ t, trains: [{ id: 'a', routeId: '1', lon, lat: 40, classification: 'estimated' }] });
  it('interpolates neighbours and does not bridge gaps', () => {
    const frames = [frame(0, 0), frame(30, 3), frame(600, 9)];
    expect(historyAt(frames, 10)[0].lon).toBeCloseTo(1);
    expect(historyAt(frames, 40)[0].lon).toBe(3);
    expect(historyAt(frames, 300)).toEqual([]);
    expect(historyAt(frames, -1)).toEqual([]);
  });
  it('formats countdowns and direction labels', () => {
    expect(countdown(100, 100)).toBe('due');
    expect(countdown(400, 100)).toBe('5 min');
    expect(countdown(0, 100)).toBe('passed');
    const stations = new Map([['142', station('142', 'South Ferry')]]);
    expect(directionLabel('S', [{ destinationId: '142' } as never], stations)).toBe('Toward South Ferry');
    expect(directionLabel('N', [], stations)).toBe('Northbound');
  });
});
