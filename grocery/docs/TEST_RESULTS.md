# Test results — 2026-12-24

- `npm test`: 17 passed (pricing, matching, scoring, optimizer, dates, CSV, preferences, calendar).
- `tsc --noEmit` and `vite build`: pass. The map chunk is about 1 MB (270 KB gzipped) and loads only on the Stores tab.
- `npm run e2e` (Chromium emulating a Pixel 7): pass — empty state, store list, CSV import, preferences, list plan, comparison, no sideways scroll, no page errors. Its deals are test values that exist only in that browser session.
- Map with live OpenFreeMap tiles: checked by screenshot.
- `npm run registry` against live data.ny.gov: 356 stores.
- **Not tested:** any retailer integration (none exists), a physical Android phone, PWA installation, offline use.
