import type { Place } from '@ntl/shared';
import type { Mode } from './urlState.ts';

export interface Preset { id: string; name: string; stations: string[]; routes: string[] }
export interface Pin { stationId: string; routeId: string; direction: 'N' | 'S' }
export interface Prefs {
  theme: 'dark' | 'light';
  mode: Mode;
  showSchedule: boolean;
  showStale: boolean;
  labels: boolean;
  buildings: boolean;
  reduceMotion: boolean;
  favStations: string[];
  favRoutes: string[];
  pins: Pin[];
  presets: Preset[];
  /** commute module: saved on this device only */
  home: Place | null;
  work: Place | null;
  showBuses: boolean;
  /** car and door the rider has checked for themselves, by DoorAdvice.key */
  doors: Record<string, { car: number; door: number }>;
}

export const PREFS_KEY = 'ntl.prefs.v1';

export function defaultPrefs(env: { reducedMotion?: boolean; lowPower?: boolean } = {}): Prefs {
  return {
    theme: 'dark', mode: env.lowPower ? '2d' : 'city', showSchedule: false, showStale: true, labels: true,
    buildings: true, reduceMotion: !!env.reducedMotion, favStations: [], favRoutes: [], pins: [], presets: [], home: null, work: null, showBuses: true, doors: {},
  };
}

/** Tolerates missing, corrupt or out-of-date stored values. */
export function loadPrefs(raw: string | null, base: Prefs): Prefs {
  let v: unknown;
  try { v = JSON.parse(raw ?? ''); } catch { return base; }
  if (!v || typeof v !== 'object') return base;
  const out = { ...base } as Record<string, unknown>;
  for (const [k, def] of Object.entries(base)) {
    const x = (v as Record<string, unknown>)[k];
    if (x === undefined) continue;
    if (Array.isArray(def) ? Array.isArray(x) : typeof x === typeof def) out[k] = x;
  }
  return out as unknown as Prefs;
}

export const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
export const samePin = (a: Pin, b: Pin) => a.stationId === b.stationId && a.routeId === b.routeId && a.direction === b.direction;
