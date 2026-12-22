import type { LayerSpecification, Map as MapLibre, StyleSpecification } from 'maplibre-gl';

export interface Palette {
  bg: string; water: string; park: string; road: string; roadMajor: string; building: string; label: string; halo: string; stationFill: string; stationRing: string;
}
export const PALETTES: Record<'dark' | 'light', Palette> = {
  dark: { bg: '#0d121c', water: '#07233a', park: '#10251f', road: '#1d2534', roadMajor: '#2b3548', building: '#222b3c', label: '#e6ecf7', halo: '#0b0f17', stationFill: '#f4f7fc', stationRing: '#0b0f17' },
  light: { bg: '#eef0f3', water: '#b9d8ee', park: '#d4e8cf', road: '#ffffff', roadMajor: '#f9f2dc', building: '#d9dce3', label: '#1b2436', halo: '#ffffff', stationFill: '#ffffff', stationRing: '#111827' },
};

/** No glyphs or sprite URL: MapLibre draws labels with local fonts, so nothing leaves this origin. */
export const FONT = ['Arial'];

export const baseStyle = (p: Palette): StyleSpecification => ({
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': p.bg } }],
});

/** Spacing in screen pixels between parallel route lines at a zoom level (matches `lineOffset`). */
export function spacingAt(zoom: number) {
  const stops: [number, number][] = [[9, 1.2], [11, 2.2], [13, 4], [16, 8]];
  if (zoom <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [z1, v1] = stops[i], [z0, v0] = stops[i - 1];
    if (zoom <= z1) return v0 + ((v1 - v0) * (zoom - z0)) / (z1 - z0);
  }
  return stops[stops.length - 1][1];
}

const byZoom = (expr: (v: number) => unknown) =>
  ['interpolate', ['linear'], ['zoom'], 9, expr(1.2), 11, expr(2.2), 13, expr(4), 16, expr(8)] as never;
export const lineOffset = byZoom((v) => ['*', ['get', 'slot'], v]);
export const lineWidth = (scale: number) => byZoom((v) => Math.max(1, v * 0.82 * scale));

export function basemapLayers(p: Palette): LayerSpecification[] {
  const major = ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], true, false];
  return [
    { id: 'land', type: 'fill', source: 'base', 'source-layer': 'land', paint: { 'fill-color': p.bg } },
    { id: 'water', type: 'fill', source: 'base', 'source-layer': 'water', paint: { 'fill-color': p.water } },
    { id: 'park', type: 'fill', source: 'base', 'source-layer': 'park', paint: { 'fill-color': p.park } },
    {
      id: 'road', type: 'line', source: 'base', 'source-layer': 'road', minzoom: 11,
      paint: {
        'line-color': ['case', major as never, p.roadMajor, p.road],
        'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 11, ['case', major as never, 1, 0.3], 16, ['case', major as never, 8, 3]],
      },
    },
    {
      id: 'building', type: 'fill-extrusion', source: 'base', 'source-layer': 'building', minzoom: 12.5,
      paint: {
        'fill-extrusion-color': p.building,
        'fill-extrusion-height': ['coalesce', ['get', 'height'], 8],
        'fill-extrusion-base': ['coalesce', ['get', 'min_height'], 0],
        'fill-extrusion-opacity': 0.75,
      },
    },
  ];
}

export function applyPalette(map: MapLibre, p: Palette) {
  const set = (id: string, prop: string, v: unknown) => map.getLayer(id) && map.setPaintProperty(id, prop as never, v as never);
  set('bg', 'background-color', p.bg);
  set('land', 'fill-color', p.bg);
  set('water', 'fill-color', p.water);
  set('park', 'fill-color', p.park);
  set('road', 'line-color', ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], p.roadMajor, p.road]);
  set('building', 'fill-extrusion-color', p.building);
  set('station-labels', 'text-color', p.label);
  set('station-labels', 'text-halo-color', p.halo);
  set('stations', 'circle-color', p.stationFill);
  set('stations', 'circle-stroke-color', p.stationRing);
}
