# Sources

## Store registry (working)
NY State Department of Agriculture and Markets, *Retail Food Stores*, dataset `9a8c-vfzj` on data.ny.gov.
All named chains within 10 miles of 40.6397,-73.9010, plus independents of 5,000+ sq ft within 5 miles (selected by name keywords, so some will be missed or wrong).
Not in the data: opening hours, websites, whether a store is open today.

## Circulars (no automatic adapter)
Checked 2026-12-24. The address list is `src/core/sources.ts`.

| Chain | What was seen | Decision |
|---|---|---|
| Food Way Georgetowne | PDF linked from foodwayshop.com; robots.txt allows all, including AI input. Its footer links to Key Food's terms page, which returned 403 | Read once, by hand, for private use. Prices are not committed to this repository |
| Key Food | Flyer dates and page images in the store page. Terms forbid robots, data mining and extraction tools | No extraction |
| Food Bazaar | AppCard viewer with per-store ads; site terms forbid copying content without consent | No extraction |
| Foodtown, ShopRite, BJ's | Automated requests refused (403 or bot challenge) | Not attempted further |
| CTown | Terms allow personal, non-commercial use and forbid redistribution; `circular.` subdomain answered 406 | Local ad not reached |
| America's Food Basket | Ad sits behind a JavaScript store locator | Local ad not reached |
| Stop & Shop, Western Beef, Bravo, Fine Fare, Associated | Not checked | |

Flipp and Instacart-hosted flyers were not used.

## Adding an adapter
1. Read the site's robots.txt and terms. Stop if automation is not allowed.
2. Save a real page or response and write the parser against it, emitting `Offer` with `storeIds` for only the stores it names.
3. Test against the saved sample, then call it from `ingest/build.ts`.

## Manual route
Open the official ad from a store's page, or photograph the paper circular, upload it there and type the deals. Or use `data/manual/` CSVs.

## Automatic adapters (added 2026-12-25)

| Store | Source | Checked |
|---|---|---|
| Ideal Food Basket, 1871 Rockaway Pkwy | circulars.appcard.com/ideal-food-basket | robots.txt allows; the retailer's terms require lawful use and have no scraping clause |
| America's Food Basket, 1380 Rockaway Pkwy | circulars.appcard.com/americas-food-basket | same |

The viewer links to no terms of its own. The adapter is `ingest/appcard.ts`. It reads each item's name, price and fine print; it does not verify them against the printed page.

Your other stores, same date:

| Store | Result |
|---|---|
| Key Food (3) | Terms forbid scraping and data extraction. Not read. |
| Bravo, 7924 Flatlands | bravosupermarkets.com robots.txt disallows all automated access. |
| C-Town, 7812 Flatlands | Store code U41-135. The ad is shown through Flipp, and C-Town's terms restrict copying. Not read automatically. |
| Food Way, 2149 Ralph | PDF ad on its site; upload and scan it in the app. |
| Farm Meat Market, Asmax | No website found. |

Automatic data refreshes only when the Pages workflow runs (a push, or a manual re-run). GitHub runs scheduled workflows from the default branch only, and this app is not on it.

## Update, 2026-12-25: full automation

The owner states they have the retailers' permission for automated collection and use in this app. That permission is their statement; no written copy is in this repository.

| Store | How it is collected |
|---|---|
| C-Town, 7812 Flatlands | `ingest/flipp.ts` drives the ad viewer on ctownsupermarkets.com in a browser. |
| Food Way, 2149 Ralph | Weekly PDF transcribed by an assistant into `data/manual/foodway-<start date>.csv`. Not checked by a person. |
| Key Food | The site blocks automated requests (403). Not collected. |
| BJ's | The site refuses automated requests (403). Not collected. |
| Bravo, 7924 Flatlands | Not listed in Bravo's ad viewer. |

This replaces the C-Town and Food Way rows in the tables above.
