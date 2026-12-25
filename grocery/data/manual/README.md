Put circular deals here as `*.csv`, then run `npm run ingest`. Only enter prices you have
seen in a real advertisement or on a shelf, and say where in `source`.

    store_id,title,brand,size,unit,price,qty,must_buy_all,regular_price,coupon,membership,limit,valid_from,valid_to,source,min_spend

- `store_id`: from `public/data/stores.json`; several separated by `;`
- `unit`: lb, oz, floz, gal, qt, l, ml, g, kg, ct, dozen, or `per_lb` for a price per pound
- `qty` > 1 means "qty for price"; `must_buy_all` = yes or no; blank if the ad does not say (the app then assumes yes). With `per_lb`, `qty` is the minimum pounds (a 3 lb family pack)
- dates are `YYYY-MM-DD` (New York), both inclusive
