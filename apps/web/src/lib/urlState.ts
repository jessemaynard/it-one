import type { Borough, Direction } from '@ntl/shared';

export const VIEWS = ['map', 'commute', 'lines', 'stations', 'alerts', 'favorites', 'overview', 'settings'] as const;
export type View = (typeof VIEWS)[number];
export const MODES = ['city', 'underground', 'transit', '2d', 'follow', 'cinematic'] as const;
export type Mode = (typeof MODES)[number];
export const BOROUGHS: Borough[] = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island'];

export interface Filters {
  routes: string[];
  borough: Borough | null;
  direction: Direction | null;
  /** only lines that currently have a major or minor official alert */
  disrupted: boolean;
  /** station id: only trains bound for this destination */
  destination: string | null;
}
export const NO_FILTERS: Filters = { routes: [], borough: null, direction: null, disrupted: false, destination: null };

export interface UrlState {
  view: View;
  mode: Mode | null;
  station: string | null;
  train: string | null;
  filters: Filters;
}

export function parseUrl(search: string): UrlState {
  const q = new URLSearchParams(search);
  const view = q.get('view') as View;
  const mode = q.get('mode') as Mode;
  const boro = q.get('boro') as Borough;
  const dir = q.get('dir');
  return {
    view: VIEWS.includes(view) ? view : 'map',
    mode: MODES.includes(mode) ? mode : null,
    station: q.get('station'),
    train: q.get('train'),
    filters: {
      routes: (q.get('routes') ?? '').split(',').filter(Boolean),
      borough: BOROUGHS.includes(boro) ? boro : null,
      direction: dir === 'N' || dir === 'S' ? dir : null,
      disrupted: q.get('disrupted') === '1',
      destination: q.get('to'),
    },
  };
}

export function buildUrl(s: UrlState): string {
  const q = new URLSearchParams();
  if (s.view !== 'map') q.set('view', s.view);
  if (s.mode) q.set('mode', s.mode);
  if (s.station) q.set('station', s.station);
  if (s.train) q.set('train', s.train);
  const f = s.filters;
  if (f.routes.length) q.set('routes', f.routes.join(','));
  if (f.borough) q.set('boro', f.borough);
  if (f.direction) q.set('dir', f.direction);
  if (f.disrupted) q.set('disrupted', '1');
  if (f.destination) q.set('to', f.destination);
  const str = q.toString();
  return str ? `?${str}` : '';
}
