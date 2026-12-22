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

## Live checks (added after network access was allowed)
Run with `npx tsx apps/server/bench/validate-live.ts`.
1. All 8 trip feeds, the alerts feed and the equipment feed responded and decoded.
2. NYCT assignment, direction and track extensions populate.
3. Most assigned trips have a vehicle entity; none had coordinates.
4. Timetable match after fixing SIR ids: 123456-7-S 172/175, ACE 85/87, BDFM 76/92, G 18/18, JZ 21/21,
   L 24/24, NQRW 72/74, SIR 7/7.
5. Alerts: 156 parsed, 8 active. Outages: 25 current, 25 matched to stations.
6. Station dataset: 496 rows with `gtfs_stop_id`, `borough`, `ada` (0/1/2), `ada_notes` ("NaN" = none).
Observed values will differ at other times of day.

## Choices
TypeScript end to end, Fastify, SSE, SQLite, React + MapLibre + deck.gl, Overture basemap.
Rationale in ARCHITECTURE.md.
