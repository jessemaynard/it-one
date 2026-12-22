/** State and data for the commute and bus module. Home and Work stay on this device. */
import type { BusArrival, BusNetwork, BusVehicles, CommuteLeg, CommuteResponse, Place } from '@ntl/shared';
import { app, focusOn, getJson, setPrefs } from './app.ts';
import { createStore } from './store.ts';

export type Spot = 'home' | 'work';
export interface Commute {
  network: BusNetwork | null;
  vehicles: BusVehicles | null;
  /** waiting for a tap on the map */
  picking: Spot | null;
  /** bus stop whose arrivals are open */
  stop: string | null;
  to: Spot;
  result: CommuteResponse | 'loading' | { error: string } | null;
  selected: number;
}
export const commute = createStore<Commute>({ network: null, vehicles: null, picking: null, stop: null, to: 'work', result: null, selected: 0 });

/** Legs of the chosen option, for the map. */
export const chosenLegs = (c: Commute): CommuteLeg[] =>
  c.result && typeof c.result === 'object' && 'options' in c.result ? c.result.options[c.selected]?.legs ?? [] : [];

export function connectBus(): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopped = false;
  const vehicles = () => getJson<BusVehicles>('/api/bus/vehicles').then((v) => commute.set({ vehicles: v })).catch(() => commute.set({ vehicles: null }));
  getJson<BusNetwork>('/api/bus/network').then((network) => {
    if (stopped) return;
    commute.set({ network });
    void vehicles();
    timer = setInterval(vehicles, 20_000);
  }).catch(() => {}); // the module is optional: without bus data the rest of the app is unchanged
  return () => { stopped = true; clearInterval(timer); };
}

export function setSpot(spot: Spot, place: Place | null) {
  setPrefs({ [spot]: place });
  commute.set({ picking: null, result: null });
}

export function locate(): Promise<Place> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('this browser cannot share a location'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ name: 'My location', lon: p.coords.longitude, lat: p.coords.latitude }),
      () => reject(new Error('location was not shared')),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  });
}

export async function plan(to: Spot) {
  const { home, work } = app.get().prefs;
  if (!home || !work) return;
  commute.set({ to, result: 'loading', selected: 0 });
  try {
    const res = await fetch('/api/commute', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(to === 'work' ? { from: home, to: work } : { from: work, to: home }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error ?? `error ${res.status}`);
    commute.set({ result: body as CommuteResponse });
    showOption(0);
  } catch (e) {
    commute.set({ result: { error: (e as Error).message } });
  }
}

export function showOption(i: number) {
  commute.set({ selected: i });
  const points = chosenLegs(commute.get()).flatMap((l) => l.coords);
  if (!points.length) return;
  const lon = points.map((p) => p[0]), lat = points.map((p) => p[1]);
  const span = Math.max(Math.max(...lon) - Math.min(...lon), (Math.max(...lat) - Math.min(...lat)) * 1.3, 0.008);
  focusOn((Math.max(...lon) + Math.min(...lon)) / 2, (Math.max(...lat) + Math.min(...lat)) / 2, Math.min(15, Math.max(10, Math.log2(360 / span) - 0.6)));
}

export const arrivals = (stopId: string) => getJson<BusArrival[]>(`/api/bus/stops/${encodeURIComponent(stopId)}/arrivals`);
