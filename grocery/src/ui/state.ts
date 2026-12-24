import { useCallback, useEffect, useState } from 'react';
import type { Household } from '../core/types';

export const DEFAULT_HOUSEHOLD: Household = {
  size: 4, weeklyBudget: null, maxStops: 2, radiusMiles: 3, memberships: [], useCoupons: true,
  costPerMile: 0.7, avoid: [], preferredBrands: [],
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
