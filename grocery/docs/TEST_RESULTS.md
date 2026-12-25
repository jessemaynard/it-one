# Test results — 2026-12-24

- `npm test`: 18 passed (pricing, matching, scoring, optimizer, dates, CSV, preferences, calendar).
- `tsc --noEmit` and `vite build`: pass. The map chunk is about 1 MB (270 KB gzipped) and loads only on the Stores tab.
- `npm run e2e` (Chromium emulating a Pixel 7): pass — empty state, store list, CSV import, preferences, list plan, comparison, no sideways scroll, no page errors. Its deals are test values that exist only in that browser session.
- Map with live OpenFreeMap tiles: checked by screenshot.
- `npm run registry` against live data.ny.gov: 356 stores.
- One-off check with a private 160-row transcription of the Food Way Georgetowne 12/25–12/31 circular (not committed): all rows imported, re-import added none, the list plan priced 11 of 12 staples. Rows were read from page images by an AI and not independently checked.
- Published site (emulated Pixel 7): loads, service worker active, map draws, CSV import works, no page errors or failed requests.
- **Not tested:** any retailer integration (none exists), a physical Android phone, PWA installation, offline use.
