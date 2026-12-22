/** Application state, data loading and actions. */
import type { AlertsResponse, HistoryResponse, Network, OutagesResponse, Snapshot, Station, Train } from '@ntl/shared';
import { clockOffset, type Connection } from './freshness.ts';
import { defaultPrefs, loadPrefs, PREFS_KEY, type Prefs } from './prefs.ts';
import { createStore } from './store.ts';
import { buildUrl, NO_FILTERS, parseUrl, type Filters, type Mode, type View } from './urlState.ts';

const media = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)').matches : false;
const nav = (typeof navigator !== 'undefined' ? navigator : {}) as { deviceMemory?: number; hardwareConcurrency?: number };
const lowPower = (nav.deviceMemory ?? 8) <= 2 || (nav.hardwareConcurrency ?? 8) <= 2;
const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(PREFS_KEY) : null;
const prefs = loadPrefs(stored, defaultPrefs({ reducedMotion: media, lowPower }));
const url = parseUrl(typeof location !== 'undefined' ? location.search : '');

export const debug = typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug');
export const webgl2 = typeof document !== 'undefined' && !!document.createElement('canvas').getContext('webgl2');

export interface App {
  network: Network | null;
  networkError: string | null;
  stations: Map<string, Station>;
  snapshot: Snapshot | null;
  trains: Map<string, Train>;
  conn: Connection;
  offset: number;
  alerts: AlertsResponse | null;
  outages: OutagesResponse | null;
  view: View;
  mode: Mode;
  station: string | null;
  train: string | null;
  filters: Filters;
  prefs: Prefs;
  density: boolean;
  history: { data: HistoryResponse; t: number; playing: boolean; speed: number } | null;
  /** bumps to ask the map to move to a point */
  focus: { lon: number; lat: number; zoom: number; seq: number } | null;
  basemap: boolean | null;
}

export const app = createStore<App>({
  network: null, networkError: null, stations: new Map(), snapshot: null, trains: new Map(), conn: 'connecting', offset: 0,
  alerts: null, outages: null,
  view: url.view, mode: !webgl2 ? '2d' : url.mode ?? prefs.mode, station: url.station, train: url.train, filters: url.filters,
  prefs, density: false, history: null, focus: null, basemap: null,
});

export const serverNow = () => Date.now() / 1000 + app.get().offset;

export async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(path, { cache: 'no-store' });
  if (!r.ok) throw Object.assign(new Error(`${path} returned ${r.status}`), { status: r.status });
  return (await r.json()) as T;
}

const samples: number[] = [];
function accept(snapshot: Snapshot) {
  const current = app.get().snapshot;
  if (current && snapshot.generatedAt < current.generatedAt) return;
  samples.push(snapshot.generatedAt - Date.now() / 1000);
  if (samples.length > 8) samples.shift();
  app.set({ snapshot, offset: clockOffset(samples), trains: new Map(snapshot.trains.map((t) => [t.id, t])) });
  // the server refreshes its timetable while we are open: fetch the new geometry when trains use it
  const segments = app.get().network?.segments;
  if (segments && Date.now() - networkRefetched > 300_000 && snapshot.trains.some((t) => t.path.some((k) => !segments[k]))) {
    networkRefetched = Date.now();
    getJson<Network>('/api/network')
      .then((n) => app.set({ network: n, stations: new Map(n.stations.map((s) => [s.id, s])) }))
      .catch(() => {});
  }
}
let networkRefetched = 0;

export function connect(): () => void {
  let source: EventSource | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let delay = 1000;
  let stopped = false;
  let lastEvent = Date.now();

  const open = () => {
    source?.close();
    lastEvent = Date.now();
    source = new EventSource('/api/stream');
    source.addEventListener('snapshot', (e) => {
      lastEvent = Date.now();
      delay = 1000;
      try {
        accept(JSON.parse((e as MessageEvent<string>).data) as Snapshot);
        app.set({ conn: 'open' });
      } catch (err) {
        console.error('bad snapshot', err);
      }
    });
    source.onerror = () => {
      app.set({ conn: 'retrying' });
      source?.close();
      clearTimeout(retry);
      if (!stopped) retry = setTimeout(open, delay);
      delay = Math.min(delay * 2, 20000);
    };
  };

  const network = async () => {
    try {
      const n = await getJson<Network>('/api/network');
      const first = !app.get().network;
      app.set({ network: n, networkError: null, stations: new Map(n.stations.map((s) => [s.id, s])) });
      // a shared link to a station: move there once it is known
      const linked = app.get().station;
      if (first && linked) selectStation(linked);
    } catch (err) {
      app.set({ networkError: (err as Error).message });
      if (!stopped) setTimeout(network, 5000);
    }
  };
  const alerts = () => getJson<AlertsResponse>('/api/alerts').then((a) => app.set({ alerts: a })).catch(() => {});
  const outages = () => getJson<OutagesResponse>('/api/outages').then((o) => app.set({ outages: o })).catch(() => {});

  void network();
  void alerts();
  void outages();
  open();
  const t1 = setInterval(alerts, 60_000);
  const t2 = setInterval(outages, 300_000);
  // a silently dead stream (sleeping phone, proxy) is reopened
  const t3 = setInterval(() => {
    if (Date.now() - lastEvent > 90_000) { app.set({ conn: 'retrying' }); open(); }
  }, 10_000);
  return () => { stopped = true; source?.close(); clearTimeout(retry); clearInterval(t1); clearInterval(t2); clearInterval(t3); };
}

export function setPrefs(patch: Partial<Prefs>) {
  app.set((s) => ({ prefs: { ...s.prefs, ...patch } }));
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(app.get().prefs)); } catch { /* storage unavailable */ }
}

export function setMode(mode: Mode) {
  if (!webgl2 && mode !== '2d') return;
  app.set({ mode });
  if (mode !== 'follow' && mode !== 'cinematic') setPrefs({ mode });
}

export const setFilters = (patch: Partial<Filters>) => app.set((s) => ({ filters: { ...s.filters, ...patch } }));
export const clearFilters = () => app.set({ filters: NO_FILTERS });
export const setView = (view: View) => app.set({ view, station: null, train: null });

let seq = 0;
export const focusOn = (lon: number, lat: number, zoom = 14.5) => app.set({ focus: { lon, lat, zoom, seq: ++seq } });

export function selectStation(id: string | null, move = true) {
  const st = id ? app.get().stations.get(id) : null;
  app.set((s) => ({ station: id, train: null, mode: s.mode === 'follow' ? s.prefs.mode : s.mode }));
  if (st && move) focusOn(st.lon, st.lat);
}

export function selectTrain(id: string | null) {
  app.set((s) => ({ train: id, station: null, mode: s.mode === 'follow' && !id ? s.prefs.mode : s.mode }));
}

export const shareUrl = () => {
  const s = app.get();
  return location.origin + location.pathname + buildUrl({ view: s.view, mode: s.mode, station: s.station, train: s.train, filters: s.filters });
};

if (typeof window !== 'undefined') {
  let last = '';
  app.subscribe(() => {
    const s = app.get();
    const next = buildUrl({ view: s.view, mode: s.mode === s.prefs.mode ? null : s.mode, station: s.station, train: s.train, filters: s.filters });
    if (next !== last) {
      last = next;
      history.replaceState(null, '', next || location.pathname);
    }
  });
}
