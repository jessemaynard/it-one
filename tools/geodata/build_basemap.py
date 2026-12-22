#!/usr/bin/env python3
"""Build the self-hosted NYC basemap from Overture Maps.

Run from anywhere:  python tools/geodata/build_basemap.py

Outputs (see docs/INTERFACES.md, "Basemap artefacts"):
  data/basemap/nyc.pmtiles, data/basemap/rail-structure.geojson,
  data/basemap/meta.json, data/geo/boroughs.geojson,
  data/geo/neighborhoods.geojson
"""
import argparse
import collections
import json
import math
import shutil
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import shapely
from shapely.ops import substring

from download import BBOX, TYPES, fetch

RELEASE = "2026-12-16.0"
ROOT = Path(__file__).resolve().parents[2]

BOROUGHS = {
    "New York County": "Manhattan",
    "Kings County": "Brooklyn",
    "Queens County": "Queens",
    "Bronx County": "Bronx",
    "Richmond County": "Staten Island",
}

# Road classes kept, with the first zoom they appear at. Footways, paths, steps,
# cycleways, tracks and bridleways are dropped.
ROAD_MINZOOM = {
    "motorway": 9, "trunk": 9, "primary": 10, "secondary": 11, "tertiary": 12,
    "residential": 13, "unclassified": 13, "living_street": 13,
    "pedestrian": 14, "service": 14, "unknown": 14,
}
CONTEXT_ROADS = {"motorway", "trunk", "primary", "secondary"}  # also drawn outside NYC

FLOOR_HEIGHT_M = 3.2
DEFAULT_HEIGHT_M = 8.0
MAX_PLAUSIBLE_HEIGHT_M = 600.0

# Local equirectangular projection (metres), adequate at city scale.
LAT0 = 40.72
M_PER_DEG = 111_320.0
SCALE = np.array([M_PER_DEG * math.cos(math.radians(LAT0)), M_PER_DEG])


def to_m(geom):
    return shapely.transform(geom, lambda c: c * SCALE)


def to_deg(geom):
    return shapely.transform(geom, lambda c: c / SCALE)


def read(raw, name, columns):
    return pq.read_table(raw / f"{name}.parquet", columns=columns)


def geoms(table_or_batch):
    return shapely.from_wkb(table_or_batch.column("geometry").to_numpy(zero_copy_only=False))


def primary_name(names):
    return (names or {}).get("primary")


def polygonal(geom):
    """Keep only the polygon parts of a geometry (clipping can leave lines)."""
    if geom.geom_type in ("Polygon", "MultiPolygon"):
        return geom
    parts = [p for p in shapely.get_parts(geom) if p.geom_type == "Polygon"]
    return shapely.multipolygons(parts) if parts else shapely.Polygon()


class SeqWriter:
    """Newline-delimited GeoJSON for tippecanoe."""

    def __init__(self, path):
        self.file = open(path, "w")
        self.count = 0

    def write(self, geom, props, minzoom):
        if geom is None or geom.is_empty:
            return
        self.file.write(
            '{"type":"Feature","tippecanoe":{"minzoom":%d},"properties":%s,"geometry":%s}\n'
            % (minzoom, json.dumps(props, separators=(",", ":")), shapely.to_geojson(geom))
        )
        self.count += 1


def write_geojson(path, features):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps({"type": "FeatureCollection", "features": features},
                              separators=(",", ":"), ensure_ascii=False))
    tmp.replace(path)


def feature(geom, props, decimals=6):
    geom = shapely.transform(geom, lambda c: np.round(c, decimals))
    return {"type": "Feature", "properties": props, "geometry": json.loads(shapely.to_geojson(geom))}


# --------------------------------------------------------------------------- divisions

def build_boroughs(raw, out):
    table = read(raw, "division_area", ["names", "subtype", "class", "region", "geometry"])
    found = {}
    for row, geom in zip(table.drop_columns("geometry").to_pylist(), geoms(table)):
        name = BOROUGHS.get(primary_name(row["names"]))
        if name and row["subtype"] == "county" and row["class"] == "land" and row["region"] == "US-NY":
            found[name] = geom
    missing = set(BOROUGHS.values()) - set(found)
    if missing:
        sys.exit(f"boroughs missing from source: {missing}")
    write_geojson(out / "boroughs.geojson", [
        feature(shapely.simplify(g, 0.00003, preserve_topology=True), {"name": n})
        for n, g in sorted(found.items())
    ])
    return found


def build_neighborhoods(raw, out, boroughs):
    table = read(raw, "division", ["names", "subtype", "region", "geometry"])
    features = []
    for row, geom in zip(table.drop_columns("geometry").to_pylist(), geoms(table)):
        if row["subtype"] not in ("neighborhood", "macrohood", "microhood"):
            continue
        point = geom if geom.geom_type == "Point" else geom.representative_point()
        borough = next((n for n, g in boroughs.items() if g.contains(point)), None)
        if borough:
            features.append(feature(point, {
                "name": primary_name(row["names"]), "borough": borough, "kind": row["subtype"]}))
    features.sort(key=lambda f: (f["properties"]["borough"], f["properties"]["name"]))
    write_geojson(out / "neighborhoods.geojson", features)
    return len(features)


# --------------------------------------------------------------------------- base

def build_water(raw, writer):
    table = read(raw, "water", ["subtype", "class", "geometry"])
    clip = shapely.box(*BBOX)
    kept = []
    for row, geom in zip(table.drop_columns("geometry").to_pylist(), geoms(table)):
        # "physical" polygons are named areas (capes, bays) and can cover land.
        if (geom.geom_type not in ("Polygon", "MultiPolygon")
                or row["subtype"] == "physical" or row["class"] == "swimming_pool"):
            continue
        geom = polygonal(shapely.make_valid(geom).intersection(clip))
        if geom.is_empty:
            continue
        area = to_m(geom).area
        minzoom = 9 if area > 100_000 else 11 if area > 20_000 else 13 if area > 1_000 else 14
        writer.write(geom, {"class": row["class"]}, minzoom)
        if area > 20_000:
            kept.append(geom)
    return kept


def build_parks(raw, writer, water):
    table = read(raw, "land_use", ["subtype", "class", "geometry"])
    clip = shapely.box(*BBOX)
    tree = shapely.STRtree(water)
    for row, geom in zip(table.drop_columns("geometry").to_pylist(), geoms(table)):
        subtype, cls = row["subtype"], row["class"]
        keep = (
            subtype in ("park", "cemetery")
            or cls in ("recreation_ground", "playground", "golf_course", "nature_reserve",
                       "state_park", "garden")
        )
        if not keep or geom.geom_type not in ("Polygon", "MultiPolygon"):
            continue
        geom = polygonal(shapely.make_valid(geom).intersection(clip))
        if geom.is_empty:
            continue
        area = to_m(geom).area
        if cls == "garden" and area < 2_000:  # mostly private yards
            continue
        if subtype == "protected":  # reserves can include open water: cut it out
            near = [water[i] for i in tree.query(geom, predicate="intersects")]
            if near:
                geom = polygonal(geom.difference(shapely.union_all(near)))
                area = to_m(geom).area
        minzoom = 9 if area > 500_000 else 11 if area > 50_000 else 13 if area > 2_000 else 14
        writer.write(geom, {"class": cls}, minzoom)


# --------------------------------------------------------------------------- transportation

def split_by_rules(geom, flag_rules, level_rules):
    """Split a segment wherever a flag or level rule starts or ends.

    Returns [(piece, flags, level_or_None)]. Rule ranges are fractions of length.
    """
    rules = list(flag_rules or []) + list(level_rules or [])
    cuts = {0.0, 1.0}
    for rule in rules:
        cuts.update(rule["between"] or ())
    cuts = sorted(c for c in cuts if 0.0 <= c <= 1.0)

    def covers(rule, at):
        between = rule["between"]
        return not between or between[0] <= at <= between[1]

    metres = to_m(geom) if len(cuts) > 2 else None
    pieces = []
    for start, end in zip(cuts, cuts[1:]):
        if end - start < 1e-6:
            continue
        mid = (start + end) / 2
        flags = {v for r in flag_rules or [] if covers(r, mid) for v in r["values"]}
        level = next((r["value"] for r in level_rules or [] if covers(r, mid)), None)
        piece = geom if metres is None else to_deg(substring(metres, start, end, normalized=True))
        pieces.append((piece, flags, level))
    return pieces


def structure_of(flags, level):
    """Map source tags to (structure, which tag decided it)."""
    if "is_tunnel" in flags:
        return "underground", "is_tunnel"
    if "is_bridge" in flags:
        return "elevated", "is_bridge"
    if level:
        return ("underground" if level < 0 else "elevated"), "level"
    return "at_grade", "level" if level == 0 else "none"


def build_roads(raw, writer, nyc):
    source = pq.ParquetFile(raw / "segment.parquet")
    columns = ["subtype", "class", "geometry", "road_flags", "level_rules"]
    for batch in source.iter_batches(batch_size=50_000, columns=columns):
        lines = geoms(batch)
        mid = shapely.get_coordinates(shapely.line_interpolate_point(lines, 0.5, normalized=True))
        inside = shapely.contains_xy(nyc, mid[:, 0], mid[:, 1])
        rows = batch.drop_columns("geometry").to_pylist()
        for row, geom, in_nyc in zip(rows, lines, inside):
            cls = row["class"]
            if row["subtype"] != "road" or cls not in ROAD_MINZOOM:
                continue
            if not in_nyc and cls not in CONTEXT_ROADS:
                continue
            for piece, flags, _ in split_by_rules(geom, row["road_flags"], row["level_rules"]):
                if flags & {"is_under_construction", "is_abandoned"}:
                    continue
                piece = shapely.clip_by_rect(piece, *BBOX)
                writer.write(piece, {"class": cls, "is_bridge": "is_bridge" in flags,
                                     "is_tunnel": "is_tunnel" in flags}, ROAD_MINZOOM[cls])


def build_rail(raw, out):
    """Subway and SIR track from class=subway rail segments, excluding PATH.

    PATH is tagged class=subway too but shares no connector with MTA track, so it
    is removed as whole connected components that contain a PATH-named segment.
    """
    table = read(raw, "segment", ["id", "subtype", "class", "names", "connectors",
                                  "rail_flags", "level_rules", "geometry"])
    mask = np.logical_and(table["subtype"].to_numpy(zero_copy_only=False) == "rail",
                          table["class"].to_numpy(zero_copy_only=False) == "subway")
    table = table.filter(mask)
    lines = geoms(table)
    rows = table.drop_columns("geometry").to_pylist()

    parent = {}

    def root(a):
        while parent.setdefault(a, a) != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for row in rows:
        for connector in row["connectors"] or []:
            parent[root(connector["connector_id"])] = root(row["id"])
    path_roots = {root(r["id"]) for r in rows
                  if primary_name(r["names"]) in ("PATH", "Newark - World Trade Center")}
    sir_roots = {root(r["id"]) for r in rows
                 if primary_name(r["names"]) == "Staten Island Railway"}

    features, length = [], collections.Counter()
    for row, geom in zip(rows, lines):
        component = root(row["id"])
        if component in path_roots:
            continue
        for piece, flags, level in split_by_rules(geom, row["rail_flags"], row["level_rules"]):
            if flags & {"is_abandoned", "is_disused", "is_under_construction"}:
                continue
            structure, source = structure_of(flags, level)
            features.append(feature(piece, {
                "structure": structure,
                "structure_source": source,
                "system": "sir" if component in sir_roots else "subway",
                "name": primary_name(row["names"]),
            }))
            length[(structure, source)] += to_m(piece).length
    write_geojson(out / "rail-structure.geojson", features)

    total = sum(length.values())
    print(f"  rail: {len(features)} features, {total / 1000:.0f} track-km")
    for (structure, source), metres in sorted(length.items()):
        print(f"    {structure:12s} from {source:10s} {metres / 1000:7.1f} km  {100 * metres / total:5.1f}%")


# --------------------------------------------------------------------------- buildings

def plausible(value):
    return value is not None and 0 < value <= MAX_PLAUSIBLE_HEIGHT_M


def height_props(row, fallback=None):
    """height / min_height / height_known / height_source for a building or part.

    height_known is true only for a height published by OSM, Esri or USGS lidar.
    Microsoft ML heights are model estimates: used, but flagged as not known.
    """
    height = row["height"]
    if plausible(height):
        sources = row["sources"] or []
        by = next((s for s in sources if s.get("property") == "/properties/height"), None)
        by = by or next((s for s in sources if not s.get("property")), None)
        dataset = (by or {}).get("dataset", "")
        if dataset.startswith("Microsoft"):
            known, source = False, "ml_estimate"
        else:
            known = True
            source = "lidar" if "Lidar" in dataset else "esri" if "Esri" in dataset else "osm"
    elif row["num_floors"] and 0 < row["num_floors"] < 150:
        height, known, source = row["num_floors"] * FLOOR_HEIGHT_M, False, "floors"
    elif fallback:
        height, known, source = fallback["height"], False, "parent"
    else:
        height, known, source = DEFAULT_HEIGHT_M, False, "default"

    min_height = row["min_height"]
    if min_height is None:
        min_height = (row["min_floor"] or 0) * FLOOR_HEIGHT_M
    if not 0 <= min_height < height:
        min_height = 0.0
    return {"height": round(float(height), 1), "min_height": round(float(min_height), 1),
            "height_known": known, "height_source": source}


def build_buildings(raw, writer, nyc):
    columns = ["id", "geometry", "sources", "height", "min_height", "num_floors", "min_floor",
               "is_underground"]
    parts_table = read(raw, "building_part", columns + ["building_id"])
    parts = collections.defaultdict(list)
    for row, geom in zip(parts_table.drop_columns("geometry").to_pylist(), geoms(parts_table)):
        if not row["is_underground"]:
            parts[row["building_id"]].append((row, shapely.make_valid(geom)))

    stats = collections.Counter()

    def emit(geom, props):
        geom = polygonal(geom)
        if geom.is_empty:
            return
        # z13 keeps only what reads at that scale; z14 (and overzoom) has everything.
        area = shapely.area(geom) * SCALE[0] * SCALE[1]
        writer.write(geom, props, 13 if area >= 250 or props["height"] >= 25 else 14)
        stats[props["height_source"]] += 1

    source = pq.ParquetFile(raw / "building.parquet")
    for batch in source.iter_batches(batch_size=50_000, columns=columns + ["has_parts"]):
        shapes = geoms(batch)
        centre = shapely.get_coordinates(shapely.centroid(shapes))
        keep = shapely.contains_xy(nyc, centre[:, 0], centre[:, 1])
        if not keep.any():
            continue
        rows = batch.filter(keep).drop_columns("geometry").to_pylist()
        for row, geom in zip(rows, shapes[keep]):
            if row["is_underground"]:
                continue
            props = height_props(row)
            children = parts.get(row["id"]) if row["has_parts"] else None
            if children:
                covered = shapely.union_all([g for _, g in children]).area
                # Use the parts (setbacks, towers) only if they cover the footprint.
                if covered >= 0.8 * geom.area:
                    stats["replaced_by_parts"] += 1
                    for child, child_geom in children:
                        emit(child_geom, height_props(child, fallback=props))
                    continue
            emit(geom, props)
    total = writer.count
    print(f"  buildings: {total:,} polygons; {stats.pop('replaced_by_parts', 0):,} footprints "
          "replaced by parts")
    for name, count in stats.most_common():
        print(f"    height_source={name:12s} {count:9,d}  {100 * count / total:5.1f}%")


# --------------------------------------------------------------------------- tiles

def find_tippecanoe():
    local = Path(sys.executable).parent / "tippecanoe"
    found = str(local) if local.exists() else shutil.which("tippecanoe")
    if not found:
        sys.exit("tippecanoe not found: pip install -r tools/geodata/requirements.txt")
    return found


def tile(layers, work, target):
    tmp = target.with_name("nyc.tmp.pmtiles")
    command = [
        find_tippecanoe(), "-o", str(tmp), "--force", "-Z9", "-z14", "-P",
        "-t", str(work), "--no-feature-limit", "--no-tile-size-limit",
        "--no-tiny-polygon-reduction-at-maximum-zoom", "--quiet",
        "-n", "NYC basemap", "-A", "© OpenStreetMap contributors, Overture Maps Foundation",
    ]
    for name, path in layers.items():
        command += ["-L", f"{name}:{path}"]
    subprocess.run(command, check=True)
    tmp.replace(target)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--release", default=RELEASE, help="Overture release (default %(default)s)")
    parser.add_argument("--keep-work", action="store_true", help="keep intermediate GeoJSON")
    args = parser.parse_args()

    started = time.time()
    raw = ROOT / "data" / "raw" / f"overture-{args.release}"
    work = ROOT / "data" / "raw" / "work"
    basemap = ROOT / "data" / "basemap"
    geo = ROOT / "data" / "geo"
    for directory in (raw, work, basemap, geo):
        directory.mkdir(parents=True, exist_ok=True)

    def step(message):
        print(f"[{time.time() - started:5.0f}s] {message}", flush=True)

    step(f"download (release {args.release})")
    for overture_type in TYPES:
        fetch(args.release, overture_type, raw)

    step("boroughs and neighborhoods")
    boroughs = build_boroughs(raw, geo)
    print(f"  neighborhoods: {build_neighborhoods(raw, geo, boroughs)}")
    # NYC plus roughly 100 m of shoreline, for filtering buildings and minor roads.
    nyc = shapely.union_all(list(boroughs.values())).simplify(0.0002).buffer(0.001)
    shapely.prepare(nyc)

    step("rail structure")
    build_rail(raw, basemap)

    layers = {name: work / f"{name}.geojsonseq" for name in ("water", "park", "road", "building")}
    writers = {name: SeqWriter(path) for name, path in layers.items()}
    step("water and parks")
    water = build_water(raw, writers["water"])
    build_parks(raw, writers["park"], water)
    step("roads")
    build_roads(raw, writers["road"], nyc)
    step("buildings")
    build_buildings(raw, writers["building"], nyc)
    for name, writer in writers.items():
        writer.file.close()
        print(f"  layer {name}: {writer.count:,} features")

    step("tiling")
    tile(layers, work, basemap / "nyc.pmtiles")

    (basemap / "meta.json").write_text(json.dumps({
        "source": "Overture Maps Foundation",
        "release": args.release,
        "license": "ODbL-1.0 (OpenStreetMap, TomTom and Microsoft-derived data); "
                   "CC-BY-4.0 (Esri Community Maps contributions); public domain (USGS lidar)",
        "attribution": "© OpenStreetMap contributors, Overture Maps Foundation. Building data "
                       "includes Microsoft ML Buildings, Esri Community Maps contributors and "
                       "USGS lidar.",
        "builtAt": int(time.time()),
    }, indent=2, ensure_ascii=False) + "\n")

    if not args.keep_work:
        shutil.rmtree(work)
    size = (basemap / "nyc.pmtiles").stat().st_size
    step(f"done: nyc.pmtiles {size / 1e6:.1f} MB")


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    main()
