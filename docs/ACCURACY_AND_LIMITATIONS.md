# Data accuracy and limitations

## Verification status
| Area | Verified how |
|---|---|
| Stations, routes, track geometry, timetable | real MTA static GTFS |
| Position engine, ingestion, API, UI | automated tests and synthetic feeds built from the timetable |
| Live MTA trip, alert, equipment feeds; station metadata | run against the live endpoints, 2026-12-21, about 22:15–22:45 New York time |
| Accuracy of estimated positions against reality | **not measured** (no independent ground truth) |

## Measured on live data
One late-evening weekday window. Rush hour, weekends and overnight were **not** sampled.

**MTA arrival predictions** versus the first "stopped at station" report (~30 s resolution):

| Predicted this far ahead | Samples | Median error | 90th percentile | Mean (negative = arrived early) |
|---|---|---|---|---|
| 0–2 min | 2112 | 26 s | 61 s | −6 s |
| 2–5 min | 1720 | 33 s | 82 s | −17 s |
| 5–10 min | 915 | 42 s | 103 s | −38 s |

The 10–20 minute group had only 17 samples, too few to report.

**Position stability** (where the old and new motion plans put a train at the same instant; 4,393 comparisons
over 8 minutes): median 0 m, 90th percentile 521 m, 99th 908 m, largest 3.1 km. The client blends these.
The larger values come mostly from trains held at a station until the feed shows them elsewhere, then
catching up about one station, and occasionally from trips that had no vehicle report and were
further along than their predictions showed. Classification share: 95% estimated, 4% stale, 1% schedule-only.

**Feed quirks handled**: an omitted vehicle status means "in transit" (the GTFS-RT default); trains not yet
started appear as vehicles with future timestamps (ignored); "stopped at" can name a station already
passed (treated as departed); predictions include non-station timing points (ignored); SIR trip ids use
one dot where the timetable uses two. No trip feed carried coordinates, so no train was "reported".
Some real-time trips (16 of 92 on B D F M in one sample) do not match a timetable trip; they are placed
using the route's usual station order.

## What a train marker means
The NYCT subway feeds contain no coordinates. A marker is an inference from "which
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
- Docker: built and run with Compose, with and without the basemap, against the live feeds, and the browser
  smoke test passed. The build environment could not pull the Dockerfile's `python:3.13-slim` and
  `node:22-slim` base images (registry rate limit), so Microsoft's fuller Python 3.13 and Node 22 images stood
  in, with host networking through a proxy. A package missing only from the slim images would not have shown.

## Train appearance

The 3D trains are generic stainless-steel cars modelled on the look of the current fleet, drawn larger than life.
Numbered lines get a shorter three-door car and lettered lines a longer four-door car, matching the two divisions.
The car class, train length and position of individual cars are not in the feeds and are not indicated.
No MTA logos are used.
