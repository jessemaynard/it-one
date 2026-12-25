import { describe, expect, it } from 'vitest';
import { parseFinePrint, parsePrice, parseSize, parseViewer } from '../ingest/appcard';

// Invented markup in the viewer's shape; not a real advertisement.
const item = (id: string, name: string, prefix: string, price: string, details = '') =>
  `<a class="item" data-item-id="${id}" data-department="Dairy" data-name="${name}" data-prefix="${prefix}" data-price="${price}" data-details="${details}" href="#item-${id}">x</a>`;

describe('weekly-ad viewer adapter', () => {
  it('reads each price shape and rejects what it does not know', () => {
    expect(parsePrice('4/$5')).toEqual({ kind: 'multi', qty: 4, total: 5 });
    expect(parsePrice('69¢/lb')).toEqual({ kind: 'per_lb', price: 0.69 });
    expect(parsePrice('$2.19 Lb')).toEqual({ kind: 'per_lb', price: 2.19 });
    expect(parsePrice('$2.99 ea')).toEqual({ kind: 'each', price: 2.99 });
    expect(parsePrice('Buy one get one')).toBeNull();
  });
  it('keeps purchase conditions', () => {
    expect(parseFinePrint('With an Additional $75 Purchase, Limit 2 Offers Per Customer', { kind: 'multi', qty: 2, total: 5 })).toEqual({ minSpend: 75, limit: 4 });
    expect(parseFinePrint('With a minimum purchase of $99. $2.19 lb without a purchase', { kind: 'per_lb', price: 1 })).toEqual({ minSpend: 99 });
  });
  it('gives a size only when there is exactly one', () => {
    expect(parseSize('Part Skim, 32 oz')).toEqual({ amount: 32, unit: 'oz' });
    expect(parseSize('12-16 oz')).toBeUndefined();
    expect(parseSize('20 oz or 15.25 oz')).toBeUndefined();
  });
  it('builds offers with the ad dates and without doubled brands', () => {
    const r = parseViewer(`Weekly Ad 12/11/2026 - 12/25/2026 ${item('1', 'Acme Ricotta', 'Acme', '$4.99', '32 oz')}${item('2', 'Salmon Fillets', 'Fresh', '$9/lb')}${item('3', 'Thing', '', 'ask')}`, 's1', 'u', 'now');
    expect(r).toMatchObject({ validFrom: '2026-12-11', validTo: '2026-12-25', unread: 1 });
    expect(r.offers.map((o) => [o.brand, o.title])).toEqual([['Acme', 'Ricotta'], [undefined, 'Fresh Salmon Fillets']]);
  });
});
