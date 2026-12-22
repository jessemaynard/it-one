#!/usr/bin/env bash
# One-time install and build for a dev container / GitHub Codespace.
set -euo pipefail
cd "$(dirname "$0")/.."
npm ci
npm run data
npm run build

# Buildings, streets, water and parks. Optional: the app runs without them.
[ -f data/basemap/nyc.pmtiles ] || bash .devcontainer/basemap.sh || echo "WARNING: basemap build failed; run 'bash .devcontainer/basemap.sh' to retry."
