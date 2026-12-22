/**
 * Which part of the train to ride in. The MTA publishes where street entrances are, but not where
 * stairs meet a platform, so this is an estimate: the exit nearest the next destination, projected
 * onto the direction of travel. No car or door number is ever derived from it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { distance, type DoorAdvice, type LngLat } from '@ntl/shared';
import { download } from '../static/build.ts';

export const ENTRANCES_JSON = 'entrances.json';
/** Further than this from the middle of the platform counts as an end of the train (platforms are 150-185 m). */
const END = 30;

export interface Entrance { lon: number; lat: number; type: string }
export type Entrances = Map<string, Entrance[]>; // station id -> exits

export function parseEntrances(rows: Record<string, string>[]): Entrances {
  const out: Entrances = new Map();
  for (const r of rows) {
    const lon = Number(r.entrance_longitude), lat = Number(r.entrance_latitude);
    if (r.exit_allowed !== 'YES' || !lon || !lat) continue;
    for (const id of (r.gtfs_stop_id ?? '').split(/[;\s]+/).filter(Boolean)) {
      (out.get(id) ?? out.set(id, []).get(id)!).push({ lon, lat, type: r.entrance_type ?? 'Exit' });
    }
  }
  return out;
}

export async function loadEntrances(dataDir: string, url: string): Promise<Entrances> {
  const file = path.join(dataDir, 'static', ENTRANCES_JSON);
  if (!fs.existsSync(file)) await download(url, file);
  return parseEntrances(JSON.parse(fs.readFileSync(file, 'utf8')));
}

/** Unit vector (east, north) of travel as the train arrives, from the last ~150 m of track. */
function heading(track: LngLat[]): [number, number] | null {
  const end = track[track.length - 1];
  let start = track[0];
  for (let i = track.length - 2; i >= 0; i--) {
    start = track[i];
    if (distance(start, end) >= 150) break;
  }
  const east = (end[0] - start[0]) * Math.cos((end[1] * Math.PI) / 180), north = end[1] - start[1];
  const length = Math.hypot(east, north);
  return length ? [east / length, north / length] : null;
}

export function doorAdvice(opts: { entrances: Entrances; stationId: string; routeId: string; previousId: string; station: LngLat; track: LngLat[]; target: LngLat | null; changeTo: string | null }): DoorAdvice {
  const { stationId, routeId, previousId, station, track, target, changeTo } = opts;
  const prefix = `${stationId}|${routeId}|${previousId}|`;
  if (changeTo || !target) return { key: `${prefix}to:${changeTo ?? '?'}`, changeTo, position: null, exit: null };
  let best: Entrance | null = null, metres = Infinity;
  for (const e of opts.entrances.get(stationId) ?? []) {
    const d = distance([e.lon, e.lat], target);
    if (d < metres) { best = e; metres = d; }
  }
  const forward = track.length > 1 ? heading(track) : null;
  if (!best) return { key: `${prefix}to:?`, changeTo: null, position: null, exit: null };
  let position: DoorAdvice['position'] = null;
  if (forward) {
    const metresPerDegree = 111_320;
    const east = (best.lon - station[0]) * metresPerDegree * Math.cos((station[1] * Math.PI) / 180), north = (best.lat - station[1]) * metresPerDegree;
    const along = east * forward[0] + north * forward[1];
    position = along > END ? 'front' : along < -END ? 'back' : 'middle';
  }
  return { key: `${prefix}exit:${best.lat.toFixed(5)},${best.lon.toFixed(5)}`, changeTo: null, position, exit: { lon: best.lon, lat: best.lat, type: best.type, metres: Math.round(metres) } };
}
