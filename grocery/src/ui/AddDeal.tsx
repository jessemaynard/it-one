import { useEffect, useRef, useState } from 'react';
import type { Draft } from './Scanner';
import type { Offer, Store } from '../core/types';
import { CSV_HEADER, parseCsv } from '../core/csv';
import { addDays } from '../core/dates';

const q = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** One deal typed from a circular. Goes through the same validation as CSV files. */
export function AddDeal({ store, stores, today, onAdd, draft }: { store: Store; stores: Store[]; today: string; onAdd: (o: Offer[]) => void; draft?: Draft }) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!draft || !form.current) return;
    for (const k of ['title', 'price', 'qty', 'source'] as const) {
      const el = form.current.elements.namedItem(k) as HTMLInputElement;
      if (draft[k] !== undefined) el.value = String(draft[k]);
    }
  }, [draft]);
  const [msg, setMsg] = useState('');
  return (
    <form className="card" ref={form} onSubmit={(e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const f = new FormData(form);
      const v = (k: string) => String(f.get(k) ?? '').trim();
      const row = [store.id, q(v('title')), q(v('brand')), v('size'), v('unit'), v('price'), v('qty'), v('must') ? 'yes' : '',
        v('regular'), v('coupon') ? 'yes' : '', q(v('membership')), v('limit'), v('from'), v('to'), q(v('source')), v('minspend')].join(',');
      const r = parseCsv(`${CSV_HEADER}\n${row}`, stores, new Date().toISOString());
      if (r.errors.length) return setMsg(r.errors[0].replace(/^row 2: /, ''));
      onAdd(r.offers.map((o) => ({ ...o, id: `me-${crypto.randomUUID()}`, source: { ...o.source, kind: 'manual' as const } })));
      setMsg('Saved on this device.');
      (form.elements.namedItem('title') as HTMLInputElement).value = '';
      (form.elements.namedItem('price') as HTMLInputElement).value = '';
    }}>
      <strong>Add a deal you can see</strong>
      <div className="grid">
        <label className="f">Product<input name="title" required placeholder="e.g. Chicken breast" /></label>
        <label className="f">Brand<input name="brand" /></label>
        <label className="f">Price $<input name="price" required inputMode="decimal" /></label>
        <label className="f">For how many<input name="qty" inputMode="numeric" placeholder="1" /></label>
        <label className="f">Package size<input name="size" inputMode="decimal" /></label>
        <label className="f">Unit
          <select name="unit" defaultValue=""><option value="">—</option><option value="per_lb">price is per lb</option>
            {['lb', 'oz', 'floz', 'gal', 'qt', 'l', 'ct', 'dozen'].map((u) => <option key={u}>{u}</option>)}
          </select>
        </label>
        <label className="f">Regular price (if printed)<input name="regular" inputMode="decimal" /></label>
        <label className="f">Limit<input name="limit" inputMode="numeric" /></label>
        <label className="f">Only with minimum spend $<input name="minspend" inputMode="decimal" /></label>
        <label className="f">Starts<input name="from" type="date" required defaultValue={today} /></label>
        <label className="f">Ends<input name="to" type="date" required defaultValue={addDays(today, 6)} /></label>
        <label className="f">Membership needed<input name="membership" defaultValue={store.membershipRequired ? store.chain! : ''} /></label>
        <label className="f">Where you saw it<input name="source" required placeholder="Paper circular, page 1" /></label>
      </div>
      <label className="c"><input type="checkbox" name="must" />Must buy that many to get the price</label>
      <label className="c"><input type="checkbox" name="coupon" />Needs a digital coupon</label>
      <button className="primary">Save deal</button> <span role="status">{msg}</span>
    </form>
  );
}
