# Stoop Saver — grocery deals near Canarsie (ZIP 11236)

A phone-first installable web app (PWA) for comparing supermarket deals. Separate from the transit app in this repository.

> **Status, 2026-12-24:** the store list is real. **No circular is read automatically and no deals ship with the app.**
> Deals appear when you type them in from a circular or import a CSV (**You → Open a CSV file**). See [docs/SOURCES.md](docs/SOURCES.md).

## Run
```bash
cd grocery
npm ci
npm run build && npm run preview -- --host   # http://localhost:4173
npm test
npm run e2e      # needs the preview server running
```
`npm run registry` rebuilds the store list from data.ny.gov. `npm run ingest` publishes `data/manual/*.csv` and checks sources.

## Put it on your phone
`.github/workflows/grocery-pages.yml` publishes to GitHub Pages on each push that changes `grocery/`.
Setup (done once): Pages source set to **GitHub Actions**, and this branch allowed in the `github-pages` environment. Open
<https://jessemaynard.github.io/it-one/> in Chrome on Android and choose **Add to Home screen**.

## What it does
Store map and list (your own store list, or everything within 1/3/5/10 miles) · deal explorer with filters · unit prices, BOGO, multi-buy, limits, coupons, memberships ·
side-by-side comparison, price history and deal score · shopping list with one-store and multi-store plans ·
household settings and plain-English preferences · your own photos/PDFs of circulars · light and dark.

Personal settings, lists, entries and uploads stay in the browser.

[Architecture](docs/ARCHITECTURE.md) · [Sources](docs/SOURCES.md) · [Roadmap and limitations](docs/ROADMAP.md) · [Test results](docs/TEST_RESULTS.md)

## Circulars

- **Automatic:** `npm run ingest` reads the weekly ads for Ideal Food Basket (1871 Rockaway Pkwy) and America's Food Basket (1380 Rockaway Pkwy). See `docs/SOURCES.md`.
- **Your own PDFs and photos:** open a store, add the file, tap **Read text**, then tap a price or a line to fill the deal form. Files stay on the device. PDFs with their own text are read directly; photos and scanned pages use on-device character recognition, which often misses or misreads large stylised prices. Nothing is saved as a deal until you confirm it.
