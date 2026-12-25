import type { Offer, Store, Unit } from './types';
import { stapleFor } from './match';

export const CSV_HEADER = 'store_id,title,brand,size,unit,price,qty,must_buy_all,regular_price,coupon,membership,limit,valid_from,valid_to,source,min_spend';

function split(line: string): string[] {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const UNITS = ['lb', 'oz', 'floz', 'gal', 'qt', 'l', 'ml', 'g', 'kg', 'ct', 'dozen'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Hand-entered or transcribed circular rows. Bad rows are reported, never
 * repaired by guessing. `store_id` may list several ids separated by ";".
 * unit "per_lb" means the price is per pound.
 */
export function parseCsv(text: string, stores: Store[], retrievedAt: string): { offers: Offer[]; errors: string[] } {
  const known = new Set(stores.map((s) => s.id));
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  const offers: Offer[] = [], errors: string[] = [];
  if (!lines.length) return { offers, errors };
  const head = split(lines[0]);
  lines.slice(1).forEach((line, n) => {
    const cells = split(line);
    const r: Record<string, string> = {};
    head.forEach((h, i) => (r[h] = cells[i] ?? ''));
    const fail = (why: string) => errors.push(`row ${n + 2}: ${why}`);
    const storeIds = r.store_id?.split(';').map((s) => s.trim()).filter(Boolean) ?? [];
    const price = Number(r.price), qty = r.qty ? Number(r.qty) : 1;
    if (!r.title) return fail('missing title');
    if (!storeIds.length || storeIds.some((s) => !known.has(s))) return fail('unknown store_id');
    if (!(price > 0)) return fail('price must be a positive number');
    if (!Number.isInteger(qty) || qty < 1) return fail('qty must be a whole number');
    if (!DATE.test(r.valid_from) || !DATE.test(r.valid_to) || r.valid_to < r.valid_from) return fail('bad validity dates');
    if (!r.source) return fail('missing source');
    const perLb = r.unit === 'per_lb';
    if (r.unit && !perLb && !UNITS.includes(r.unit)) return fail(`unknown unit ${r.unit}`);
    const size = !perLb && Number(r.size) > 0 && r.unit ? { amount: Number(r.size), unit: r.unit as Unit } : undefined;
    const requires: Offer['requires'] = {};
    if (/^(y|yes|true|1)$/i.test(r.coupon)) requires.coupon = true;
    if (r.membership) requires.membership = r.membership;
    if (perLb && qty > 1) requires.minQty = qty;
    if (Number(r.min_spend) > 0) requires.minSpend = Number(r.min_spend);
    if (Number(r.limit) > 0) requires.limit = Number(r.limit);
    offers.push({
      id: `csv-${storeIds[0]}-${r.valid_from}-${n}-${r.title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      storeIds,
      title: r.title,
      brand: r.brand || undefined,
      category: stapleFor(r.title)?.category ?? 'Other',
      size,
      price: perLb ? { kind: 'per_lb', price }
        : qty > 1 ? { kind: 'multi', qty, total: price, mustBuyAll: r.must_buy_all ? /^(y|yes|true|1)$/i.test(r.must_buy_all) : undefined }
        : { kind: 'each', price },
      regularPrice: Number(r.regular_price) > 0 ? Number(r.regular_price) : undefined,
      requires: Object.keys(requires).length ? requires : undefined,
      validFrom: r.valid_from,
      validTo: r.valid_to,
      source: { kind: 'csv', ref: r.source, retrievedAt, method: 'entered by a person or transcribed; not machine-verified' },
      confidence: 0.8,
      verification: 'unverified',
    });
  });
  return { offers, errors };
}
