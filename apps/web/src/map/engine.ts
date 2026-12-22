/** Owns the MapLibre map, the deck.gl overlay and the animation loop. */
import { AmbientLight, DirectionalLight, LightingEffect } from '@deck.gl/core';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { IconLayer, LineLayer, PathLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import { SimpleMeshLayer } from '@deck.gl/mesh-layers';
import { type LngLat, type Network, type Station, type BasemapInfo } from '@ntl/shared';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibre } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Protocol } from 'pmtiles';
import { app, debug, selectStation, selectTrain, serverNow, setMode, type App } from '../lib/app.ts';
import { layoutNetwork, offsetRight, segmentLevels, simplify, structureIndex, type Layout, type Structure, LEVEL } from '../lib/corridors.ts';
import { classAt } from '../lib/freshness.ts';
import { historyAt } from '../lib/history.ts';
import { MotionController, segmentAt, type Shown } from '../lib/motionController.ts';
import { routeVisible, trainVisible, type FilterContext } from '../lib/search.ts';
import type { Mode } from '../lib/urlState.ts';
import { applyPalette, baseStyle, basemapLayers, FONT, lineOffset, lineWidth, PALETTES, sky, spacingAt } from './style.ts';
import { bulletIcon } from './bullet.ts';
import { addBusLayers } from './busLayers.ts';
import { CARS, carOf } from './trainMesh.ts';

maplibregl.setWorkerUrl(workerUrl);
maplibregl.addProtocol('pmtiles', new Protocol().tile);

type RGBA = [number, number, number, number];
const rgb = (hex: string, a = 255): RGBA => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
};

interface Item {
  id: string; routeId: string; label: string; position: [number, number, number]; bearing: number;
  color: RGBA; text: RGBA; cls: string;
}

// a soft key light and a cool fill so train bodies read as solids at any bearing
const lighting = new LightingEffect({
  ambient: new AmbientLight({ color: [255, 255, 255], intensity: 1.15 }),
  key: new DirectionalLight({ color: [255, 244, 228], intensity: 1.5, direction: [-1, -2, -3] }),
  fill: new DirectionalLight({ color: [150, 185, 255], intensity: 0.7, direction: [2, 1, -1] }),
});

export const perf = { frames: 0, buildMs: 0, trains: 0, drawn: 0 };

const CAMERA: Record<Mode, { pitch: number; bearing: number } | null> = {
  city: { pitch: 55, bearing: -17 }, underground: { pitch: 62, bearing: -17 }, transit: { pitch: 0, bearing: 0 },
  '2d': { pitch: 0, bearing: 0 }, follow: null, cinematic: null,
};

const TOUR: { center: LngLat; zoom: number; pitch: number; bearing: number }[] = [
  { center: [-73.9857, 40.7549], zoom: 14.2, pitch: 62, bearing: 29 }, // Midtown
  { center: [-74.0089, 40.7095], zoom: 14, pitch: 58, bearing: -40 }, // Lower Manhattan
  { center: [-73.9812, 40.6872], zoom: 13.6, pitch: 55, bearing: 10 }, // Downtown Brooklyn
  { center: [-73.9045, 40.6789], zoom: 14, pitch: 60, bearing: 80 }, // Broadway Junction
  { center: [-73.9402, 40.7505], zoom: 14, pitch: 58, bearing: -60 }, // Queensboro Plaza
  { center: [-73.9262, 40.8279], zoom: 14, pitch: 55, bearing: -10 }, // South Bronx
  { center: [-73.96, 40.73], zoom: 11.2, pitch: 35, bearing: 0 }, // the city
];

export function createEngine(container: HTMLElement) {
  const initial = app.get();
  const map: MapLibre = new maplibregl.Map({
    container,
    style: baseStyle(PALETTES[initial.prefs.theme]),
    center: [-73.956, 40.738],
    zoom: window.innerWidth < 700 ? 10.6 : 11.6,
    pitch: CAMERA[initial.mode]?.pitch ?? 55,
    bearing: CAMERA[initial.mode]?.bearing ?? 0,
    maxPitch: 75,
    attributionControl: false,
    maxBounds: [[-74.6, 40.3], [-73.3, 41.15]],
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  const overlay = new MapboxOverlay({ interleaved: false, layers: [], effects: [lighting] });
  map.addControl(overlay);

  const motion = new MotionController();
  let framed = !!(initial.train || initial.station);
  let disposed = false;
  let loaded = false;
  let raf = 0;
  let layout: Layout | null = null;
  let layoutFor: Network | null = null;
  let levels: Map<string, [number, number, number][]> | null = null;
  let structure: ((p: LngLat) => Structure | null) | null = null;
  let undergroundPaths: { path: [number, number, number][]; color: RGBA; routes: string[] }[] = [];
  let tourTimer: ReturnType<typeof setTimeout> | undefined;
  let tourIndex = 0;
  let followReadyAt = 0;
  let linkedTrain = initial.train;
  let prev: App | null = null;
  let buses: ReturnType<typeof addBusLayers> | null = null;
  let tick = 0;
  let lastDensity = 0;

  const context = (s: App): FilterContext => ({
    stations: s.stations,
    disruptedRoutes: new Set((s.alerts?.alerts ?? []).filter((a) => a.activeNow && a.severity !== 'info').flatMap((a) => a.routeIds)),
  });

  const stationVisible = (st: Station, s: App, ctx: FilterContext) =>
    (!s.filters.borough || st.borough === s.filters.borough)
    && ((!s.filters.routes.length && !s.filters.disrupted) || st.routes.some((r) => routeVisible(r, s.filters, ctx)));

  function refreshStatic(s: App) {
    if (!loaded || !s.network) return;
    if (layoutFor !== s.network) {
      layoutFor = s.network;
      layout = layoutNetwork(s.network);
      levels = segmentLevels(s.network.segments, structure);
    }
    const ctx = context(s);
    const colorRoutes = new Map(s.network.routes.map((r) => [r.id, r.color]));
    const transit = s.mode === 'transit';
    const lines = layout!.lines.filter((l) => l.routes.some((r) => routeVisible(r, s.filters, ctx)));
    (map.getSource('routes') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: lines.map((l) => ({
        type: 'Feature', properties: { color: l.color, slot: l.slot },
        geometry: { type: 'LineString', coordinates: transit ? simplify(l.coords, 45) : l.coords },
      })),
    });
    const complexSize = new Map(s.network.complexes.map((c) => [c.id, c.stationIds.length]));
    (map.getSource('stations') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: s.network.stations.filter((st) => stationVisible(st, s, ctx)).map((st) => ({
        type: 'Feature', properties: { id: st.id, name: st.name, hub: (complexSize.get(st.complexId) ?? 1) > 1 || st.routes.length > 3 ? 1 : 0, selected: st.id === s.station ? 1 : 0 },
        geometry: { type: 'Point', coordinates: [st.lon, st.lat] },
      })),
    });
    undergroundPaths = [];
    const seen = new Set<string>();
    for (const [key, seg] of Object.entries(s.network.segments)) {
      const routes = seg.routes.filter((r) => routeVisible(r, s.filters, ctx));
      const pair = key.split('>').sort().join();
      if (!routes.length || seen.has(pair)) continue;
      seen.add(pair);
      undergroundPaths.push({ path: levels!.get(key)!, color: rgb(colorRoutes.get(routes[0]) ?? '#888888', 220), routes });
    }
  }

  function applyMode(s: App) {
    if (!loaded) return;
    const vis = (id: string, on: boolean) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    const under = s.mode === 'underground';
    const flat = s.mode === '2d' || s.mode === 'transit';
    vis('route-casing', !under);
    vis('route-lines', !under);
    vis('stations', !under);
    vis('station-labels', !under && s.prefs.labels);
    vis('building', !under && !flat && s.prefs.buildings);
    vis('road', s.mode !== 'transit');
    vis('density', s.density);
    const fade = under ? 0.3 : 1;
    for (const id of ['water', 'park', 'land']) map.getLayer(id) && map.setPaintProperty(id, 'fill-opacity', fade);
    map.getLayer('road') && map.setPaintProperty('road', 'line-opacity', under ? 0.25 : 1);
    map.setPaintProperty('route-lines', 'line-width', lineWidth(s.mode === 'transit' ? 1.25 : 1));
    if (s.mode === '2d') { map.dragRotate.disable(); map.touchZoomRotate.disableRotation(); map.touchPitch.disable(); }
    else { map.dragRotate.enable(); map.touchZoomRotate.enableRotation(); map.touchPitch.enable(); }
  }

  const stopTour = () => { clearTimeout(tourTimer); tourTimer = undefined; };
  function tourStep() {
    const w = TOUR[tourIndex++ % TOUR.length];
    map.easeTo({ ...w, duration: 11000, essential: false });
    tourTimer = setTimeout(tourStep, 11500);
  }
  const cancelTour = () => {
    if (app.get().mode === 'cinematic') { map.stop(); setMode(app.get().prefs.mode); }
  };
  const inputs = ['pointerdown', 'wheel', 'keydown', 'touchstart'] as const;
  for (const e of inputs) window.addEventListener(e, cancelTour, { capture: true, passive: true });

  function camera(s: App, was: App | null) {
    if (was && s.mode === was.mode) return;
    stopTour();
    const duration = s.prefs.reduceMotion ? 0 : 900;
    if (s.mode === 'cinematic') {
      if (s.prefs.reduceMotion) return;
      tourIndex = 0;
      tourStep();
    } else if (s.mode === 'follow') {
      followReadyAt = performance.now() + duration + 50;
      const t = s.train ? motion.get(s.train, serverNow()) : null;
      if (t) map.easeTo({ center: t.position, zoom: 15.2, pitch: 58, duration });
    // leaving follow or the tour keeps the current view, except in the flat modes, which must be level
    } else if (was && ((was.mode !== 'follow' && was.mode !== 'cinematic') || CAMERA[s.mode]!.pitch === 0)) {
      map.easeTo({ ...CAMERA[s.mode]!, duration });
    }
  }
  map.on('dragstart', () => { if (app.get().mode === 'follow') setMode(app.get().prefs.mode); });

  /** Where a live train is drawn: on its own line, just right of the centre of travel. */
  function place(t: Shown, s: App, mpp: number, zoom: number): [number, number, number] {
    let p = t.position;
    let z = 0;
    if (t.geometry && t.d !== null && layout) {
      const i = segmentAt(t.geometry, t.d);
      const info = layout.segments[t.geometry.keys[i]];
      const color = routeColor.get(t.train.routeId);
      const slot = (color && info?.slot[color]) || 0;
      // slots are defined relative to the canonical direction of the segment
      const side = info?.reversed ? -1 : 1;
      p = offsetRight(p, t.bearing, (slot * side * spacingAt(zoom) + spacingAt(zoom) * 0.35) * mpp);
    }
    if (s.mode === 'underground') z = LEVEL[structure?.(t.position) ?? 'underground'];
    return [p[0], p[1], z];
  }
  let routeColor = new Map<string, string>();
  let routeMeta = new Map<string, { color: RGBA; text: RGBA; label: string }>();

  function frame() {
    raf = requestAnimationFrame(frame);
    const s = app.get();
    if (!loaded || !s.network) return;
    const zoom = map.getZoom();
    const center = map.getCenter();
    const mpp = (78271.517 * Math.cos((center.lat * Math.PI) / 180)) / 2 ** zoom;
    // far out, motion is sub-pixel: redraw less often
    const changed = s !== prev;
    if (!changed && zoom < 12.5 && tick++ % 4) return;
    const started = performance.now();
    apply(s);
    const now = serverNow();
    const ctx = context(s);

    if (s.mode === 'follow' && s.snapshot && performance.now() > followReadyAt) {
      const t = s.train ? motion.get(s.train, now) : null;
      // the followed train left the feed: hand the camera back
      if (!t) setMode(s.prefs.mode);
      else map.jumpTo({ center: place(t, s, mpp, zoom).slice(0, 2) as LngLat, ...(zoom < 13.5 ? { zoom: 15.2, pitch: 58 } : {}) });
    }
    // a shared link to a train: move to it once it can be placed
    if (linkedTrain && s.snapshot) {
      const t = motion.get(linkedTrain, now);
      if (t && s.mode !== 'follow') map.jumpTo({ center: t.position, zoom: 14.5 });
      linkedTrain = null;
    }

    const b = map.getBounds();
    const padX = (b.getEast() - b.getWest()) * 0.2 + 0.004, padY = (b.getNorth() - b.getSouth()) * 0.2 + 0.004;
    const inView = (p: LngLat) => p[0] > b.getWest() - padX && p[0] < b.getEast() + padX && p[1] > b.getSouth() - padY && p[1] < b.getNorth() + padY;
    const meta = (routeId: string) => routeMeta.get(routeId) ?? { color: [136, 136, 136, 255] as RGBA, text: [255, 255, 255, 255] as RGBA, label: routeId };

    const items: Item[] = [];
    if (s.history) {
      for (const h of historyAt(s.history.data.frames, s.history.t)) {
        if (h.classification === 'unknown' || !routeVisible(h.routeId, s.filters, ctx) || !inView([h.lon, h.lat])) continue;
        const m = meta(h.routeId);
        items.push({ id: h.id, routeId: h.routeId, label: m.label, position: [h.lon, h.lat, 0], bearing: 0, color: m.color, text: m.text, cls: h.classification === 'schedule' ? 'schedule' : 'history' });
      }
    } else {
      for (const t of motion.frame(now)) {
        const tr = t.train;
        const selected = tr.id === s.train;
        const cls = classAt(tr, now);
        if (!selected) {
          if (cls === 'schedule' && !s.prefs.showSchedule) continue;
          if (cls === 'stale' && !s.prefs.showStale) continue;
          if (!trainVisible(tr, s.filters, ctx)) continue;
        }
        if (!inView(t.position)) continue;
        const m = meta(tr.routeId);
        items.push({
          id: tr.id, routeId: tr.routeId, label: m.label, position: place(t, s, mpp, zoom), bearing: t.bearing,
          color: cls === 'stale' ? [92, 98, 112, 200] : m.color, text: cls === 'stale' ? [255, 255, 255, 255] : m.text, cls,
        });
      }
    }

    const solid = items.filter((i) => i.cls !== 'schedule');
    const hollow = items.filter((i) => i.cls === 'schedule');
    const marked = items.filter((i) => i.cls === 'reported' || i.cls === 'history');
    const selected = items.filter((i) => i.id === s.train);
    const stale = items.filter((i) => i.cls === 'stale');
    // recorded history has no heading, so it is drawn as dots
    const meshes = zoom >= 12.2 && !s.history;
    const length = Math.max(45, mpp * Math.min(48, 12 + (zoom - 11) * 9));
    const flat = s.mode === '2d' || s.mode === 'transit';
    const top = (i: Item): [number, number, number] => [i.position[0], i.position[1], i.position[2] + (meshes && !flat ? length * 0.3 : 0)];
    const dot = Math.max(3, Math.min(6, (zoom - 8) * 1.5));
    const under = s.mode === 'underground';
    const visibleStations = under ? s.network.stations.filter((st) => stationVisible(st, s, ctx) && inView([st.lon, st.lat])) : [];
    const stationZ = (st: Station) => LEVEL[structure?.([st.lon, st.lat]) ?? 'underground'];

    overlay.setProps({
      getCursor: ({ isHovering }) => (isHovering ? 'pointer' : 'grab'),
      layers: [
        under && new PathLayer<(typeof undergroundPaths)[number]>({
          id: 'u-glow', data: undergroundPaths, getPath: (d) => d.path, getColor: (d) => [d.color[0], d.color[1], d.color[2], 45],
          getWidth: 13, widthUnits: 'pixels', jointRounded: true, capRounded: true, visible: zoom >= 12,
        }),
        under && new PathLayer<(typeof undergroundPaths)[number]>({
          id: 'u-paths', data: undergroundPaths, getPath: (d) => d.path, getColor: (d) => d.color,
          getWidth: 4, widthUnits: 'pixels', jointRounded: true,
        }),
        under && new LineLayer<Station>({
          id: 'u-drops', data: visibleStations.filter((st) => stationZ(st) !== 0),
          getSourcePosition: (st) => [st.lon, st.lat, 0], getTargetPosition: (st) => [st.lon, st.lat, stationZ(st)],
          getColor: [150, 170, 200, 90], getWidth: 1,
        }),
        under && new ScatterplotLayer<Station>({
          id: 'u-stations', data: visibleStations, pickable: true, getPosition: (st) => [st.lon, st.lat, stationZ(st)],
          radiusUnits: 'pixels', getRadius: (st) => (st.id === s.station ? 8 : zoom < 11.5 ? 1.4 : 3.5), getFillColor: [244, 247, 252, 255],
          stroked: zoom >= 11.5, getLineColor: [11, 15, 23, 255], lineWidthUnits: 'pixels', getLineWidth: 1,
          updateTriggers: { getRadius: [s.station, zoom < 11.5] },
        }),
        new ScatterplotLayer<Item>({
          id: 'selected', data: selected, getPosition: (i) => i.position, radiusUnits: 'pixels', getRadius: 22,
          getFillColor: [64, 156, 255, 70], stroked: true, getLineColor: [64, 156, 255, 255], lineWidthUnits: 'pixels', getLineWidth: 2,
        }),
        new ScatterplotLayer<Item>({
          id: 'reported-ring', data: marked, getPosition: (i) => i.position, radiusUnits: 'pixels', getRadius: meshes ? 13 : dot + 2.5,
          filled: false, stroked: true, lineWidthUnits: 'pixels', getLineWidth: 1.5,
          getLineColor: s.history ? [255, 190, 60, 255] : [255, 255, 255, 230],
        }),
        new ScatterplotLayer<Item>({
          id: 'stale-ring', data: stale, getPosition: (i) => i.position, radiusUnits: 'pixels', getRadius: meshes ? 13 : dot + 2.5,
          filled: false, stroked: true, lineWidthUnits: 'pixels', getLineWidth: 1.5, getLineColor: [255, 176, 32, 255],
        }),
        ...(meshes
          ? (['a', 'b'] as const).flatMap((division) => {
              const data = solid.filter((i) => carOf(i.routeId) === division);
              return (['body', 'signs'] as const).map((part) => new SimpleMeshLayer<Item>({
                id: `trains-${division}-${part}`, data, mesh: CARS[division][part] as never, pickable: true, sizeScale: length,
                getPosition: (i) => i.position, getOrientation: (i) => [0, -i.bearing, 0],
                // the body keeps its own steel colours (dimmed when stale); the signs take the line colour
                getColor: (i) => (part === 'signs' ? i.color : i.cls === 'stale' ? [120, 124, 136] : [255, 255, 255]),
                getScale: flat ? [1, 1, 0.05] : [1, 1, 1],
                material: { ambient: 0.62, diffuse: 0.55, shininess: 80, specularColor: [140, 150, 170] },
              }));
            })
          : [new ScatterplotLayer<Item>({
              id: 'trains-dots', data: solid, pickable: true, getPosition: (i) => i.position, radiusUnits: 'pixels', getRadius: dot,
              getFillColor: (i) => i.color, stroked: true, getLineColor: [255, 255, 255, 200], lineWidthUnits: 'pixels', getLineWidth: 0.8,
            })]),
        new ScatterplotLayer<Item>({
          id: 'trains-schedule', data: hollow, pickable: true, getPosition: (i) => i.position, radiusUnits: 'pixels',
          getRadius: meshes ? 8 : dot, filled: true, getFillColor: [0, 0, 0, 1], stroked: true, getLineColor: (i) => i.color,
          lineWidthUnits: 'pixels', getLineWidth: 2,
        }),
        // round route bullets above the cars, as on the trains and station signs
        meshes && new IconLayer<Item>({
          id: 'train-bullets', data: solid, pickable: true, getPosition: top,
          getIcon: (i) => bulletIcon(i.label, i.color, i.text), getSize: zoom >= 13.4 ? 19 : 14, getPixelOffset: [0, -16],
          parameters: { depthCompare: 'always' },
        }),
        // zoomed out, the amber ring is enough; a badge per train would bury the map
        meshes && new TextLayer<Item>({
          id: 'stale-badge', data: stale, getPosition: top, getText: () => '!', getSize: 12, getPixelOffset: [12, -26],
          getColor: [0, 0, 0, 255], fontWeight: 700, fontFamily: 'Arial, sans-serif',
          background: true, getBackgroundColor: [255, 176, 32, 255], backgroundPadding: [4, 1],
          parameters: { depthCompare: 'always' },
        }),
        under && zoom >= 13.8 && new TextLayer<Station>({
          id: 'u-labels', data: visibleStations, getPosition: (st) => [st.lon, st.lat, stationZ(st)], getText: (st) => st.name,
          getSize: 11, getPixelOffset: [0, 14], getColor: s.prefs.theme === 'dark' ? [230, 236, 247, 255] : [20, 30, 50, 255],
          characterSet: 'auto', parameters: { depthCompare: 'always' },
        }),
      ],
    });

    if (s.density && started - lastDensity > 2000) {
      lastDensity = started;
      (map.getSource('density') as GeoJSONSource).setData({
        type: 'FeatureCollection',
        // during playback the layer shows the recorded positions, never live ones
        features: (s.history ? items.map((i) => [i.position[0], i.position[1]]) : motion.frame(now)
          .filter((t) => t.train.classification !== 'schedule' && trainVisible(t.train, s.filters, ctx))
          .map((t) => t.position))
          .map((coordinates) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates } })),
      });
    }
    perf.frames++;
    perf.drawn = items.length;
    perf.trains = s.snapshot?.trains.length ?? 0;
    perf.buildMs = perf.buildMs * 0.95 + (performance.now() - started) * 0.05;
  }

  /** Opens on the whole subway (Staten Island aside, which would shrink everything else), sized to the screen. */
  function frameSystem(s: App) {
    framed = true;
    const stations = s.network!.stations.filter((st) => st.borough !== 'Staten Island');
    if (!stations.length || s.mode === 'follow' || s.mode === 'cinematic') return;
    const phone = window.innerWidth < 768;
    const flat = s.mode === '2d' || s.mode === 'transit';
    // turned so Manhattan stands upright on tall screens
    const bearing = flat ? 0 : phone ? 29 : CAMERA[s.mode]!.bearing;
    const pad = phone ? { top: 70, bottom: 110, left: 12, right: 12 } : { top: 90, bottom: 60, left: 110, right: 30 };
    // fit in screen axes: a rotated view of a lon/lat box would leave large empty margins
    const cos = Math.cos((bearing * Math.PI) / 180), sin = Math.sin((bearing * Math.PI) / 180);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const st of stations) {
      const m = maplibregl.MercatorCoordinate.fromLngLat([st.lon, st.lat]);
      const u = m.x * cos + m.y * sin, v = m.y * cos - m.x * sin; // right and down on screen
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const { clientWidth: w, clientHeight: h } = container;
    const scale = Math.min((w - pad.left - pad.right) / (u1 - u0), (h - pad.top - pad.bottom) / (v1 - v0));
    if (!(scale > 0)) return;
    const u = (u0 + u1) / 2 - (pad.left - pad.right) / 2 / scale;
    const v = (v0 + v1) / 2 - (pad.top - pad.bottom) / 2 / scale;
    const center = new maplibregl.MercatorCoordinate(u * cos - v * sin, u * sin + v * cos).toLngLat();
    map.jumpTo({ center, zoom: Math.log2(scale / 512), bearing, pitch: flat ? 0 : phone ? 25 : 35 });
  }

  /** React to state changes. */
  function apply(s: App) {
    const was = prev;
    if (s === was) return;
    prev = s;
    if (s.network !== was?.network && s.network) {
      routeColor = new Map(s.network.routes.map((r) => [r.id, r.color.toUpperCase()]));
      routeMeta = new Map(s.network.routes.map((r) => [r.id, { color: rgb(r.color), text: rgb(r.textColor), label: r.shortName }]));
    }
    if (s.network !== was?.network || s.filters !== was?.filters || s.station !== was?.station || (s.mode === 'transit') !== (was?.mode === 'transit') || (s.filters.disrupted && s.alerts !== was?.alerts)) refreshStatic(s);
    if (s.mode !== was?.mode || s.prefs !== was?.prefs || s.density !== was?.density) applyMode(s);
    if (s.prefs.theme !== was?.prefs.theme) applyPalette(map, PALETTES[s.prefs.theme]);
    if (s.snapshot && (s.snapshot !== was?.snapshot || s.network !== was?.network)) motion.update(s.snapshot.trains, s.network!.segments, serverNow());
    camera(s, was);
    if (!framed && s.network) frameSystem(s);
    if (s.focus && s.focus !== was?.focus) {
      const mobile = window.innerWidth < 768;
      const opts = { center: [s.focus.lon, s.focus.lat] as LngLat, zoom: s.focus.zoom, offset: (mobile ? [0, -window.innerHeight * 0.2] : [-60, 0]) as [number, number] };
      map.easeTo({ ...opts, duration: s.prefs.reduceMotion ? 0 : 1100 });
    }
  }

  map.on('error', (e) => console.error('map error:', e.error?.message ?? e.error, (e as { sourceId?: string }).sourceId ?? ''));
  map.on('click', (e) => {
    if (buses?.click(e.point, e.lngLat)) return;
    const hit = overlay.pickObject({ x: e.point.x, y: e.point.y, radius: 10 });
    if (hit?.object) {
      if (hit.layer?.id === 'u-stations') return selectStation((hit.object as Station).id, false);
      if (!app.get().history) return selectTrain((hit.object as Item).id);
    }
    if (map.getLayer('stations')) {
      const f = map.queryRenderedFeatures([[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]], { layers: ['stations'] })[0];
      if (f) return selectStation(String(f.properties.id), false);
    }
    selectStation(null);
  });

  // null when the server cannot be asked (offline): the files may still be in the service worker cache
  const installed: Promise<BasemapInfo | null> = fetch('/api/basemap')
    .then((r) => (r.ok ? (r.json() as Promise<BasemapInfo>) : null))
    .catch(() => null);

  async function addBasemap() {
    let available = false;
    try {
      if ((await installed)?.tiles !== false) {
        const r = await fetch('/basemap/nyc.pmtiles', { headers: { Range: 'bytes=0-6' } });
        if (r.status === 206) available = (await r.text()) === 'PMTiles';
        else await r.body?.cancel();
      }
    } catch { /* absent */ }
    if (disposed) return;
    app.set({ basemap: available });
    if (!available) return;
    map.addSource('base', { type: 'vector', url: `pmtiles://${location.origin}/basemap/nyc.pmtiles` });
    for (const layer of basemapLayers(PALETTES[app.get().prefs.theme])) map.addLayer(layer, 'density');
    applyMode(app.get());
  }

  async function addStructure() {
    try {
      if ((await installed)?.rail === false) return;
      const r = await fetch('/basemap/rail-structure.geojson');
      if (!r.ok) return;
      const geo = await r.json();
      structure = structureIndex(geo.features);
      layoutFor = null;
      if (!disposed) refreshStatic(app.get());
    } catch { /* absent or not JSON */ }
  }

  map.on('load', () => {
    const p = PALETTES[app.get().prefs.theme];
    const empty = { type: 'FeatureCollection' as const, features: [] };
    map.addSource('routes', { type: 'geojson', data: empty });
    map.addSource('stations', { type: 'geojson', data: empty });
    map.addSource('density', { type: 'geojson', data: empty });
    map.addLayer({ id: 'density', type: 'heatmap', source: 'density', layout: { visibility: 'none' }, paint: { 'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 9, 14, 15, 60], 'heatmap-opacity': 0.75 } });
    const round = { 'line-join': 'round' as const, 'line-cap': 'round' as const };
    map.addLayer({ id: 'route-casing', type: 'line', source: 'routes', layout: round, paint: { 'line-color': '#000000', 'line-opacity': 0.35, 'line-width': lineWidth(1.6), 'line-offset': lineOffset } });
    map.addLayer({ id: 'route-lines', type: 'line', source: 'routes', layout: round, paint: { 'line-color': ['get', 'color'], 'line-width': lineWidth(1), 'line-offset': lineOffset } });
    map.addLayer({
      id: 'stations', type: 'circle', source: 'stations',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, ['case', ['==', ['get', 'selected'], 1], 5, 1.2], 13, ['case', ['==', ['get', 'selected'], 1], 9, ['==', ['get', 'hub'], 1], 5, 3.5], 16, ['case', ['==', ['get', 'selected'], 1], 13, ['==', ['get', 'hub'], 1], 9, 7]],
        'circle-color': p.stationFill, 'circle-stroke-color': p.stationRing, 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 14, 2],
        // far out only interchanges are drawn; every station is still tappable
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 11, ['case', ['any', ['==', ['get', 'selected'], 1], ['==', ['get', 'hub'], 1]], 0.9, 0], 12.3, 1],
        'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 11, ['case', ['any', ['==', ['get', 'selected'], 1], ['==', ['get', 'hub'], 1]], 0.9, 0], 12.3, 1],
      },
    });
    map.addLayer({
      id: 'station-labels', type: 'symbol', source: 'stations', minzoom: 12.8,
      layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11.5, 'text-offset': [0, 1], 'text-anchor': 'top', 'symbol-sort-key': ['-', 1, ['get', 'hub']] },
      paint: { 'text-color': p.label, 'text-halo-color': p.halo, 'text-halo-width': 1.4 },
    });
    map.setSky(sky(p));
    buses = addBusLayers(map);
    loaded = true;
    prev = null;
    void addBasemap();
    void addStructure();
  });

  raf = requestAnimationFrame(frame);
  if (import.meta.env.DEV || debug) {
    Object.assign(window, {
      __ntl: {
        map, perf, app,
        trainScreen: (id: string) => {
          const t = motion.get(id, serverNow());
          if (!t) return null;
          const zoom = map.getZoom();
          const p = place(t, app.get(), (78271.517 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / 2 ** zoom, zoom);
          return map.project([p[0], p[1]]);
        },
      },
    });
  }

  return {
    dispose() {
      disposed = true;
      buses?.dispose();
      cancelAnimationFrame(raf);
      stopTour();
      for (const e of inputs) window.removeEventListener(e, cancelTour, { capture: true });
      map.remove();
    },
  };
}
