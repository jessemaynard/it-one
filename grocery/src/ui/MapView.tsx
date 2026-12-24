import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { Store } from '../core/types';

maplibregl.setWorkerUrl(workerUrl);

export default function MapView({ stores, home, withDeals, dark, onSelect }: {
  stores: Store[]; home: { lat: number; lon: number }; withDeals: Set<string>; dark: boolean; onSelect: (id: string) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const select = useRef(onSelect);
  select.current = onSelect;

  const geo = () => ({
    type: 'FeatureCollection' as const,
    features: stores.map((s) => ({
      type: 'Feature' as const,
      properties: { id: s.id, deals: withDeals.has(s.id) },
      geometry: { type: 'Point' as const, coordinates: [s.lon, s.lat] },
    })),
  });
  const data = useRef(geo);
  data.current = geo;

  useEffect(() => {
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: el.current!,
        style: `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'liberty'}`,
        center: [home.lon, home.lat],
        zoom: 12.5,
      });
    } catch { return; } // no WebGL: the list below the map still works
    map.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }));
    new maplibregl.Marker({ color: '#c2410c' }).setLngLat([home.lon, home.lat]).addTo(m);
    m.on('load', () => {
      m.addSource('stores', { type: 'geojson', data: data.current() });
      m.addLayer({
        id: 'stores', type: 'circle', source: 'stores',
        paint: {
          'circle-radius': 9, 'circle-stroke-width': 2, 'circle-stroke-color': '#fff',
          'circle-color': ['case', ['get', 'deals'], '#e8a317', '#0f6b4f'],
        },
      });
      m.on('click', 'stores', (e) => { const id = e.features?.[0]?.properties?.id; if (id) select.current(String(id)); });
    });
    return () => { m.remove(); map.current = null; };
  }, [dark, home.lat, home.lon]);

  useEffect(() => { (map.current?.getSource('stores') as maplibregl.GeoJSONSource | undefined)?.setData(geo()); }, [stores, withDeals]);

  return <div ref={el} className="map" />;
}
