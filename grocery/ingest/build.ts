// Merges hand-entered circular CSVs into the published archive and records source health.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseCsv } from '../src/core/csv.ts';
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

const previous = new Map(read('public/data/sources.json', { sources: [] as SourceStatus[] }).sources.map((s) => [s.chain, s]));
const sources: SourceStatus[] = await Promise.all(SOURCES.map(async (s) => {
  let status: SourceStatus['status'] = 'manual_only';
  let lastSuccess = previous.get(s.chain)?.lastSuccess ?? null;
  let lastAttempt: string | null = null;
  if (s.url && !s.noAutomation) {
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
