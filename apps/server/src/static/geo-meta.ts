import fs from 'node:fs';
import path from 'node:path';
import { distance, type Borough, type LngLat, type Network } from '@ntl/shared';

type Ring = LngLat[];
function inRing(p: LngLat, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const inPolygon = (p: LngLat, rings: Ring[]) => rings.length > 0 && inRing(p, rings[0]) && !rings.slice(1).some((h) => inRing(p, h));

const read = (f: string) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);

/** Fill borough, neighborhood and accessibility from optional downloaded datasets. Missing data stays null. */
export function enrichStations(network: Network, dataDir: string): void {
  const boroughs = read(path.join(dataDir, 'geo/boroughs.geojson'));
  const hoods = read(path.join(dataDir, 'geo/neighborhoods.geojson'));
  const rows: Record<string, string>[] | null = read(path.join(dataDir, 'static/stations-mta.json'));
  const mta = new Map((rows ?? []).map((r) => [r.gtfs_stop_id, r]));
  const boroughCode: Record<string, Borough> = { M: 'Manhattan', Bk: 'Brooklyn', Q: 'Queens', Bx: 'Bronx', SI: 'Staten Island' };

  for (const s of network.stations) {
    const p: LngLat = [s.lon, s.lat];
    for (const f of boroughs?.features ?? []) {
      const polys: Ring[][] = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      if (polys.some((rings) => inPolygon(p, rings))) { s.borough = f.properties.name; break; }
    }
    if (!s.borough) {
      // waterfront stations can fall just outside the land polygon: nearest boundary within 500 m
      let near = 500;
      for (const f of boroughs?.features ?? []) {
        const polys: Ring[][] = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
        for (const rings of polys) for (const v of rings[0]) {
          const d = distance(p, v);
          if (d < near) { near = d; s.borough = f.properties.name; }
        }
      }
    }
    let best = 1500;
    for (const f of hoods?.features ?? []) {
      const d = distance(p, f.geometry.coordinates);
      if (d < best) { best = d; s.neighborhood = f.properties.name; }
    }
    const r = mta.get(s.id);
    if (r) {
      s.borough = boroughCode[r.borough] ?? s.borough;
      s.ada = r.ada === '1' ? 'full' : r.ada === '2' ? 'partial' : r.ada === '0' ? 'none' : null;
      s.adaNotes = r.ada_notes || null;
    }
  }
}
