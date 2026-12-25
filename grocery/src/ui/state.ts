import { useCallback, useEffect, useState } from 'react';
import type { Household } from '../core/types';

/** Stores inside the area this household outlined on the map. Editable in the app. */
export const DEFAULT_MY_STORES = [
  '756028', // America's Food Basket, 1380 Rockaway Pkwy
  '618601', // Ideal Food Basket, 1871 Rockaway Pkwy
  '619455', // Key Food, 2066 Rockaway Pkwy
  '770213', // Farm Meat Market, 8101 Flatlands Ave
  '764653', // C-Town, 7812 Flatlands Ave
  '756291', // Key Food, 1804 Ralph Ave
  '743448', // Food Way, 2149 Ralph Ave
  '619698', // BJ's, 8719 Avenue D (at Remsen Ave)
];

/** Adds a store to a list already saved on this device, once, so removing it later sticks. */
export function addStoreOnce(id: string, storage: Pick<Storage, 'getItem' | 'setItem'>) {
  const flag = `added-store-${id}`;
  if (storage.getItem(flag)) return;
  const saved = storage.getItem('household');
  if (saved) {
    const h = JSON.parse(saved) as Partial<Household>;
    if (h.myStores && !h.myStores.includes(id)) storage.setItem('household', JSON.stringify({ ...h, myStores: [...h.myStores, id] }));
  }
  storage.setItem(flag, '1');
}

/** The reverse: drops stores the owner no longer wants from a saved list, once. */
export function removeStoresOnce(ids: string[], storage: Pick<Storage, 'getItem' | 'setItem'>) {
  const flag = `removed-stores-${ids.join('-')}`;
  if (storage.getItem(flag)) return;
  const saved = storage.getItem('household');
  if (saved) {
    const h = JSON.parse(saved) as Partial<Household>;
    if (h.myStores) storage.setItem('household', JSON.stringify({ ...h, myStores: h.myStores.filter((x) => !ids.includes(x)) }));
  }
  storage.setItem(flag, '1');
}
try {
  addStoreOnce('619698', localStorage);
  removeStoresOnce(['615555', '614064', '618268'], localStorage);
} catch { /* storage blocked */ }

export const DEFAULT_HOUSEHOLD: Household = {
  size: 4, weeklyBudget: null, maxStops: 2, radiusMiles: 3, memberships: [], useCoupons: true,
  costPerMile: 0.7, avoid: [], preferredBrands: [],
  myStores: DEFAULT_MY_STORES, onlyMyStores: true,
  home: { lat: 40.6397, lon: -73.901, label: 'centre of ZIP 11236 (approximate)' },
};

/** Everything personal stays in this browser. */
export function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : initial; } catch { return initial; }
  });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ } }, [key, value]);
  return [value, useCallback(setValue, [])] as const;
}

export interface Upload { id: string; storeId: string; name: string; type: string; addedAt: string; blob: Blob }

function db(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open('saver', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('uploads', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((ok, fail) => {
    const t = d.transaction('uploads', mode);
    const req = fn(t.objectStore('uploads'));
    t.oncomplete = () => ok(req.result);
    t.onerror = () => fail(t.error);
  });
}
export const uploads = {
  all: () => run<Upload[]>('readonly', (s) => s.getAll() as IDBRequest<Upload[]>),
  put: (u: Upload) => run('readwrite', (s) => s.put(u)),
  remove: (id: string) => run('readwrite', (s) => s.delete(id)),
};
