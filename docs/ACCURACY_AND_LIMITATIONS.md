# Data accuracy and limitations

## Verification status
| Area | Verified how |
|---|---|
| Stations, routes, track geometry, timetable | real MTA static GTFS |
| Position engine, ingestion, API, UI | automated tests and synthetic feeds built from the timetable |
| Live MTA trip, alert, equipment feeds; station metadata | **not verified** (blocked network) |
| Accuracy of estimated positions against reality | **not measured** |

## What a train marker means
The NYCT subway feeds are not expected to contain coordinates. A marker is an inference from "which
station is next, and when it is predicted", drawn along the track between the two stations.
- Between stations, progress is interpolated in time; real trains accelerate, brake and wait at signals.
- A train is not moved past a station until the feed shows it left (one exception: a train reported
  stopped may advance toward the next station after its predicted departure).
- If predictions are overdue by 90 s, the last movement report is older than 5 minutes, or the feed is
  older than 90 s, the train is greyed and frozen. After 10 minutes it is removed.
- The feed updates about every 30 s. Animation in between is interpolation, not new information.

| Class | Meaning |
|---|---|
| Reported | the source supplied coordinates |
| Estimated | inferred from real-time status/predictions for an assigned train |
| Schedule-only | in the feed but with no train assigned yet |
| Stale | evidence too old; frozen |
| Unknown | not drawn |

No numerical confidence score, speed, occupancy, vehicle number or car model is shown.

## Other limitations
- "Previous station" may come from the timetable or the route's usual pattern when the server has just
  started or the trip was rerouted.
- Vertical placement in 3D is schematic. Source maps tag underground/elevated only; untagged track
  (22.6% of length) includes open cuts and embankments shown as at grade.
- Accessibility shows "not available" unless the station dataset downloads.
- Elevator outages are matched to stations by exact name and shared route; unmatched ones are listed by name.
- The trip planner uses the timetable and ignores current delays.
- Historical run times and accuracy figures build up only while the server runs; observations have
  the feed's ~30 s resolution.
- Building heights are as published by OpenStreetMap/lidar-derived sources, not survey checked; some are defaults.
- One server instance; state is in memory.
- The Overture attribution wording was taken from a search summary; check it before public use.
- `npm audit` reports a denial-of-service advisory in `image-size`, pulled in by deck.gl's mesh layers
  through its glTF loaders. The app loads no external models or textures, so it is not reachable; the
  offered fix is a breaking downgrade. Re-check when deck.gl updates.
- The Docker image has not been built end to end: base-image downloads failed in the build environment.
  The same install, build, prune and start steps were run directly on a clean checkout and worked.
