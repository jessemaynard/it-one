# QA report

Independent review and test of the server, shared math and web client. All runtime testing used the
**test feed fixture** (`apps/server/test/fixture/feed-server.ts`), which synthesises feeds from the
published timetable. It says nothing about how accurate positions are against the real railway.

*Update: after this review, the app was run against the live feeds; several defects found there were fixed (see ACCURACY_AND_LIMITATIONS.md). The "live endpoints not verified" notes below describe the review as it was.*

## What was run

| Check | How | Result |
|---|---|---|
| Unit and API tests | `npm test` | 74 pass (59 before this review) |
| Types and build | `npm run typecheck`, `npm run build` | pass; Vite warns that the map chunk exceeds 1500 kB (529 kB gzipped) |
| Browser smoke test | `E2E_URL=... npm run e2e` (`e2e/smoke.cjs`), Chromium with SwiftShader, 1440×900 and 390×844 touch | pass: page loads, trains drawn, a station and a train selected from the map, test banner, no page errors, no horizontal scroll |
| Modes and features | Scripted, desktop and mobile: City, Underground, Transit, 2D, Cinematic, Follow, line filter, alerts, trip plan, overview, history replay | worked after the fixes below |
| No-WebGL2 fallback | `getContext('webgl2')` stubbed out | 2D canvas renders; history replay opens |
| Partial outage | Fixture with `DOWN_FEEDS=ace,alerts,equipment` | "Partial" status, banner names A, C, E, H, FS; station and alert panels say data is missing |
| All feeds lost | Fixture stopped, watched about 2 minutes | "Stale" status and banner, all 256 trains classed stale and drawn grey |
| Server lost | Server stopped with the page open | "Reconnecting" status, "Connection lost" banner |
| Path traversal | `curl --path-as-is` with `..` and encoded variants against `/` and `/basemap/` | no file outside the served folders was returned |
| Stream load | 505 clients on `/api/stream` for 90 s, one run | 500 accepted, 5 refused (the cap); 2.1 s server CPU; about 48 kB per client; `/api/health` median 1.7 ms, max 160 ms (1220 ms before the fix) |
| Memory | Same run, resident size | 862 MB shortly after start (before any client), 372 MB with 500 clients, 380 MB after |
| Endpoint timing | Single requests, same server | overview 8 ms, 60 min history 18 ms, arrivals 11 ms, trip plan 57 ms |

## Defects fixed

Position accuracy
- A stop that vanished from predictions while still minutes away (skipped or rerouted around) was treated as passed, moving the train to it.
- When the vehicle named a station already dropped from predictions, the next station's arrival time was used for it.
- Stale trains were frozen on a straight-line interpolation that could be ahead of the eased curve drawn a moment earlier.
- Source coordinates were labelled "Reported" but the train was drawn at the interpolated position.
- A client that stopped receiving snapshots kept moving trains and showing them as live. It now greys them after 90 s and removes them after 10 min.
- A segment missing from the client's network (after a timetable refresh) shortened the path and misplaced the train. It is now not drawn, and the network is refetched.
- A previous station guessed from the usual pattern was not disclosed; the train's basis text now says so.
- Reroute detection used the inferred previous station, so a missed poll could flag a normal train.

Feeds and data
- Cancelled trips and skipped stops were shown.
- Alert activity was only evaluated at download time.
- The alert feed was marked "down" an hour after its last change even while fetching fine.
- Route id `5X` had no matching route (now shown as 5); trip matching did not fall back when the exact path variant was not running that day.
- A station with a dead feed showed "No upcoming arrivals" with no explanation.
- A non-zip 200 response could overwrite the cached timetable.

Interface
- History replay showed live trains in the canvas fallback and live data in the density layer.
- Basemap tiles failed with "Failed to fetch" after fast camera moves: Chromium answered some ranges with an empty body from its HTTP cache. `.pmtiles` is now served `no-store`.
- Returning from Follow to 2D or Transit left the camera tilted.

Server
- Shutdown hung while any browser was connected to the stream.
- A burst of new stream clients compressed the same snapshot once per client.
- Prediction accuracy read every stored observation on each request (now the latest 20,000 per bucket, cached 60 s).
- Nothing republished while all feeds were in backoff (now every 30 s).

## Not verified

- **Live MTA endpoints** (blocked by network policy here): real trip id and route id formats, NYCT extension
  field numbers, alert and equipment JSON shapes, cancellation and skip behaviour, feed cadence, and
  the accuracy of positions and predictions.
- **Real GPU and real devices**: no frame rate was measured. Only Chromium was used.
- Docker image build, deployment, multi-day memory or database growth, service-worker offline behaviour,
  an accessibility audit, and the event-loop pause during the 6-hourly timetable reload.
- Midnight and daylight-saving handling were checked by unit tests only.

## Open issues and limitations

- A backwards correction of up to 250 m holds the train in place, so it can briefly sit ahead of the newest estimate.
- At junctions, a train with no timetable match is assumed to come from the most common branch.
- A genuine pass more than 90 s earlier than predicted is treated as a skip until the next observation.
- On mobile, a station or train tapped near the middle of the map ends up behind the bottom sheet.
- (Since fixed) The shuttle and L greys are close to the stale grey; stale trains now also carry an amber "!" badge.
- History replay applies the line filter only (not borough, direction or destination).
- History requested over several hours is thinned until replay shows gaps (the interface offers up to 3 hours).
- No request rate limiting; one client can use all 500 stream slots. Add limits at a reverse proxy before public use.
- A server started before these fixes must be restarted to pick up the server-side changes.
