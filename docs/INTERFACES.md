# Shared interfaces (owner: architect)

Types: `packages/shared/src/contracts.ts`. Shared math: `geo.ts`, `motion.ts`. Change them only through the architect.

## HTTP (server listens on :8787; Vite dev server proxies `/api` and `/basemap`)
| Route | Response |
|---|---|
| `GET /api/health` | `{ ok, source, feeds: FeedStatus[] }` |
| `GET /api/network` | `Network` |
| `GET /api/stream` | SSE, event `snapshot`, data `Snapshot` (sent on connect, then on every ingest) |
| `GET /api/snapshot` | `Snapshot` |
| `GET /api/trains/:id` | `TrainDetail` (URL-encode the id); 404 if gone |
| `GET /api/stations/:id/arrivals` | `StationArrivals` |
| `GET /api/alerts` | `AlertsResponse` |
| `GET /api/outages` | `OutagesResponse` |
| `GET /api/overview` | `Overview` |
| `GET /api/history?minutes=60` | `HistoryResponse` |
| `GET /api/accuracy` | `AccuracyResponse` |
| `GET /api/plan?from=&to=` | `PlanResponse` |
| `GET /api/basemap` | `BasemapInfo` (which optional map files exist) |
| `GET /basemap/*` | files from `data/basemap/` (range requests supported) |

In production the server also serves `apps/web/dist` with SPA fallback to `index.html`.

## Basemap artefacts (owner: geospatial workstream, `tools/geodata/`)
- `data/basemap/nyc.pmtiles` — vector tiles. Source layers:
  - `water` (polygons), `park` (polygons), `road` (lines; `class`, `is_bridge`, `is_tunnel`),
    `building` (polygons; `height`, `min_height` in metres; `height_known` boolean), `land` optional.
- `data/basemap/rail-structure.geojson` — subway/SIR track lines with `structure`: `underground` | `elevated` | `at_grade` (from source tags only).
- `data/geo/boroughs.geojson` — polygons with `name` in the `Borough` union.
- `data/geo/neighborhoods.geojson` — points with `name`.
- `data/basemap/meta.json` — `{ source, release, license, attribution, builtAt }`.

The web app must work (routes, stations, trains) when the basemap files are absent.

## Station data (server)
`borough`/`neighborhood` come from `data/geo/*`; `ada` from the MTA station dataset (`data.ny.gov` 39hk-dx4f) when downloaded, else `null` ("unknown" in UI).
