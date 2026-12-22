import type { Borough, Route, Station, Train } from '@ntl/shared';
import type { Filters } from './urlState.ts';

export const normalize = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/\b(\d+)(st|nd|rd|th)\b/g, '$1')
    .replace(/\bstreet\b/g, 'st').replace(/\bavenue\b/g, 'av').replace(/\bave\b/g, 'av')
    .replace(/[^a-z0-9]+/g, ' ').trim();

export type Hit =
  | { kind: 'route'; id: string; label: string; detail: string }
  | { kind: 'station'; id: string; label: string; detail: string; routes: string[] }
  | { kind: 'neighborhood'; id: string; label: string; detail: string }
  | { kind: 'destination'; id: string; label: string; detail: string };

/** every query token must start a word of the text */
function score(text: string, q: string[]): number {
  const words = normalize(text).split(' ');
  if (!q.every((t) => words.some((w) => w.startsWith(t)))) return 0;
  return words.join(' ').startsWith(q.join(' ')) ? 2 : 1;
}

export function search(query: string, routes: Route[], stations: Station[], trains: Train[], limit = 12): Hit[] {
  const q = normalize(query).split(' ').filter(Boolean);
  if (!q.length) return [];
  const hits: (Hit & { rank: number })[] = [];
  for (const r of routes) {
    const exact = r.shortName.toLowerCase() === query.trim().toLowerCase();
    const s = exact ? 10 : score(r.longName, q);
    if (s) hits.push({ kind: 'route', id: r.id, label: `${r.shortName} train`, detail: r.longName, rank: exact ? 10 : 3 });
  }
  const hoods = new Map<string, number>();
  for (const st of stations) {
    const s = score(st.name, q);
    if (s) hits.push({ kind: 'station', id: st.id, label: st.name, detail: [st.neighborhood, st.borough].filter(Boolean).join(', '), routes: st.routes, rank: 4 + s });
    if (st.neighborhood && score(st.neighborhood, q)) hoods.set(st.neighborhood, (hoods.get(st.neighborhood) ?? 0) + 1);
  }
  for (const [name, n] of hoods) hits.push({ kind: 'neighborhood', id: name, label: name, detail: `Neighborhood · ${n} station${n === 1 ? '' : 's'}`, rank: 4 });
  const dests = new Map<string, number>();
  for (const t of trains) if (t.destinationId) dests.set(t.destinationId, (dests.get(t.destinationId) ?? 0) + 1);
  for (const st of stations) {
    const n = dests.get(st.id);
    if (n && score(st.name, q)) hits.push({ kind: 'destination', id: st.id, label: `Trains to ${st.name}`, detail: `${n} in the current feed`, rank: 3 });
  }
  return hits.sort((a, b) => b.rank - a.rank || a.label.localeCompare(b.label)).slice(0, limit);
}

export interface FilterContext { stations: Map<string, Station>; disruptedRoutes: Set<string> }

export function routeVisible(routeId: string, f: Filters, ctx: FilterContext) {
  return (!f.routes.length || f.routes.includes(routeId)) && (!f.disrupted || ctx.disruptedRoutes.has(routeId));
}

const boroughOfTrain = (t: Train, stations: Map<string, Station>): Borough | null =>
  stations.get(t.nextStationId ?? t.statusStationId ?? t.lastStationId ?? '')?.borough ?? null;

export function trainVisible(t: Train, f: Filters, ctx: FilterContext) {
  return routeVisible(t.routeId, f, ctx)
    && (!f.direction || t.direction === f.direction)
    && (!f.destination || t.destinationId === f.destination)
    && (!f.borough || boroughOfTrain(t, ctx.stations) === f.borough);
}

export function nearest(stations: Station[], lon: number, lat: number, n = 6) {
  const k = Math.cos((lat * Math.PI) / 180);
  return stations
    .map((s) => ({ station: s, metres: Math.hypot((s.lon - lon) * k, s.lat - lat) * 111195 }))
    .sort((a, b) => a.metres - b.metres)
    .slice(0, n);
}
