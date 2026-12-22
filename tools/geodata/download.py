"""Fetch the NYC subset of Overture Maps from the public S3 bucket (anonymous).

Each feature type is cached as data/raw/overture-<release>/<type>.parquet, so a
re-run only downloads what is missing.
"""
import os
import time
from pathlib import Path

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq

BUCKET = "overturemaps-us-west-2"
# West, south, east, north: the five boroughs plus a margin of NJ / Westchester / Nassau.
BBOX = (-74.30, 40.46, -73.65, 40.94)

# type -> (theme, columns, extra row filter)
TYPES = {
    "division_area": ("divisions", ["names", "subtype", "class", "region", "country", "is_land"], None),
    "division": ("divisions", ["names", "subtype", "class", "region", "country"], None),
    "water": ("base", ["names", "subtype", "class"], None),
    "land_use": ("base", ["names", "subtype", "class"], None),
    "segment": (
        "transportation",
        ["names", "subtype", "class", "subclass", "connectors", "road_flags", "rail_flags", "level_rules", "routes"],
        pc.field("subtype").isin(["road", "rail"]),
    ),
    "building": (
        "buildings",
        ["height", "min_height", "num_floors", "min_floor", "has_parts", "is_underground"],
        None,
    ),
    "building_part": (
        "buildings",
        ["building_id", "height", "min_height", "num_floors", "min_floor", "is_underground"],
        None,
    ),
}


def s3_filesystem() -> fs.S3FileSystem:
    kwargs = dict(anonymous=True, region="us-west-2", connect_timeout=30, request_timeout=120)
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    if proxy:
        kwargs["proxy_options"] = proxy
    ca = os.environ.get("SSL_CERT_FILE") or os.environ.get("REQUESTS_CA_BUNDLE")
    if not ca and Path("/root/.ccr/ca-bundle.crt").exists():
        ca = "/root/.ccr/ca-bundle.crt"
    if ca:
        kwargs["tls_ca_file_path"] = ca
    return fs.S3FileSystem(**kwargs)


def fetch(release: str, overture_type: str, out_dir: Path) -> Path:
    out = out_dir / f"{overture_type}.parquet"
    if out.exists():
        return out
    theme, columns, extra = TYPES[overture_type]
    dataset = ds.dataset(
        f"{BUCKET}/release/{release}/theme={theme}/type={overture_type}",
        filesystem=s3_filesystem(),
        format="parquet",
    )
    west, south, east, north = BBOX
    condition = (
        (pc.field("bbox", "xmin") < east)
        & (pc.field("bbox", "xmax") > west)
        & (pc.field("bbox", "ymin") < north)
        & (pc.field("bbox", "ymax") > south)
    )
    if extra is not None:
        condition = condition & extra
    columns = ["id", "geometry", "bbox", "sources"] + columns
    schema = pa.schema([dataset.schema.field(c) for c in columns])

    start, rows = time.time(), 0
    tmp = out.with_suffix(".tmp")
    with pq.ParquetWriter(tmp, schema, compression="zstd") as writer:
        for batch in dataset.to_batches(
            columns=columns, filter=condition, batch_readahead=8, fragment_readahead=4
        ):
            if batch.num_rows:
                writer.write_batch(batch)
                rows += batch.num_rows
    tmp.rename(out)
    print(f"  {overture_type}: {rows:,} rows, {out.stat().st_size / 1e6:.1f} MB, {time.time() - start:.0f}s", flush=True)
    return out
