# Performance results (2026-12-22)

Measured in a 4-core, 16 GB cloud container against the **test feed fixture**. Single runs.

## Server (`npx tsx apps/server/bench/engine.ts`)
| Measure | ~350 trains | ~280 trains, after QA fixes |
|---|---|---|
| Static load | 6.2 s | 5.5 s |
| Resident memory just after load | 905 MB | 878 MB |
| Decode and apply all feeds | 40 ms | 50 ms |
| Build one snapshot (median of 20) | 2.1 ms | 3.3 ms |
| Snapshot JSON / gzipped | 194 KB / 13.7 KB | 155 KB / 11.4 KB |
| Trip plan, cold / warm | 42 / 11 ms | 37 / 6 ms |

Network description (once per visit): 842 KB, 144 KB gzipped.
Stream load with 500 clients and memory under load: see QA_REPORT.md.

## Client
| Measure | Value |
|---|---|
| Motion update, 500 trains (Node) | 0.08 ms per frame; 1.6 ms per snapshot |
| Layer build per frame, ~350 trains (headless, no GPU drawing) | 0.7–1.0 ms |
| JavaScript, gzipped | 86 kB app chunk, 529 kB map chunk (loaded separately) |
| Basemap archive | 26.7 MB, fetched by range as needed |

Container on live data, shortly after start: 848 MB memory, 0.05% CPU when sampled; image build about
4 minutes including the basemap.

## Not measured
Frame rate (no GPU available, so the 60 FPS target is **unconfirmed**), real phones, and memory or
database growth over days.
