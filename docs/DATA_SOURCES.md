# Data source registry

Status column: **verified** = fetched and inspected while building (2026-12-22); **unverified** = implemented
from published specifications, not yet exercised.

| Source | URL | Coverage | Update | Status | If unavailable |
|---|---|---|---|---|---|
| Subway static GTFS (regular) | https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip | routes, stops, shapes, timetable, transfers | a few times a year | verified | keep last download |
| Subway static GTFS (supplemented) | https://rrgtfsfeeds.s3.amazonaws.com/gtfs_supplemented.zip | adds planned service changes | about hourly | verified | keep last download |
| GTFS-RT trips: 1–7 & 42 St S | https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fgtfs | trip updates, vehicle status | ~15–30 s | verified | stale after 90 s, removed after 10 min |
| GTFS-RT A C E | …/nyct%2Fgtfs-ace | | | verified | same |
| GTFS-RT B D F M | …/nyct%2Fgtfs-bdfm | | | verified | same |
| GTFS-RT G | …/nyct%2Fgtfs-g | | | verified | same |
| GTFS-RT J Z | …/nyct%2Fgtfs-jz | | | verified | same |
| GTFS-RT L | …/nyct%2Fgtfs-l | | | verified | same |
| GTFS-RT N Q R W | …/nyct%2Fgtfs-nqrw | | | verified | same |
| GTFS-RT Staten Island Railway | …/nyct%2Fgtfs-si | | | verified | same |
| Service alerts | …/camsys%2Fsubway-alerts.json | Mercury alerts | on change | verified | last alerts kept, feed marked |
| Elevator/escalator outages | …/nyct%2Fnyct_ene.json | current outages | minutes | verified | last list kept, feed marked |
| Station metadata (ADA) | https://data.ny.gov/resource/39hk-dx4f.json | accessibility, borough | occasional | verified | accessibility shown "not available" |
| Basemap | Overture Maps, s3://overturemaps-us-west-2 | buildings, roads, water, parks, rail | monthly | see tools/geodata/README.md | map works without it |

## Protobuf schema
`apps/server/proto/` contains the subset of GTFS-Realtime used here plus the NYCT extensions
(train assignment, direction, tracks), transcribed from the published specifications.
The train assignment, direction and track fields decoded from the live feeds (NYCT version 1.0).

## What the NYCT feeds provide (observed 2026-12-21)
Trip updates with predicted arrival/departure per remaining station, assignment flag, direction and (except
some A C E and B D F M trips) tracks; vehicle entities with station, status and last-movement time.
**No latitude/longitude, speed, occupancy or car type** was present, so the app never shows them.

## Terms and attribution
[MTA data feed terms](https://www.mta.info/developers/terms-and-conditions) (updated 2024-03-13, read
2026-12-21). How the app follows them:
- users fetch from **your** server, never from the MTA's (required);
- no claim of MTA licence or endorsement, and no claim that data is accurate, complete or timely;
- a "may not be real time" notice once data lags more than 60 s (required);
- "Data: MTA" credit; no MTA logos, maps or symbols (those need a licence).
The MTA publishes [licensing requirements](https://www.mta.info/doing-business-with-us/licensing-program);
read them before distributing the app publicly.

## Brooklyn buses and station exits

| Data | Source | Key | Used for |
|---|---|---|---|
| Bus timetable | `rrgtfsfeeds.s3.amazonaws.com/gtfs_b.zip` (B6, B82, B82+ only; B6 Limited is told apart by headsign) | none | routes, stops, scheduled times |
| Bus positions and predictions | `gtfsrt.prod.obanyc.com` (GTFS-Realtime) | free MTA Bus Time key, `MTA_BUS_KEY` | live buses; off without a key. Tested with fixtures only, not yet against the real feed |
| Station entrances and exits | data.ny.gov `i9wp-a4ja` | none | front/middle/back-of-train estimate |
