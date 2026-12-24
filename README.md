# NYC Transit Live 3D

> A separate grocery-deals app lives in [grocery/](grocery/README.md).

A live 3D map of the New York City subway and Staten Island Railway built on public MTA data.
Not affiliated with or endorsed by the MTA.

- Train positions are derived on the server from GTFS-Realtime feeds and labelled
  **reported**, **estimated**, **schedule-only**, **stale** or **unknown**.
- City (3D buildings), Underground, Transit, 2D, Follow and Cinematic map modes.
- Station arrivals, service alerts, elevator/escalator outages, system overview, favorites,
  commute presets, timetable trip planner, history playback and prediction-accuracy tracking.
- No API keys, paid services or third-party map tiles.

> **Status:** run against the live MTA feeds on 2026-12-21 (late evening, New York). Train positions are
> inferences that have not been compared with the real railway. See
> [docs/ACCURACY_AND_LIMITATIONS.md](docs/ACCURACY_AND_LIMITATIONS.md).

## Commute and Brooklyn buses

Open **Commute**, set Home and Work (your location, a tap on the map, or a station or bus stop) and pick **To work** or **To home**. Trips combine walking, the B6, B6 Limited, B82 and B82 SBS buses, and the subway. Both places are stored only in your browser; they are sent to your own server to plan a trip and are not saved there.

**Which part of the train:** each subway ride says whether to sit near the front, middle or back, from the position of the street exit closest to where you are going next. It is an estimate: the MTA publishes no stair positions on platforms, and there is no data at all for transfers. Once you know the best car and door, save it on the trip and it is shown from then on.

Without a key, bus times are the timetable and no buses are drawn. For live buses, get a free MTA Bus Time API key (<https://bustime.mta.info/wiki/Developers/Index>) and give it to the server as `MTA_BUS_KEY`:

- Codespaces: repository **Settings → Secrets and variables → Codespaces → New repository secret**, name `MTA_BUS_KEY`, then restart the codespace.
- Docker or local: `MTA_BUS_KEY=your-key docker compose up` (or `npm start`). Never commit the key.

## Requirements
Node.js 22.13 or newer. Python 3.11+ only to build the basemap. About 1 GB free memory for the server.

## Run locally
```bash
npm ci
npm run data        # static GTFS + station metadata (about 25 MB)

# optional: buildings, streets, water and parks (downloads about 400 MB, once)
python3 -m venv .venv && . .venv/bin/activate
pip install -r tools/geodata/requirements.txt
python tools/geodata/build_basemap.py
npm run data        # no-op for existing data; restart the server afterwards

npm run build       # web app
npm start           # http://127.0.0.1:8787
```
Development with hot reload: `npm run dev` (web on the Vite port, API on 8787).

The computer running the server needs outbound HTTPS to `api-endpoint.mta.info`,
`rrgtfsfeeds.s3.amazonaws.com` and `data.ny.gov`. Behind an HTTP proxy, set `NODE_USE_ENV_PROXY=1`.

## Try it on a phone (GitHub Codespaces)
Create a codespace for this branch (**Code → Codespaces** on GitHub). `.devcontainer/` installs, builds and
starts the app, then prints an `https://…-8787.app.github.dev/` address. The port is private: the phone's
browser must be signed in to the same GitHub account. The codespace stops when idle, so this is for
testing, not permanent hosting. Stop or delete it when done, to save your free allowance.
To restart the app: `bash .devcontainer/start.sh` (log: `server.log`).

## Docker
```bash
docker compose up --build              # includes the basemap
BASEMAP=0 docker compose up --build    # quicker build, no buildings/streets
```
The port is published on localhost only.

## Production
Run the image behind a TLS reverse proxy (Caddy, nginx, a cloud load balancer). The proxy must not
buffer `/api/stream`. Run **one** instance: the live state is in process memory. Keep the `history`
volume if playback and accuracy statistics should survive restarts. Before publishing it, read the
MTA developer terms and keep the on-screen attribution.

Configuration is through environment variables; see [.env.example](.env.example).

## Test
```bash
npm test            # unit and integration tests
npm run typecheck
E2E_URL=http://127.0.0.1:8787 npm run e2e   # browser smoke test; needs a running server and Chromium
```
To try the whole app without the live feeds, use the clearly labelled test feed:
```bash
npx tsx apps/server/test/fixture/feed-server.ts &
MTA_BASE_URL=http://127.0.0.1:8790 npm start     # the UI shows a TEST DATA banner
```

## Documentation
[Architecture](docs/ARCHITECTURE.md) · [Data sources](docs/DATA_SOURCES.md) ·
[Research report](docs/RESEARCH.md) · [Accuracy and limitations](docs/ACCURACY_AND_LIMITATIONS.md) ·
[Performance](docs/PERFORMANCE.md) · [QA report](docs/QA_REPORT.md) ·
[Interfaces](docs/INTERFACES.md) · [Roadmap](docs/ROADMAP.md) · [Basemap](tools/geodata/README.md)
