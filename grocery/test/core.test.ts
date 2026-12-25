import { describe, expect, it } from 'vitest';
import type { Offer, Store } from '../src/core/types';
import { costFor, discountPct, unitPrice } from '../src/core/pricing';
import { matches, matchLevel } from '../src/core/match';
import { dealScore } from '../src/core/score';
import { optimize } from '../src/core/optimize';
import { nyToday, phase } from '../src/core/dates';
import { parseCsv, CSV_HEADER } from '../src/core/csv';
import { addStoreOnce, removeStoresOnce } from '../src/ui/state';
import { suggest } from '../src/core/scan';
import { parsePreferences } from '../src/core/preferences';
import { observedCycles } from '../src/core/calendar';
import { DEFAULT_HOUSEHOLD, DEFAULT_MY_STORES } from '../src/ui/state';
import registry from '../public/data/stores.json';

// Test fixtures only: these stores and prices are made up and never shipped.
const store = (id: string, lon = -73.901): Store => ({ id, name: id, chain: null, address: '1 Test St', zip: '11236', lat: 40.6397, lon, sqft: null });
const offer = (id: string, at: string, title: string, price: Offer['price'], extra: Partial<Offer> = {}): Offer => ({
  id, storeIds: [at], title, category: 'x', price, validFrom: '2026-12-21', validTo: '2026-12-27',
  source: { kind: 'manual', ref: 'test', retrievedAt: '2026-12-21T00:00:00Z', method: 'test' }, confidence: 1, verification: 'unverified', ...extra,
});
const TODAY = '2026-12-24';

describe('pricing', () => {
  it('unit price converts ounces to pounds', () => {
    expect(unitPrice(offer('a', 's', 'Rice', { kind: 'each', price: 2 }, { size: { amount: 32, unit: 'oz' } }))).toEqual({ value: 1, per: 'lb' });
  });
  it('BOGO costs the full price for one and nothing extra for the second', () => {
    const o = offer('a', 's', 'Eggs', { kind: 'bogo', price: 4, buy: 1, get: 1, percentOff: 100 });
    expect(costFor(o, 1)).toEqual({ cost: 4, qty: 2 });
    expect(costFor(o, 3)).toEqual({ cost: 8, qty: 4 });
  });
  it('BOGO half off keeps one at full price', () => {
    expect(costFor(offer('a', 's', 'Eggs', { kind: 'bogo', price: 4, buy: 1, get: 1, percentOff: 50 }), 1)).toEqual({ cost: 4, qty: 1 });
  });
  it('must-buy multiples round quantity up; optional ones do not', () => {
    expect(costFor(offer('a', 's', 'x', { kind: 'multi', qty: 3, total: 9, mustBuyAll: true }), 4)).toEqual({ cost: 18, qty: 6 });
    expect(costFor(offer('a', 's', 'x', { kind: 'multi', qty: 3, total: 9, mustBuyAll: false }), 4)).toEqual({ cost: 12, qty: 4 });
  });
  it('a minimum weight is charged in full', () => {
    expect(costFor(offer('a', 's', 'x', { kind: 'per_lb', price: 7 }, { requires: { minQty: 3 } }), 1)).toEqual({ cost: 21, qty: 3 });
  });
  it('a limit is not silently exceeded', () => {
    expect(costFor(offer('a', 's', 'x', { kind: 'each', price: 1 }, { requires: { limit: 2 } }), 3)).toBeNull();
  });
  it('no discount without an advertised regular price', () => {
    expect(discountPct(offer('a', 's', 'x', { kind: 'each', price: 1 }))).toBeNull();
    expect(discountPct(offer('a', 's', 'x', { kind: 'each', price: 3 }, { regularPrice: 4 }))).toBe(25);
  });
});

describe('matching and scoring', () => {
  it('keeps look-alikes apart', () => {
    expect(matches('chicken breast', offer('a', 's', 'Boneless Chicken Breast', { kind: 'per_lb', price: 2 }))).toBe(true);
    expect(matches('chicken breast', offer('a', 's', 'Chicken Breast Nuggets', { kind: 'each', price: 2 }))).toBe(false);
    expect(matches('milk', offer('a', 's', 'Chocolate Milk', { kind: 'each', price: 2 }))).toBe(false);
    expect(matches('eggs', offer('a', 's', 'Egg Noodles', { kind: 'each', price: 2 }))).toBe(false);
  });
  it('separates exact, size and brand differences', () => {
    const a = offer('a', 's', 'Large Eggs', { kind: 'each', price: 3 }, { brand: 'A', size: { amount: 12, unit: 'ct' } });
    expect(matchLevel(a, { ...a, id: 'b' })).toBe('exact');
    expect(matchLevel(a, { ...a, id: 'b', size: { amount: 18, unit: 'ct' } })).toBe('different size');
    expect(matchLevel(a, { ...a, id: 'b', brand: 'B' })).toBe('other brand');
  });
  it('gives no score without something to compare with', () => {
    const a = offer('a', 's', 'Widget', { kind: 'each', price: 3 });
    expect(dealScore(a, [a], TODAY)).toBeNull();
  });
  it('scores the cheaper competing offer higher', () => {
    const a = offer('a', 's1', 'Ground Beef', { kind: 'per_lb', price: 3 }), b = offer('b', 's2', 'Ground Beef', { kind: 'per_lb', price: 5 });
    expect(dealScore(a, [a, b], TODAY)!.value).toBeGreaterThan(dealScore(b, [a, b], TODAY)!.value);
  });
});

describe('optimizer', () => {
  const stores = [store('near'), store('far', -73.93)];
  const offers = [
    offer('1', 'near', 'Eggs', { kind: 'each', price: 3 }), offer('2', 'near', 'Milk', { kind: 'each', price: 5 }),
    offer('3', 'far', 'Milk', { kind: 'each', price: 4 }), offer('old', 'near', 'Eggs', { kind: 'each', price: 0.5 }, { validFrom: '2026-12-01', validTo: '2026-12-07' }),
  ];
  const list = [{ id: 'e', query: 'eggs', quantity: 1 }, { id: 'm', query: 'milk', quantity: 1 }, { id: 'r', query: 'rice', quantity: 1 }];
  it('ignores expired offers and reports items with no price', () => {
    const p = optimize(list, offers, stores, DEFAULT_HOUSEHOLD, TODAY, 1)!;
    expect(p.goods).toBe(8);
    expect(p.missing.map((m) => m.query)).toEqual(['rice']);
  });
  it('adds a stop only when savings beat travel', () => {
    expect(optimize(list, offers, stores, { ...DEFAULT_HOUSEHOLD, costPerMile: 0 }, TODAY, 2)!.goods).toBe(7);
    expect(optimize(list, offers, stores, { ...DEFAULT_HOUSEHOLD, costPerMile: 5 }, TODAY, 2)!.stores).toHaveLength(1);
  });
  it('excludes memberships the household does not have', () => {
    const m = [offer('1', 'near', 'Eggs', { kind: 'each', price: 1 }, { requires: { membership: "BJ's" } })];
    expect(optimize(list, m, stores, DEFAULT_HOUSEHOLD, TODAY)).toBeNull();
  });
});

describe('dates, csv, preferences, calendar', () => {
  it('uses the New York calendar date', () => {
    expect(nyToday(new Date('2026-12-25T03:00:00Z'))).toBe('2026-12-24');
    expect(phase({ validFrom: '2026-12-25', validTo: '2026-12-31' }, TODAY)).toBe('upcoming');
  });
  it('rejects bad rows instead of guessing', () => {
    const r = parseCsv(`${CSV_HEADER}\ns1,"Eggs, large",,12,ct,2.99,,,,,,,2026-12-21,2026-12-27,flyer p1\nnope,Milk,,,,1,,,,,,,2026-12-21,2026-12-27,x\ns1,Milk,,,,,,,,,,,2026-12-21,2026-12-27,x`, [store('s1')], 'now');
    expect(r.offers).toHaveLength(1);
    expect(r.offers[0].title).toBe('Eggs, large');
    expect(r.errors).toHaveLength(2);
  });
  it('reads a plain-English description', () => {
    const p = parsePreferences('My family regularly purchases chicken breast, eggs, rice, fruit and protein yogurt. No peanuts. We prefer shopping at no more than two stores per week.');
    expect(p.household).toMatchObject({ maxStops: 2, avoid: ['peanuts'] });
    expect(p.items).toEqual(expect.arrayContaining(['chicken breast', 'eggs', 'rice', 'yogurt', 'bananas']));
  });
  it('labels a single week as such', () => {
    expect(observedCycles([offer('1', 's1', 'x', { kind: 'each', price: 1 })], [store('s1')])[0]).toMatchObject({ startDay: 'Monday', endDay: 'Sunday', basis: 'single week' });
  });
});

describe('my stores', () => {
  it('every default store is still in the registry', () => {
    const ids = new Set(registry.stores.map((s) => s.id));
    expect(DEFAULT_MY_STORES.filter((id) => !ids.has(id))).toEqual([]);
  });
});

describe('scan suggestions', () => {
  it('offers only complete prices', () => {
    const s = suggest(['Boneless Chicken  Breasts', '$ 1 99', '2/$5', 'Now $3.49 each', 'w®']);
    expect(s.prices.map((p) => p.label)).toEqual(['2/$5', '$3.49']);
    expect(s.phrases).toContain('Boneless Chicken Breasts');
    expect(s.phrases).not.toContain('w');
  });
});

describe('adding a new default store to a saved list', () => {
  it('adds it once and respects a later removal', () => {
    const m = new Map([['household', JSON.stringify({ myStores: ['1'] })]]);
    const storage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    addStoreOnce('2', storage);
    expect(JSON.parse(m.get('household')!).myStores).toEqual(['1', '2']);
    m.set('household', JSON.stringify({ myStores: ['1'] }));
    addStoreOnce('2', storage);
    expect(JSON.parse(m.get('household')!).myStores).toEqual(['1']);
  });
});

describe('removing stores from a saved list', () => {
  it('removes them once and allows adding one back', () => {
    const m = new Map([['household', JSON.stringify({ myStores: ['1', '2', '3'] })]]);
    const storage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    removeStoresOnce(['2', '3'], storage);
    expect(JSON.parse(m.get('household')!).myStores).toEqual(['1']);
    m.set('household', JSON.stringify({ myStores: ['1', '2'] }));
    removeStoresOnce(['2', '3'], storage);
    expect(JSON.parse(m.get('household')!).myStores).toEqual(['1', '2']);
  });
});
