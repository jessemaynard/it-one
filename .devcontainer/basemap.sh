#!/usr/bin/env bash
# Build the 3D map (buildings, streets, water, parks) into data/basemap. Takes a few minutes.
# A running server picks the files up without a restart: reload the page.
set -euo pipefail
cd "$(dirname "$0")/.."

# The dev image has Python but neither pip nor ensurepip, so fetch a pinned pip wheel from PyPI
# (checksum verified) and install into a local environment without system packages.
PIP_URL="https://files.pythonhosted.org/packages/81/58/267b69da183283de67d6f1567dca30b7725f556a5a96451a096e426097e4/pip-26.3.1-py3-none-any.whl"
PIP_SHA256="5a08f47025d7d2502ca1434017098ba9ad26ab253cbfde8065aa4accc0d22afb"
basemap() {
  local wheel=".venv/$(basename "$PIP_URL")"
  python3 -m venv --clear --without-pip .venv \
    && curl -fsSL -o "$wheel" "$PIP_URL" \
    && echo "$PIP_SHA256  $wheel" | sha256sum -c - \
    && .venv/bin/python "$wheel/pip" install -q -r tools/geodata/requirements.txt \
    && .venv/bin/python tools/geodata/build_basemap.py \
    && rm -rf data/raw
}
basemap
echo "Basemap built. Reload the app."
