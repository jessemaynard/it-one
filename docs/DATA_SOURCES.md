# Data source registry

Status column: **verified** = fetched and inspected while building (2026-12-22); **unverified** = implemented
from published specifications, not yet exercised against the live endpoint.

| Source | URL | Coverage | Update | Status | If unavailable |
|---|---|---|---|---|---|
| Subway static GTFS (regular) | https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip | routes, stops, shapes, timetable, transfers | a few times a year | verified | keep last download |
| Subway static GTFS (supplemented) | https://rrgtfsfeeds.s3.amazonaws.com/gtfs_supplemented.zip | adds planned service changes | about hourly | verified | keep last download |
| GTFS-RT trips: 1–7 & 42 St S | https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fgtfs | trip updates, vehicle status | ~15–30 s | unverified | stale after 90 s, removed after 10 min |
| GTFS-RT A C E | …/nyct%2Fgtfs-ace | | | unverified | same |
| GTFS-RT B D F M | …/nyct%2Fgtfs-bdfm | | | unverified | same |
| GTFS-RT G | …/nyct%2Fgtfs-g | | | unverified | same |
| GTFS-RT J Z | …/nyct%2Fgtfs-jz | | | unverified | same |
| GTFS-RT L | …/nyct%2Fgtfs-l | | | unverified | same |
| GTFS-RT N Q R W | …/nyct%2Fgtfs-nqrw | | | unverified | same |
| GTFS-RT Staten Island Railway | …/nyct%2Fgtfs-si | | | unverified | same |
| Service alerts | …/camsys%2Fsubway-alerts.json | Mercury alerts | on change | unverified | last alerts kept, feed marked |
| Elevator/escalator outages | …/nyct%2Fnyct_ene.json | current outages | minutes | unverified | last list kept, feed marked |
| Station metadata (ADA) | https://data.ny.gov/resource/39hk-dx4f.json | accessibility, borough | occasional | unverified | accessibility shown "not available" |
| Basemap | Overture Maps, s3://overturemaps-us-west-2 | buildings, roads, water, parks, rail | monthly | see tools/geodata/README.md | map works without it |

## Protobuf schema
`apps/server/proto/` contains the subset of GTFS-Realtime used here plus the NYCT extensions
(train assignment, direction, tracks), transcribed from the published specifications.
Verify with live data before relying on the extension fields.

## What the NYCT feeds do and do not provide
Per the MTA's published feed documentation (to be confirmed live): trip updates with predicted
arrival/departure per remaining station; a vehicle entity with status, station and last-movement
time; **no latitude/longitude, speed, occupancy or car type**. This app therefore never shows them.

## Terms and attribution
MTA data is subject to the MTA's developer terms (https://api.mta.info/) — review them before any
public deployment (not readable from the build environment). The UI credits "Data: MTA" and does
not use MTA logos. GTFS route colours are used for navigation clarity.
