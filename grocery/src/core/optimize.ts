import type { Household, ListItem, Offer, Store } from './types';
import { costFor, eligible } from './pricing';
import { matches, norm } from './match';
import { miles } from './geo';
import { phase } from './dates';

export interface Line { item: ListItem; offer: Offer; store: Store; cost: number; qty: number }
export interface Plan { stores: Store[]; lines: Line[]; missing: ListItem[]; goods: number; travel: number; total: number }

/** Straight-line round trip home -> stores (nearest first) -> home, x1.3 for street grid. */
export function tripMiles(home: { lat: number; lon: number }, stores: Store[]): number {
  if (!stores.length) return 0;
  const left = [...stores];
  let at = home, total = 0;
  while (left.length) {
    left.sort((a, b) => miles(at, a) - miles(at, b));
    const next = left.shift()!;
    total += miles(at, next);
    at = next;
  }
  return (total + miles(at, home)) * 1.3;
}

/**
 * Cheapest way to buy the list in at most `maxStops` stores. Coverage (items
 * with an advertised price) ranks first, then goods + travel cost.
 */
export function optimize(items: ListItem[], offers: Offer[], stores: Store[], h: Household, today: string, maxStops = h.maxStops): Plan | null {
  const active = items.filter((i) => !i.done && i.query.trim());
  const byId = new Map(stores.filter((s) => miles(h.home, s) <= h.radiusMiles).map((s) => [s.id, s]));
  const usable = offers.filter((o) => phase(o, today) === 'current' && eligible(o, h) && !o.requires?.minSpend
    && !h.avoid.some((a) => a && norm(o.title).includes(norm(a))));

  // best[store][item] = cheapest line
  const best = new Map<string, Map<string, Line>>();
  for (const item of active) {
    for (const offer of usable) {
      if (!matches(item.query, offer)) continue;
      const c = costFor(offer, item.quantity);
      if (!c) continue;
      for (const id of offer.storeIds) {
        const store = byId.get(id);
        if (!store) continue;
        const row = best.get(id) ?? new Map<string, Line>();
        const prev = row.get(item.id);
        if (!prev || c.cost < prev.cost) row.set(item.id, { item, offer, store, ...c });
        best.set(id, row);
      }
    }
  }
  if (!best.size) return null;

  // Keep the search small: stores that are cheapest (or nearest among ties) for some item.
  let ids = [...best.keys()];
  if (ids.length > 25) {
    const keep = new Set<string>();
    const near = (a: string, b: string) => miles(h.home, byId.get(a)!) - miles(h.home, byId.get(b)!);
    for (const item of active) {
      ids.filter((id) => best.get(id)!.has(item.id))
        .sort((a, b) => best.get(a)!.get(item.id)!.cost - best.get(b)!.get(item.id)!.cost || near(a, b))
        .slice(0, 3).forEach((id) => keep.add(id));
    }
    [...ids].sort((a, b) => best.get(b)!.size - best.get(a)!.size || near(a, b)).slice(0, 5).forEach((id) => keep.add(id));
    ids = [...keep];
  }

  let winner: Plan | null = null;
  const consider = (combo: string[]) => {
    const lines: Line[] = [], missing: ListItem[] = [];
    for (const item of active) {
      let pick: Line | undefined;
      for (const id of combo) {
        const l = best.get(id)!.get(item.id);
        if (l && (!pick || l.cost < pick.cost)) pick = l;
      }
      if (pick) lines.push(pick); else missing.push(item);
    }
    const used = [...new Set(lines.map((l) => l.store))];
    const goods = lines.reduce((s, l) => s + l.cost, 0);
    const travel = tripMiles(h.home, used) * h.costPerMile;
    const plan = { stores: used, lines, missing, goods, travel, total: goods + travel };
    if (!winner || lines.length > winner.lines.length
      || (lines.length === winner.lines.length && plan.total < winner.total - 0.005)) winner = plan;
  };
  const walk = (start: number, combo: string[]) => {
    if (combo.length) consider(combo);
    if (combo.length >= maxStops) return;
    for (let i = start; i < ids.length; i++) walk(i + 1, [...combo, ids[i]]);
  };
  walk(0, []);
  return winner;
}
