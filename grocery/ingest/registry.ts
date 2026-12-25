// Builds public/data/stores.json from NY State's "Retail Food Stores" licence list.
import { writeFileSync } from 'node:fs';
import { miles } from '../src/core/geo.ts';
import type { Store } from '../src/core/types.ts';

const CENTER = { lat: 40.6397, lon: -73.901 }; // approximate centre of ZIP 11236
const CHAINS: [string, RegExp][] = [
  ['CTown', /\bC[ -]?TOWN\b/], ["America's Food Basket", /AMERICA'?S FOOD BA/], ['Foodtown', /FOODTOWN/],
  ['Food Way', /\bFOOD ?WAY\b/], ["BJ's", /\bBJ'?S WHOLESALE|^BJ'?S\b/], ['Key Food', /KEY ?FOOD/], ['Food Bazaar', /FOOD BAZAAR/],
  ['Fine Fare', /FINE ?FARE/], ['ShopRite', /SHOP ?RITE/], ['Western Beef', /WESTERN BEEF/], ['Stop & Shop', /STOP ?(&|AND) ?SHOP/],
  ['Aldi', /\bALDI\b/], ['Lidl', /\bLIDL\b/], ['Associated', /\bASSOCIATED\b/], ['Bravo', /\bBRAVO\b/], ['Food Universe', /FOOD UNIVERSE/],
  ['Costco', /\bCOSTCO\b/], ["Trader Joe's", /TRADER JOE/], ['Met Foods', /\bMET ?(FOOD|FRESH)/], ['Pioneer', /\bPIONEER\b/],
];
// Licences the owner reports as out of date. 615555: Bravo, 7924 Flatlands Ave (the shop moved; C-Town is at 7812).
const STALE = new Set(['615555']);
const MEMBERSHIP = new Set(["BJ's", 'Costco']);
const GROCER = /SUPERMARKET|SUPER MARKET|MARKET|FOOD|MEAT|FARM|FRESH|PRODUCE/;
const NOT_GROCER = /PHARM|DRUG|CVS|RITE AID|WALGREEN|DOLLAR|99 ?C|DELI|DONUT|BEER|SMOKE|GAS|MOBIL|BP\b|SUNOCO|SHELL|CANDY|LIQUOR|WINE|BAKERY|PIZZA|PET\b|BEAUTY/;

const url = new URL('https://data.ny.gov/resource/9a8c-vfzj.json');
url.searchParams.set('$limit', '50000');
url.searchParams.set('$where', `within_circle(georeference,${CENTER.lat},${CENTER.lon},16100)`);
const res = await fetch(url);
if (!res.ok) throw new Error(`data.ny.gov ${res.status}`);
const rows = (await res.json()) as Record<string, any>[];

// Some licences have no coordinates, which the radius query drops. Geocode Brooklyn chain stores among them.
const missing = new URL(url.origin + url.pathname);
missing.searchParams.set('$limit', '50000');
missing.searchParams.set('$where', "georeference IS NULL AND upper(county)='KINGS'");
const more = await fetch(missing);
if (!more.ok) throw new Error(`data.ny.gov ${more.status}`);
for (const r of (await more.json()) as Record<string, any>[]) {
  const name = String(r.dba_name || r.entity_name || '').toUpperCase();
  if (!CHAINS.some(([, re]) => re.test(name))) continue;
  const street = `${r.street_number ?? ''} ${String(r.street_name ?? '').replace(/#+/g, '')}`.trim();
  const found = await fetch(`https://geosearch.planninglabs.nyc/v2/search?size=1&text=${encodeURIComponent(`${street}, Brooklyn ${r.zip_code}`)}`);
  const hit = found.ok ? (await found.json() as any).features?.[0] : null;
  // accept only a match on the same house number
  if (hit && hit.properties.housenumber === String(r.street_number)) rows.push({ ...r, georeference: hit.geometry });
}

const title = (s: string) => s.toLowerCase().replace(/(^|[\s\-&/])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/\bBj'?s\b/i, "BJ's").replace(/'S\b/g, "'s");
const stores: Store[] = [];
for (const r of rows) {
  const name = String(r.dba_name || r.entity_name || '').trim();
  const upper = name.toUpperCase();
  const sqft = Number(r.square_footage) || 0;
  const [lon, lat] = r.georeference?.coordinates ?? [];
  if (!lat || !String(r.estab_type).includes('A') || STALE.has(String(r.license_number))) continue;
  const chain = CHAINS.find(([, re]) => re.test(upper))?.[0] ?? null;
  const d = miles(CENTER, { lat, lon });
  if (d > 10) continue;
  if (chain ? sqft < 2500 && !MEMBERSHIP.has(chain) : !(d <= 5 && sqft >= 5000 && GROCER.test(upper) && !NOT_GROCER.test(upper))) continue;
  stores.push({
    id: String(r.license_number),
    name: title(name.replace(/\s+#\s*\d+\s*$/, '')),
    chain,
    address: title(`${r.street_number ?? ''} ${r.street_name ?? ''}`.replace(/#+/g, '').replace(/\s+/g, ' ').trim()) + `, ${title(r.city ?? '')}`,
    zip: r.zip_code,
    lat, lon,
    // The source holds some implausible areas (e.g. 200,000 sq ft for a neighbourhood market).
    sqft: sqft > 0 && sqft < 190000 ? sqft : null,
    membershipRequired: chain !== null && MEMBERSHIP.has(chain) || undefined,
  });
}
stores.sort((a, b) => miles(CENTER, a) - miles(CENTER, b));
if (stores.length < 20) throw new Error(`only ${stores.length} stores; refusing to overwrite the registry`);
writeFileSync(new URL('../public/data/stores.json', import.meta.url), JSON.stringify({
  source: 'NY State Department of Agriculture and Markets, Retail Food Stores (data.ny.gov 9a8c-vfzj)',
  retrievedAt: new Date().toISOString(),
  stores,
}));
console.log(`${stores.length} stores (${stores.filter((s) => s.chain).length} chain, ${stores.filter((s) => !s.chain).length} independent)`);
