/** Draws the bus routes, stops, reporting buses and the chosen commute on the MapLibre map. */
import type { Feature, Geometry } from 'geojson';
import type { GeoJSONSource, Map as MapLibre } from 'maplibre-gl';
import { app } from '../lib/app.ts';
import { chosenLegs, commute, setSpot } from '../lib/commute.ts';
import { FONT } from './style.ts';

const collection = (features: Feature<Geometry>[]) => ({ type: 'FeatureCollection' as const, features });
const feature = (geometry: Geometry, properties: Record<string, unknown>): Feature<Geometry> => ({ type: 'Feature', geometry, properties });

/** Adds the layers and keeps them current. Returns a disposer and a click handler. */
export function addBusLayers(map: MapLibre) {
  for (const id of ['bus-lines', 'bus-stops', 'bus-vehicles', 'commute', 'spots']) map.addSource(id, { type: 'geojson', data: collection([]) });
  const color = ['get', 'color'] as never;
  map.addLayer({ id: 'bus-lines', type: 'line', source: 'bus-lines', layout: { 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 15, 3.5], 'line-dasharray': [2, 1.2], 'line-opacity': 0.8 } });
  map.addLayer({ id: 'bus-stops', type: 'circle', source: 'bus-stops', minzoom: 13, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 3, 16, 6], 'circle-color': '#15171c', 'circle-stroke-width': 2, 'circle-stroke-color': color } });
  map.addLayer({ id: 'bus-stop-names', type: 'symbol', source: 'bus-stops', minzoom: 15.2, layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 10, 'text-offset': [0, 1.1], 'text-anchor': 'top' }, paint: { 'text-color': '#b9bac2', 'text-halo-color': '#15171c', 'text-halo-width': 1.2 } });
  map.addLayer({ id: 'commute-casing', type: 'line', source: 'commute', layout: { 'line-cap': 'round', 'line-join': 'round' }, filter: ['!=', ['get', 'kind'], 'walk'], paint: { 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': 0.9 } });
  map.addLayer({ id: 'commute-ride', type: 'line', source: 'commute', layout: { 'line-cap': 'round', 'line-join': 'round' }, filter: ['!=', ['get', 'kind'], 'walk'], paint: { 'line-color': color, 'line-width': 5 } });
  map.addLayer({ id: 'commute-walk', type: 'line', source: 'commute', layout: { 'line-cap': 'round' }, filter: ['==', ['get', 'kind'], 'walk'], paint: { 'line-color': '#409cff', 'line-width': 4, 'line-dasharray': [0.1, 2] } });
  map.addLayer({ id: 'bus-vehicles', type: 'circle', source: 'bus-vehicles', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 3, 15, 11], 'circle-color': color, 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' } });
  map.addLayer({ id: 'bus-vehicle-names', type: 'symbol', source: 'bus-vehicles', minzoom: 13.5, layout: { 'text-field': ['get', 'label'], 'text-font': FONT, 'text-size': 11, 'text-offset': [0, -1.5], 'text-allow-overlap': true }, paint: { 'text-color': '#ffffff', 'text-halo-color': '#15171c', 'text-halo-width': 1.6 } });
  map.addLayer({ id: 'spots', type: 'circle', source: 'spots', paint: { 'circle-radius': ['case', ['has', 'small'], 5, 9], 'circle-color': ['case', ['has', 'small'], '#ffb020', '#409cff'], 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' } });
  map.addLayer({ id: 'spot-names', type: 'symbol', source: 'spots', layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-allow-overlap': true }, paint: { 'text-color': '#ffffff', 'text-halo-color': '#15171c', 'text-halo-width': 1.6 } });

  const set = (id: string, features: Feature<Geometry>[]) => (map.getSource(id) as GeoJSONSource | undefined)?.setData(collection(features));
  let prevKey: unknown[] = [];
  const draw = () => {
    const c = commute.get();
    const { prefs, history } = app.get();
    const key = [c.network, c.vehicles, c.result, c.selected, prefs.showBuses, prefs.home, prefs.work, !!history];
    if (key.every((v, i) => v === prevKey[i])) return;
    prevKey = key;
    const colors = new Map(c.network?.services.map((s) => [s.id, s]));
    const shown = prefs.showBuses ? c.network : null;
    set('bus-lines', (shown?.paths ?? []).map((p) => feature({ type: 'LineString', coordinates: p.coords }, { color: colors.get(p.service)!.color })));
    set('bus-stops', (shown?.stops ?? []).map((s) => feature({ type: 'Point', coordinates: [s.lon, s.lat] }, { id: s.id, name: s.name, color: colors.get(s.services[0])!.color })));
    // live buses have no place in a replay of the past
    set('bus-vehicles', (shown && !history ? c.vehicles?.vehicles ?? [] : []).map((v) => feature({ type: 'Point', coordinates: [v.lon, v.lat] }, { color: colors.get(v.service)!.color, label: colors.get(v.service)!.label })));
    set('commute', chosenLegs(c).map((l) => feature({ type: 'LineString', coordinates: l.coords }, {
      kind: l.kind, color: l.kind === 'bus' ? colors.get(l.route as never)?.color ?? '#999' : l.kind === 'subway' ? app.get().network?.routes.find((r) => r.id === l.route)?.color ?? '#999' : '#409cff',
    })));
    set('spots', [
      ...(['home', 'work'] as const).flatMap((s) => {
        const p = prefs[s];
        return p ? [feature({ type: 'Point', coordinates: [p.lon, p.lat] }, { name: s === 'home' ? 'Home' : 'Work' })] : [];
      }),
      ...chosenLegs(c).flatMap((l) => (l.door?.exit ? [feature({ type: 'Point', coordinates: [l.door.exit.lon, l.door.exit.lat] }, { name: 'Exit', small: true })] : [])),
    ]);
  };
  draw();
  const offs = [commute.subscribe(draw), app.subscribe(draw)];

  return {
    dispose: () => offs.forEach((off) => off()),
    /** True when the tap was used here. */
    click(point: { x: number; y: number }, lngLat: { lng: number; lat: number }): boolean {
      const { picking } = commute.get();
      if (picking) {
        setSpot(picking, { name: `Dropped pin (${lngLat.lat.toFixed(4)}, ${lngLat.lng.toFixed(4)})`, lon: lngLat.lng, lat: lngLat.lat });
        return true;
      }
      if (!app.get().prefs.showBuses) return false;
      const hit = map.queryRenderedFeatures([[point.x - 8, point.y - 8], [point.x + 8, point.y + 8]], { layers: ['bus-stops'] })[0];
      if (!hit) return false;
      commute.set({ stop: String(hit.properties.id) });
      app.set({ view: 'commute', station: null, train: null });
      return true;
    },
  };
}
