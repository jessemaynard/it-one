import type { Offer, Unit, Household } from './types';

/** Base units: weight -> lb, volume -> fl oz, count -> ct. */
const TO_BASE: Record<Unit, [base: 'lb' | 'floz' | 'ct', factor: number]> = {
  lb: ['lb', 1], oz: ['lb', 1 / 16], g: ['lb', 1 / 453.59237], kg: ['lb', 2.2046226],
  floz: ['floz', 1], gal: ['floz', 128], qt: ['floz', 32], l: ['floz', 33.814023], ml: ['floz', 0.033814023],
  ct: ['ct', 1], dozen: ['ct', 12],
};

export interface UnitPrice { value: number; per: 'lb' | 'floz' | 'ct' }

export const perLabel = { lb: '/lb', floz: '/fl oz', ct: ' each' } as const;

export function baseSize(size: { amount: number; unit: Unit }) {
  const [base, f] = TO_BASE[size.unit];
  return { base, amount: size.amount * f };
}

/** Smallest number of items that unlocks the advertised price. */
export function minQty(o: Offer): number {
  if (o.price.kind === 'multi') return o.price.mustBuyAll !== false ? o.price.qty : 1;
  if (o.price.kind === 'bogo') return o.price.buy + o.price.get;
  return 1;
}

/** Advertised price per item when the deal requirement is met. */
export function effectiveEach(o: Offer): number {
  const p = o.price;
  switch (p.kind) {
    case 'each': case 'per_lb': return p.price;
    case 'multi': return p.total / p.qty;
    case 'bogo': return (p.price * (p.buy + p.get * (1 - p.percentOff / 100))) / (p.buy + p.get);
  }
}

export function unitPrice(o: Offer): UnitPrice | null {
  if (o.price.kind === 'per_lb') return { value: o.price.price, per: 'lb' };
  if (!o.size) return null;
  const s = baseSize(o.size);
  if (!(s.amount > 0)) return null;
  return { value: effectiveEach(o) / s.amount, per: s.base };
}

export function eligible(o: Offer, h: Pick<Household, 'memberships' | 'useCoupons'>): boolean {
  if (o.requires?.coupon && !h.useCoupons) return false;
  if (o.requires?.membership && !h.memberships.includes(o.requires.membership)) return false;
  return true;
}

/**
 * Cost of getting at least `want` items (pounds for per-lb offers) from one offer.
 * Returns null when a purchase limit makes it impossible. Never assumes a
 * price for units beyond a limit, because the shelf price is unknown.
 */
export function costFor(o: Offer, want: number): { cost: number; qty: number } | null {
  const p = o.price;
  const limit = o.requires?.limit;
  let qty = Math.max(want, o.requires?.minQty ?? 0);
  let cost: number;
  if (p.kind === 'multi') {
    // When the ad is silent about single items, assume the full quantity is needed.
    if (p.mustBuyAll !== false) qty = Math.ceil(want / p.qty) * p.qty;
    cost = (qty * p.total) / p.qty;
  } else if (p.kind === 'bogo') {
    const group = p.buy + p.get;
    const full = Math.floor(want / group);
    const rest = want - full * group;
    const freeRest = Math.max(0, rest - p.buy);
    cost = full * p.price * (p.buy + p.get * (1 - p.percentOff / 100))
      + (rest - freeRest) * p.price + freeRest * p.price * (1 - p.percentOff / 100);
    // Taking the whole group can be cheaper than or equal to stopping short.
    if (rest > 0) {
      const whole = (full + 1) * p.price * (p.buy + p.get * (1 - p.percentOff / 100));
      if (whole <= cost + 1e-9) { cost = whole; qty = (full + 1) * group; }
    }
  } else {
    cost = p.price * qty;
  }
  if (limit !== undefined && qty > limit) return null;
  return { cost: Math.round(cost * 100) / 100, qty };
}

export const money = (n: number) => `$${n.toFixed(2)}`;

export function priceLabel(o: Offer): string {
  const p = o.price;
  switch (p.kind) {
    case 'each': return money(p.price);
    case 'per_lb': return `${money(p.price)}/lb`;
    case 'multi': return `${p.qty} for ${money(p.total)}`;
    case 'bogo': return p.percentOff === 100
      ? `Buy ${p.buy} get ${p.get} free · ${money(p.price)}`
      : `Buy ${p.buy} get ${p.get} ${p.percentOff}% off · ${money(p.price)}`;
  }
}

export function requirementLabels(o: Offer): string[] {
  const out: string[] = [];
  const m = minQty(o);
  if (m > 1) out.push(o.price.kind === 'multi' && o.price.mustBuyAll === undefined ? `Priced as ${m} (single price not stated)` : `Must buy ${m}`);
  if (o.requires?.minQty) out.push(`Minimum ${o.requires.minQty} lb`);
  if (o.requires?.limit) out.push(`Limit ${o.requires.limit}`);
  if (o.requires?.coupon) out.push('Digital coupon');
  if (o.requires?.membership) out.push(`${o.requires.membership} membership`);
  if (o.requires?.minSpend) out.push(`With ${money(o.requires.minSpend)} minimum spend`);
  return out;
}

/** Only from a regular price printed by the source. */
export function discountPct(o: Offer): number | null {
  if (!o.regularPrice || o.price.kind === 'per_lb' && o.regularPrice <= o.price.price) return null;
  const pct = (1 - effectiveEach(o) / o.regularPrice) * 100;
  return pct > 0 ? Math.round(pct) : null;
}
