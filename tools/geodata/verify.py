#!/usr/bin/env python3
"""Sanity-check the built basemap: layers, feature counts, tile sizes, Midtown heights."""
import collections
import gzip
import json
import math
from pathlib import Path

import mapbox_vector_tile
from pmtiles.reader import MmapSource, Reader, all_tiles

ROOT = Path(__file__).resolve().parents[2]
BASEMAP = ROOT / "data" / "basemap"


def tile_of(lon, lat, z):
    n = 2 ** z
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2
    return int((lon + 180) / 360 * n), int(y * n)


def main():
    problems = []
    with open(BASEMAP / "nyc.pmtiles", "rb") as handle:
        source = MmapSource(handle)
        header = Reader(source).header()
        print("zoom", header["min_zoom"], "-", header["max_zoom"], " bounds",
              [header[k] / 1e7 for k in ("min_lon_e7", "min_lat_e7", "max_lon_e7", "max_lat_e7")])
        tiles = collections.defaultdict(list)
        features = collections.Counter()
        keys = collections.defaultdict(set)
        for (z, x, y), data in all_tiles(source):
            tiles[z].append((len(data), x, y))
            decoded = mapbox_vector_tile.decode(gzip.decompress(data))
            for name, layer in decoded.items():
                features[(z, name)] += len(layer["features"])
                for item in layer["features"][:50]:
                    keys[name].update(item["properties"])
        for z in sorted(tiles):
            counts = {name: n for (zz, name), n in sorted(features.items()) if zz == z}
            print(f"z{z}: {len(tiles[z])} tiles, largest {max(tiles[z])[0] / 1024:.0f} KiB "
                  f"(compressed); features {counts}")
        print("properties:", {k: sorted(v) for k, v in keys.items()})
        for layer in ("water", "park", "road", "building"):
            if not any(name == layer for _, name in features):
                problems.append(f"layer {layer} missing")

        reader = Reader(source)
        samples = {"Empire State Bldg": (-73.98566, 40.74844), "Rockefeller Center": (-73.9793, 40.7590),
                   "One WTC": (-74.0134, 40.7127), "Jackson Heights": (-73.8913, 40.7466),
                   "St. George": (-74.0765, 40.6437)}
        for label, (lon, lat) in samples.items():
            x, y = tile_of(lon, lat, 14)
            data = reader.get(14, x, y)
            if data is None:
                problems.append(f"no z14 tile at {label}")
                continue
            layers = mapbox_vector_tile.decode(gzip.decompress(data))
            props = [f["properties"] for f in layers.get("building", {}).get("features", [])]
            heights = sorted(p["height"] for p in props)
            known = sum(p["height_known"] for p in props)
            if not heights:
                problems.append(f"no buildings at {label}")
                continue
            print(f"{label:20s} 14/{x}/{y}: {len(heights):5d} buildings, median "
                  f"{heights[len(heights) // 2]:.1f} m, max {heights[-1]:.1f} m, known {known}")

    for path in (BASEMAP / "rail-structure.geojson", ROOT / "data/geo/boroughs.geojson",
                 ROOT / "data/geo/neighborhoods.geojson"):
        collection = json.loads(path.read_text())
        print(f"{path.name}: {len(collection['features'])} features")
    print((BASEMAP / "meta.json").read_text())
    if problems:
        raise SystemExit("FAILED: " + "; ".join(problems))
    print("OK")


if __name__ == "__main__":
    main()
