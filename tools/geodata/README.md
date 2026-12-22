# tools/geodata: self-hosted NYC basemap

Builds the basemap artefacts listed in `docs/INTERFACES.md` from Overture Maps.

## Run

Needs Python 3.11+ (built and tested with 3.13 on Linux x86-64), about 1 GB of free disk
and internet access to `overturemaps-us-west-2.s3.us-west-2.amazonaws.com`. No account or key.

```sh
python3 -m venv .venv
.venv/bin/pip install -r tools/geodata/requirements.txt
.venv/bin/python tools/geodata/build_basemap.py     # build
.venv/bin/python tools/geodata/verify.py            # check the result
```

`--release <id>` picks another Overture release. Overture keeps only recent releases on the
public bucket (two when this was written), so the pinned default will eventually need bumping;
a new release can change tags, so run `verify.py` again. `--keep-work` keeps the intermediate
GeoJSON. `HTTPS_PROXY` and `SSL_CERT_FILE` are honoured for the download.

| Resource (4 cores, 16 GB) | Measured |
|---|---|
| Download (first run) | about 1 minute, on a data-centre link |
| Build after download | about 75 s |
| Peak memory of the largest process | about 5 GB on first run (download), under 1.5 GB with the cache |
| `data/raw/overture-<release>/` (cache, safe to delete) | about 400 MB |
| `data/raw/work/` (temporary, removed after the build) | about 450 MB |
| `data/basemap/nyc.pmtiles` | about 27 MB |

## Source

Overture Maps Foundation, release `2026-12-16.0`, `s3://overturemaps-us-west-2/release/<release>/`.
Types: `divisions/division_area`, `divisions/division`, `base/water`, `base/land_use`,
`transportation/segment`, `buildings/building`, `buildings/building_part`.
Area: bounding box -74.30, 40.46, -73.65, 40.94.

## Licences and attribution

The licences below were read from the `sources[].license` field of the downloaded rows:

| Source dataset | Licence in the data | Used for |
|---|---|---|
| OpenStreetMap | ODbL-1.0 | water, parks, roads, rail, boundaries, neighbourhoods, most buildings |
| TomTom | ODbL-1.0 | some transportation segments |
| Microsoft ML Buildings | ODbL-1.0 | some building footprints and estimated heights |
| Esri Community Maps | CC-BY-4.0 | some building footprints, some place-name translations |
| USGS Lidar | LicenseRef-Public-Domain-US | some building heights |

Required on screen (also written to `data/basemap/meta.json`):

> © OpenStreetMap contributors, Overture Maps Foundation

`meta.json` also names the other building datasets. The tiles are a database derived from ODbL
data, so anyone who redistributes them has to do so under ODbL.

**Not verified:** Overture's attribution page (<https://docs.overturemaps.org/attribution/>) was
blocked by the build environment's network policy. The credit line above comes from a web search
summary of that page, not from reading it. Read it, and the ODbL and CC-BY-4.0 attribution
terms, before any public deployment.

## Layers

`nyc.pmtiles`, zooms 9 to 14 (the client overzooms beyond 14):

| Layer | Properties | From zoom |
|---|---|---|
| `water` | `class` | 9, by area |
| `park` | `class` | 9, by area |
| `road` | `class`, `is_bridge`, `is_tunnel` | motorway/trunk 9, primary 10, secondary 11, tertiary 12, residential 13, service/pedestrian 14 |
| `building` | `height`, `min_height`, `height_known`, `height_source` | 13 (large or tall only), 14 (all) |

There is no `land` layer: draw the map background as land.

### Building heights

`height_source` says where `height` came from:

| `height_source` | `height_known` | Meaning |
|---|---|---|
| `osm`, `esri`, `lidar` | true | published by that source; not survey-checked here |
| `ml_estimate` | false | Microsoft machine-learning estimate |
| `floors` | false | floor count x 3.2 m |
| `parent` | false | building part without a height; uses the whole building's |
| `default` | false | 8 m placeholder |

In the 2026-12-16.0 build about 98% of polygons have `height_known=true`. Where Overture has
building parts covering at least 80% of a footprint, the parts replace it (setbacks, towers).

## rail-structure.geojson

MTA track from rail segments of class `subway`, which includes the Staten Island Railway.
PATH has the same class; it is removed as the connected track components containing a
PATH-named segment. Abandoned, disused and under-construction stretches are dropped.
Segments are split where a tag starts or ends.

Extra properties: `structure_source`, `system` (`subway` or `sir`), `name` (may be null).
This is a track layer (every track, yards included), not passenger route geometry.

| Rule, in order | `structure` | `structure_source` | Share of track length |
|---|---|---|---|
| `is_tunnel` flag | underground | `is_tunnel` | 53.8% |
| `is_bridge` flag | elevated | `is_bridge` | 23.4% |
| level above 0 | elevated | `level` | 0.2% |
| level below 0 | underground | `level` | 0.1% |
| no flag or level | at_grade | `none` | 22.6% |

**The 22.6% marked `none` is really "unknown".** The contract has no such value, so it is
`at_grade`. It includes true surface track, but also any open cut or embankment the source
does not tag.

## Other outputs

- `data/geo/boroughs.geojson`: land boundaries of the five counties, simplified to about 3 m.
  A point over water (a pier or a long bridge) can fall outside every borough. Of the 496 parent
  stations in the MTA static GTFS, one does: Tottenville (`S09`), 306 m outside the Staten Island
  land polygon. Consumers should fall back to the nearest borough within about 500 m.
- `data/geo/neighborhoods.geojson`: 381 points (`name`, `borough`, `kind`) from OpenStreetMap
  place nodes. Names and positions are community-mapped, not official boundaries.

## Limitations

- Buildings and minor roads are limited to the five boroughs (plus about 100 m). New Jersey,
  Westchester and Nassau have water, parks and major roads only.
- Water, parks and roads stop at the bounding box.
- No terrain, street names or place labels in the tiles.
- Footways, paths, steps and cycleways are omitted.
- Data reflects the release date; new construction may be missing.
- Not compared with NYC's official datasets (NYC Open Data was blocked).
