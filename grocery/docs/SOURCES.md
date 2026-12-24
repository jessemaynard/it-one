# Sources

## Store registry (working)
NY State Department of Agriculture and Markets, *Retail Food Stores*, dataset `9a8c-vfzj` on data.ny.gov.
All named chains within 10 miles of 40.6397,-73.9010, plus independents of 5,000+ sq ft within 5 miles (selected by name keywords, so some will be missed or wrong).
Not in the data: opening hours, websites, whether a store is open today.

## Circulars (not working yet)
The registry of addresses and reported cycles is `src/core/sources.ts`. It comes from web-search summaries on 2026-12-24.
**No retailer page, robots.txt or terms page was read in full**: the build environment's network does not allow those hosts.

- Key Food and Foodtown: search summaries of their terms forbid scraping or robots. Treated as manual-entry only.
- Food Bazaar: terms need a full read before any automation.
- Flipp: not used; no permission or documented public API verified.

## Adding an adapter
1. Read the site's robots.txt and terms. Stop if automation is not allowed.
2. Save a real page or response and write the parser against it, emitting `Offer` with `storeIds` for only the stores it names.
3. Test against the saved sample, then call it from `ingest/build.ts`.

## Manual route
Open the official ad from a store's page, or photograph the paper circular, upload it there and type the deals. Or use `data/manual/` CSVs.
