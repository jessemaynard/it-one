import type { Offer, Store } from '../core/types';
import { discountPct, perLabel, priceLabel, requirementLabels, unitPrice } from '../core/pricing';
import { fmtDate, phase } from '../core/dates';
import type { Score } from '../core/score';

export function storeNames(o: Offer, stores: Map<string, Store>) {
  const first = stores.get(o.storeIds[0]);
  if (!first) return 'Unknown store';
  return `${first.name} · ${first.address.split(',')[0]}${o.storeIds.length > 1 ? ` +${o.storeIds.length - 1} more` : ''}`;
}

export function OfferCard({ o, stores, today, score, onOpen }: { o: Offer; stores: Map<string, Store>; today: string; score: Score | null; onOpen?: () => void }) {
  const up = unitPrice(o), pct = discountPct(o), p = phase(o, today);
  return (
    <button className="card" onClick={onOpen} data-testid="offer">
      <div className="row">
        <strong className="grow">{o.brand ? `${o.brand} ` : ''}{o.title}{o.size ? `, ${o.size.amount} ${o.size.unit}` : ''}</strong>
        <span className="price">{priceLabel(o)}</span>
      </div>
      <div className="mute">{storeNames(o, stores)}</div>
      <div className="mute">
        {up ? `${up.value < 0.1 ? `$${up.value.toFixed(3)}` : `$${up.value.toFixed(2)}`}${perLabel[up.per]} · ` : ''}
        {p === 'current' ? `ends ${fmtDate(o.validTo)}` : p === 'upcoming' ? `starts ${fmtDate(o.validFrom)}` : `expired ${fmtDate(o.validTo)}`}
      </div>
      <div>
        {score && <span className="tag save">Deal score {score.value}</span>}
        {pct !== null && <span className="tag save">{pct}% off regular</span>}
        {requirementLabels(o).map((r) => <span key={r} className="tag">{r}</span>)}
        {o.verification === 'unverified' && <span className="tag">Unverified entry</span>}
        {o.sample && <span className="tag warn">SAMPLE DATA</span>}
      </div>
    </button>
  );
}
