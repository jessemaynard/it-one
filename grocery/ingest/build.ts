// Merges hand-entered circular CSVs into the published archive and records source health.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseCsv } from '../src/core/csv.ts';
import { fetchBranch } from './appcard.ts';
import { fetchFlippStore } from './flipp.ts';
import { SOURCES } from '../src/core/sources.ts';
import type { Offer, SourceStatus } from '../src/core/types.ts';

const root = new URL('../', import.meta.url);
const read = <T>(p: string, fallback: T): T => existsSync(new URL(p, root)) ? JSON.parse(readFileSync(new URL(p, root), 'utf8')) : fallback;

const { stores } = read('public/data/stores.json', { stores: [] as any[] });
const now = new Date().toISOString();
// Expired offers stay in the archive: they are the price history.
const archive = new Map(read('public/data/offers.json', { offers: [] as Offer[] }).offers.map((o) => [o.id, o]));
const errors: string[] = [];
for (const file of readdirSync(new URL('data/manual/', root)).filter((f) => f.endsWith('.csv'))) {
  const r = parseCsv(readFileSync(new URL(`data/manual/${file}`, root), 'utf8'), stores, now);
  errors.push(...r.errors.map((e) => `${file} ${e}`));
  for (const o of r.offers) archive.set(o.id, archive.get(o.id) ?? o);
}

// Automatic adapters. A failure keeps the archived offers and is shown as the source's status.
const CTOWN = 'https://www.ctownsupermarkets.com/weekly-circular?store_code=U41-135&store_zip=11236&store_state=NY';
const ADAPTERS = [
  { chain: "America's Food Basket", storeId: '756028', fetch: () => fetchBranch('americas-food-basket', '1380 Rockaway Parkway', '756028') },
  { chain: 'Ideal Food Basket', storeId: '618601', fetch: () => fetchBranch('ideal-food-basket', '1871 Rockaway Pkwy', '618601') },
  { chain: 'CTown', storeId: '764653', fetch: () => fetchFlippStore(CTOWN, '11236', '7812 Flatlands', '764653') },
];
const adapted = new Map<string, boolean>();
for (const a of ADAPTERS) {
  try {
    const r = await a.fetch();
    if (!r.offers.length) throw new Error('page had no items');
    const { validFrom, validTo } = r.offers[0];
    // replace this store's copy of the same ad period, so corrections do not pile up
    for (const [id, o] of archive) if (o.storeIds[0] === a.storeId && o.validFrom === validFrom && o.source.kind === 'web') archive.delete(id);
    for (const o of r.offers) archive.set(o.id, o);
    adapted.set(a.chain, true);
    console.log(`${a.chain}: ${r.offers.length} offers ${validFrom}..${validTo}, ${r.unread} unreadable`);
  } catch (e) {
    adapted.set(a.chain, false);
    console.warn(`${a.chain}: ${(e as Error).message}`);
  }
}

const previous = new Map(read('public/data/sources.json', { sources: [] as SourceStatus[] }).sources.map((s) => [s.chain, s]));
const sources: SourceStatus[] = await Promise.all(SOURCES.map(async (s) => {
  let status: SourceStatus['status'] = 'manual_only';
  let lastSuccess = previous.get(s.chain)?.lastSuccess ?? null;
  let lastAttempt: string | null = null;
  if (adapted.has(s.chain)) {
    lastAttempt = now;
    status = adapted.get(s.chain) ? 'ok' : 'failed';
    if (status === 'ok') lastSuccess = now;
  } else if (s.url && !s.noAutomation) {
    lastAttempt = now;
    // Reachability only: no page content is extracted until an adapter exists for the chain.
    try {
      const res = await fetch(s.url, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'grocery-source-check' } });
      if (res.ok) lastSuccess = now; else status = 'failed';
      await res.body?.cancel();
    } catch { status = 'blocked'; }
  }
  return { ...s, status, lastSuccess, lastAttempt };
}));

writeFileSync(new URL('public/data/offers.json', root), JSON.stringify({ builtAt: now, offers: [...archive.values()] }));
writeFileSync(new URL('public/data/sources.json', root), JSON.stringify({ builtAt: now, sources }));
console.log(`${archive.size} offers; sources: ${sources.map((s) => `${s.chain}=${s.status}`).join(', ')}`);
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
