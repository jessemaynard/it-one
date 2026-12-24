# Architecture

A static PWA plus small Node scripts. No server or database.

| Part | Where |
|---|---|
| Pricing, matching, scoring, optimizer, calendar, CSV | `src/core/` (pure TypeScript) |
| Screens | `src/ui/` (React) |
| Map | MapLibre with OpenFreeMap tiles |
| Store registry | `ingest/registry.ts` → `public/data/stores.json` |
| Deal archive and source health | `ingest/build.ts` → `public/data/offers.json`, `sources.json` |
| Personal data | localStorage and IndexedDB on the device |

**Why not Next.js, FastAPI and PostgreSQL:** there is one household, a few hundred stores and weekly data. Static files cost nothing to host and keep preferences on the phone. A server becomes necessary for push notifications, family sharing or automated extraction needing a private key. `src/core` can move to it unchanged.

**Deal score (0–100):** discount from a printed regular price (weight 30), unit price against other current stores (35), against 3+ past ads (35). Thin evidence is pulled toward 50; requirements and low confidence reduce it. No signal means no score.

**Optimizer:** coverage first, then goods plus estimated travel, over store combinations up to your limit. Minimum-spend offers are left out. Beyond a purchase limit no shelf price is guessed.

**Android:** install as a PWA. A Capacitor wrapper (APK) is not built.
