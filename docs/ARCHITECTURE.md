# Architecture

```
 MTA GTFS-RT (8 trip feeds)   alerts JSON   equipment JSON      static GTFS (S3)
        │ 30 s, backoff           │ 60 s        │ 5 min              │ at start, then 6 h
        ▼                         ▼             ▼                    ▼
   poller ──► decoder/validator ──► Store (last good data per feed) ◄── StaticContext
                                      │            │                   (segments, trip index)
                                      │            └─► SQLite: frames, run times, prediction error
                                      ▼
                               position engine  (pure function: evidence → motion plan)
                                      ▼
                  Fastify: REST + one gzip SSE broadcast per ingest ──► browsers
                                                       React + MapLibre + deck.gl animate
                                                       keyframes along shared track geometry
```

- `packages/shared` — contracts and the path/interpolation math used by both sides.
- `apps/server` — ingestion, engine, API. `providers/` holds one feed registry per agency.
- `apps/web` — the client.
- `tools/geodata` — offline build of the self-hosted basemap.

## Decisions
| Decision | Why |
|---|---|
| Server sends *motion plans* (segment keys + time/distance keyframes), not positions | Smooth animation with one small message per feed cycle; clients can't extrapolate past evidence. |
| Track geometry is a library of station-to-station segments cut from GTFS shapes | Express runs, skip-stop, branches and most reroutes are just different segment chains. |
| SSE, not WebSockets | One-way data, automatic reconnect, works through ordinary proxies. |
| SQLite (`node:sqlite`) | Single process, 24 h of frames. PostGIS/Redis are not yet justified; needed only for several server instances. |
| Self-hosted basemap from Overture Maps | No tile-provider limits, keys or cost. |
| Trip planner runs on the timetable | Real-time feeds only cover trips already published; the result is labelled as scheduled. |

## Adding an agency (LIRR, Metro-North, bus, PATH, ferry)
Add a feed registry and decoder under `apps/server/src/providers/`, load its GTFS with `parseGtfs`,
and namespace ids (`lirr:...`). The store, API shape, engine invariants and client rendering are
agency neutral; the NYCT decoder and the subway line filters are the subway-specific parts.
This has been designed for, not implemented or tested with a second agency.
