// Reads a store's weekly ad from AppCard's public circular viewer, which publishes each
// item's name, price and fine print as data attributes. Only used for retailers whose
// terms do not forbid it (see docs/SOURCES.md).
import type { Offer, PriceSpec, Unit } from '../src/core/types.ts';

export const APPCARD = 'https://circulars.appcard.com';

const decode = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export function parsePrice(text: string): PriceSpec | null {
  const t = text.trim().toLowerCase();
  const multi = t.match(/^(\d+)\s*\/\s*\$(\d+(?:\.\d{2})?)$/);
  if (multi) return { kind: 'multi', qty: Number(multi[1]), total: Number(multi[2]) };
  const one = t.match(/^(?:\$(\d+(?:\.\d{1,2})?)|(\d+)¢)\s*(\/?\s*lb|ea)?\.?$/);
  if (!one) return null;
  const price = one[1] ? Number(one[1]) : Number(one[2]) / 100;
  return price > 0 ? { kind: one[3]?.includes('lb') ? 'per_lb' : 'each', price } : null;
}

export function parseFinePrint(details: string, price: PriceSpec): Offer['requires'] {
  const t = details.replace(/\s+/g, ' ');
  const r: NonNullable<Offer['requires']> = {};
  const spend = t.match(/(?:additional|minimum)\b[^$]{0,30}\$(\d+)/i) ?? t.match(/\$(\d+)\s+(?:additional\s+)?purchase/i);
  if (spend) r.minSpend = Number(spend[1]);
  const limit = t.match(/limit\s+(\d+)\s*(offers?)?/i);
  if (limit) r.limit = Number(limit[1]) * (limit[2] && price.kind === 'multi' ? price.qty : 1);
  if (/digital coupon|e-?coupon|clip(ped)? coupon/i.test(t)) r.coupon = true;
  return Object.keys(r).length ? r : undefined;
}

/** A package size only when the ad names exactly one; ranges and alternatives give none. */
export function parseSize(details: string): Offer['size'] {
  const t = details.replace(/\s+/g, ' ').replace(/(with (a|an) |additional quantities).*$/i, '');
  if (/\d\s*-\s*\d/.test(t)) return undefined;
  const found = new Set([...t.matchAll(/(\d+(?:\.\d+)?)\s*(fl\.? ?oz|oz|lb|ct|gal(?:lon)?|liter|ml|dozen)\b/gi)].map((m) => {
    const u = m[2].toLowerCase();
    const unit: Unit = u.startsWith('fl') ? 'floz' : u.startsWith('gal') ? 'gal' : u === 'liter' ? 'l' : (u as Unit);
    return `${Number(m[1])} ${unit}`;
  }));
  if (found.size !== 1) return undefined;
  const [amount, unit] = [...found][0].split(' ');
  return { amount: Number(amount), unit: unit as Unit };
}

const DESCRIPTOR = /^(fresh|usa|imported|frozen|organic|fancy|local|premium)\b/i;

/** Returns the ad's offers and how many items had a price we could not read. */
export function parseViewer(html: string, storeId: string, url: string, retrievedAt: string) {
  const period = html.match(/Weekly Ad\s+(\d{1,2})\/(\d{1,2})\/(\d{4})\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!period) throw new Error('no validity dates on the page');
  const iso = (m: string, d: string, y: string) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const validFrom = iso(period[1], period[2], period[3]), validTo = iso(period[4], period[5], period[6]);
  const offers = new Map<string, Offer>();
  let unread = 0;
  for (const m of html.matchAll(/<a class="item"\s([\s\S]*?)href="#item/g)) {
    const a: Record<string, string> = {};
    for (const [, k, v] of m[1].matchAll(/data-([a-z-]+)="([^"]*)"/g)) a[k] = decode(v).replace(/\s+/g, ' ').trim();
    const price = parsePrice(a.price ?? '');
    if (!a.name || !a['item-id'] || !price) { unread++; continue; }
    const prefix = a.prefix ?? '';
    const brand = prefix && !DESCRIPTOR.test(prefix) ? prefix : undefined;
    let title = a.name;
    if (brand && title.toLowerCase().startsWith(brand.toLowerCase() + ' ')) title = title.slice(brand.length + 1);
    if (prefix && !brand && !title.toLowerCase().includes(prefix.toLowerCase())) title = `${prefix} ${title}`;
    const details = a.details ?? '';
    offers.set(`${title}|${brand}|${a.price}|${details}`, {
      id: `appcard-${a['item-id']}`,
      storeIds: [storeId],
      title,
      brand,
      category: a.department || 'Other',
      size: price.kind === 'per_lb' ? undefined : parseSize(details),
      price,
      requires: parseFinePrint(details, price),
      validFrom, validTo,
      source: { kind: 'web', ref: url, retrievedAt, method: `read automatically from the store's weekly-ad viewer${details ? `; fine print: ${details}` : ''}` },
      confidence: 0.95,
      verification: 'unverified',
    });
  }
  return { offers: [...offers.values()], unread, validFrom, validTo };
}

const get = async (url: string) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000), headers: { 'user-agent': 'grocery-deals (personal use)' } });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.text();
};

/** Finds the branch by street address, so a changed branch number cannot point at another store. */
export async function fetchBranch(slug: string, street: string, storeId: string) {
  const index = await get(`${APPCARD}/${slug}`);
  const at = index.indexOf(street);
  const path = at >= 0 ? index.slice(at, at + 2500).match(new RegExp(`href="(/${slug}/latest/b/\\d+/)"`))?.[1] : undefined;
  if (!path) throw new Error(`${slug}: no store at ${street}`);
  const url = APPCARD + path;
  return { url, ...parseViewer(await get(url), storeId, url, new Date().toISOString()) };
}
