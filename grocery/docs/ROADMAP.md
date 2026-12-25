# Roadmap, assignments and limitations

| Item | State | Workstream |
|---|---|---|
| Store registry | done | discovery |
| Source research | partial: unverified | API and source discovery |
| Manual ingestion (form, CSV, uploads) | done | extraction |
| Automated adapters | **none**: no source found that both permits it and was reachable | extraction |
| PDF / image OCR | not in the app; one circular transcribed by hand | extraction |
| Calendar from observed ads | done; needs data over several weeks | calendar |
| Matching, unit price, score, history, optimizer | done for typed data; matching is keyword-based | comparison, savings, optimization |
| Unit tests and phone-size browser test | done | quality |
| Scheduled ingestion, retries, holiday frequency | not started | quality |
| Hosting | GitHub Pages, via `.github/workflows/grocery-pages.yml` | — |
| Notifications, receipts, barcodes, pantry, meal plans | later | — |
| APK | later | — |

## Known limitations
- No prices until you enter or import them.
- Deals you enter exist only in that browser. Export them as a backup.
- Uploaded circulars are viewed, not read by the app.
- Distances are straight lines; travel cost is a rough estimate.
- Some licence records look stale or wrong (for example implausible floor areas, which are hidden).
- Allergy and avoid-food filters match words only.
- Map tiles need a connection.
