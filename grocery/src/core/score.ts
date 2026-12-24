import type { Offer } from './types';
import { discountPct, minQty, unitPrice } from './pricing';
import { matchLevel } from './match';
import { phase } from './dates';

export interface Score { value: number; reasons: string[] }

/**
 * 0-100. Returns null when there is nothing to compare against (no advertised
 * regular price, no competing offer and no price history).
 */
export function dealScore(o: Offer, all: Offer[], today: string): Score | null {
  const up = unitPrice(o);
  const reasons: string[] = [];
  const parts: [weight: number, value: number][] = [];

  const pct = discountPct(o);
  if (pct !== null) {
    parts.push([30, Math.min(1, pct / 50)]);
    reasons.push(`${pct}% below the advertised regular price`);
  }
  if (up) {
    const comparable = (x: Offer) => x.id !== o.id && !!matchLevel(o, x) && unitPrice(x)?.per === up.per;
    const rivals = all.filter((x) => comparable(x) && phase(x, today) === 'current' && !x.storeIds.some((s) => o.storeIds.includes(s)));
    if (rivals.length) {
      const cheaper = rivals.filter((r) => unitPrice(r)!.value < up.value - 1e-9).length;
      parts.push([35, 1 - cheaper / rivals.length]);
      reasons.push(cheaper === 0 ? `Lowest unit price of ${rivals.length + 1} comparable offers` : `${cheaper} of ${rivals.length} comparable offers are cheaper per unit`);
    }
    const past = all.filter((x) => comparable(x) && phase(x, today) === 'expired').map((x) => unitPrice(x)!.value);
    if (past.length >= 3) {
      const beaten = past.filter((v) => up.value <= v).length / past.length;
      parts.push([35, beaten]);
      reasons.push(`At or below ${Math.round(beaten * 100)}% of ${past.length} past advertised prices`);
    }
  }
  if (!parts.length) return null;

  const weight = parts.reduce((s, [w]) => s + w, 0);
  let value = (parts.reduce((s, [w, v]) => s + w * v, 0) / weight) * 100;
  // Thin evidence is pulled toward the middle.
  value = 50 + (value - 50) * Math.min(1, weight / 70);
  const penalty = (minQty(o) > 1 ? 5 : 0) + (o.requires?.coupon ? 5 : 0) + (o.requires?.membership ? 5 : 0) + (o.requires?.minSpend ? 8 : 0);
  if (penalty) reasons.push('Reduced for purchase requirements');
  value = (value - penalty) * (0.6 + 0.4 * o.confidence);
  return { value: Math.round(Math.max(0, Math.min(100, value))), reasons };
}
