import type { Offer, Store } from './types';
import { daysBetween } from './dates';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const day = (d: string) => DAYS[new Date(d + 'T12:00:00Z').getUTCDay()];

export interface Cycle { store: Store; startDay: string; endDay: string; weeks: number; basis: 'observed' | 'single week' }

/** Weekly pattern per store, from the validity dates actually seen. */
export function observedCycles(offers: Offer[], stores: Store[]): Cycle[] {
  return stores.flatMap((store) => {
    const periods = new Set(offers
      .filter((o) => !o.sample && o.storeIds.includes(store.id) && daysBetween(o.validFrom, o.validTo) === 6)
      .map((o) => `${o.validFrom}|${o.validTo}`));
    if (!periods.size) return [];
    const latest = [...periods].sort().at(-1)!.split('|');
    return [{ store, startDay: day(latest[0]), endDay: day(latest[1]), weeks: periods.size, basis: periods.size >= 3 ? 'observed' as const : 'single week' as const }];
  });
}
