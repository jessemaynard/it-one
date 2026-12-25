// Reads a store's weekly ad from the Flipp viewer embedded on the retailer's own site, by
// using the page as a visitor does. Only for retailers that have permitted it (docs/SOURCES.md).
import { chromium } from 'playwright';
import type { Offer, PriceSpec } from '../src/core/types.ts';

export interface FlippItem {
  id: number; name: string; brand?: string | null; description?: string | null; disclaimer_text?: string | null;
  sale_story?: string | null; price_text?: string | null; pre_price_text?: string | null; post_price_text?: string | null;
  valid_from: string; valid_to: string; categories?: string[];
}

/** Items without one clear price (buy-one-get-one, percent off) are counted, not guessed. */
export function parseItems(items: FlippItem[], storeId: string, url: string, retrievedAt: string) {
  const offers: Offer[] = [];
  let unread = 0;
  for (const x of items) {
    const amount = (x.price_text ?? '').trim().replace(/^\$/, '');
    const pre = (x.pre_price_text ?? '').trim();
    const multi = pre.match(/^(\d+)\s*for$/i);
    if (x.sale_story || !/^\d+(\.\d\d?)?$/.test(amount) || !(Number(amount) > 0) || (pre && !multi)) { unread++; continue; }
    const perLb = /^lb\.?$/i.test((x.post_price_text ?? '').trim());
    const price: PriceSpec = multi ? { kind: 'multi', qty: Number(multi[1]), total: Number(amount) }
      : { kind: perLb ? 'per_lb' : 'each', price: Number(amount) };
    const fine = `${x.description ?? ''} ${x.disclaimer_text ?? ''}`.replace(/\s+/g, ' ').trim();
    const limit = fine.match(/limit\s+(\d+)/i);
    offers.push({
      id: `flipp-${x.id}`,
      storeIds: [storeId],
      title: x.name.trim(),
      brand: x.brand || undefined,
      category: x.categories?.[0] ?? 'Other',
      price,
      requires: limit ? { limit: Number(limit[1]) * (price.kind === 'multi' ? price.qty : 1) } : undefined,
      validFrom: x.valid_from, validTo: x.valid_to,
      source: { kind: 'web', ref: url, retrievedAt, method: `read automatically from the store's weekly-ad viewer${fine ? `; fine print: ${fine}` : ''}` },
      confidence: 0.95,
      verification: 'unverified',
    });
  }
  return { offers, unread };
}

/** Picks the store by street address; fails rather than taking another branch's ad. */
export async function fetchFlippStore(url: string, zip: string, street: string, storeId: string) {
  const proxy = process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {};
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ ...proxy, viewport: { width: 1200, height: 1600 } })).newPage();
    const lists: FlippItem[][] = [];
    page.on('response', async (r) => {
      if (/\/publication\/\d+\/products/.test(r.url()) && r.ok()) lists.push(await r.json().catch(() => []));
    });
    const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    if (!res?.ok()) throw new Error(`${url}: ${res?.status()}`);
    let frame;
    for (let i = 0; i < 30 && !frame; i++) {
      await page.waitForTimeout(1000);
      for (const f of page.frames()) if (await f.getByPlaceholder('Enter your ZIP Code').count().catch(() => 0)) frame = f;
    }
    if (!frame) throw new Error('weekly-ad viewer did not load');
    await frame.getByPlaceholder('Enter your ZIP Code').fill(zip);
    await frame.getByRole('button', { name: 'Find Stores' }).click();
    const buttons = frame.getByRole('button', { name: /Select/ });
    await buttons.first().waitFor({ timeout: 30_000 });
    const entries = (await frame.locator('body').innerText()).replace(/\n+/g, ' | ').split(' | Select');
    const at = entries.findIndex((e) => e.toLowerCase().includes(street.toLowerCase()));
    if (at < 0) throw new Error(`no store at ${street}`);
    await buttons.nth(at).click();
    for (let i = 0; i < 30 && !lists.length; i++) await page.waitForTimeout(1000);
    await page.waitForTimeout(3000);
    if (!lists.length) throw new Error('no item list arrived');
    const items = [...new Map(lists.flat().map((x) => [x.id, x])).values()];
    return parseItems(items, storeId, url, new Date().toISOString());
  } finally {
    await browser.close();
  }
}
