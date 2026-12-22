# Phase 1 research report (2026-12-22)

## Verified by fetching
- `rrgtfsfeeds.s3.amazonaws.com` serves regular (5.6 MB) and supplemented (19 MB) subway GTFS.
  Feed version `20261028-fall-2026-pick-with-long-term-supplements`, valid 2026-11-01 to 2027-05-15.
- 29 route ids (including 6X, 7X, FX, GS, FS, H, SI), 496 parent stations.
- Regular GTFS: 20,310 trips, all with shapes. Supplemented: 75,525 trips, 6,304 without a shape id,
  so geometry is built from station-to-station segments shared between trips.
- Those segments total 1,154; 6 rare pairs have no shape geometry and are drawn straight.
- Static trip ids end in `<origin time>_<route>..<direction><variant>`, the key used to match real-time trips.
- Overture Maps releases are readable from its public S3 bucket (see tools/geodata).

## Not verifiable from the build environment
`api-endpoint.mta.info`, `api.mta.info`, `www.mta.info`, `data.ny.gov` and NYC Open Data were blocked
by the environment's network policy. Therefore the real-time feed contents, update cadence, NYCT
extension fields, alert and equipment JSON shapes, station metadata columns and MTA terms of use come
from prior published documentation, not from observation. The list to check once access exists:

1. Every feed decodes; header timestamps advance; observed cadence.
2. `is_assigned`, direction and track extensions populate.
3. Share of trips with a vehicle entity and status; whether any carry coordinates.
4. Real trip ids match the timetable (report the match rate), including SIR.
5. Alerts and equipment JSON parse; station name matching rate for outages.
6. Station dataset column names (`gtfs_stop_id`, `ada`, `ada_notes`, `borough`).

## Choices
TypeScript end to end, Fastify, SSE, SQLite, React + MapLibre + deck.gl, Overture basemap.
Rationale in ARCHITECTURE.md.
