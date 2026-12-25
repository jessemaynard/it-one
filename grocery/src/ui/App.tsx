import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type { Household, ListItem, Offer, SourceStatus, Store } from '../core/types';
import { addDays, fmtDate, nyToday, phase } from '../core/dates';
import { CSV_HEADER, parseCsv } from '../core/csv';
import { miles } from '../core/geo';
import { matches, matchLevel, STAPLES, stapleFor } from '../core/match';
import { discountPct, effectiveEach, eligible, money, priceLabel, requirementLabels, unitPrice } from '../core/pricing';
import { dealScore } from '../core/score';
import { optimize, type Plan } from '../core/optimize';
import { observedCycles } from '../core/calendar';
import { parsePreferences } from '../core/preferences';
import { SOURCES } from '../core/sources';
import { DEFAULT_HOUSEHOLD, uploads, useStored, type Upload } from './state';
import { OfferCard, storeNames } from './OfferCard';
import { AddDeal } from './AddDeal';
import { Scanner, type Draft } from './Scanner';

const MapView = lazy(() => import('./MapView'));
const TABS = ['Home', 'Deals', 'Stores', 'List', 'You'] as const;
type Tab = (typeof TABS)[number];
type Sheet = { offer: Offer } | { storeId: string } | null;

async function json<T>(path: string): Promise<T> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}

export function App() {
  const [data, setData] = useState<{ stores: Store[]; offers: Offer[]; sources: SourceStatus[]; storesAt: string } | null>(null);
  const [error, setError] = useState('');
  const [saved, setH] = useStored<Household>('household', DEFAULT_HOUSEHOLD);
  // settings saved by an earlier version lack the newer fields
  const h = useMemo(() => ({ ...DEFAULT_HOUSEHOLD, ...saved }), [saved]);
  const [mine, setMine] = useStored<Offer[]>('my-offers', []);
  const [list, setList] = useStored<ListItem[]>('list', []);
  const [theme, setTheme] = useStored<'auto' | 'light' | 'dark'>('theme', 'auto');
  const [tab, setTab] = useState<Tab>('Home');
  const [sheet, setSheet] = useState<Sheet>(null);
  const today = nyToday();

  useEffect(() => {
    Promise.all([
      json<{ stores: Store[]; retrievedAt: string }>('./data/stores.json'),
      json<{ offers: Offer[] }>('./data/offers.json'),
      json<{ sources: SourceStatus[] }>('./data/sources.json'),
    ]).then(([s, o, src]) => setData({ stores: s.stores, storesAt: s.retrievedAt, offers: o.offers, sources: src.sources }))
      .catch((e) => setError(String(e)));
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  const offers = useMemo(() => [...(data?.offers ?? []), ...mine], [data, mine]);
  const byId = useMemo(() => new Map((data?.stores ?? []).map((s) => [s.id, s])), [data]);
  const nearby = useMemo(() => (data?.stores ?? []).filter((s) => (h.onlyMyStores ? h.myStores.includes(s.id) : miles(h.home, s) <= h.radiusMiles))
    .sort((a, b) => miles(h.home, a) - miles(h.home, b)), [data, h]);
  // a hand-picked list overrides the distance limit
  const planning = h.onlyMyStores ? { ...h, radiusMiles: 10 as const } : h;
  const nearIds = useMemo(() => new Set(nearby.map((s) => s.id)), [nearby]);
  const scores = useMemo(() => new Map(offers.map((o) => [o.id, dealScore(o, offers, today)])), [offers, today]);
  const local = useMemo(() => offers.filter((o) => o.storeIds.some((s) => nearIds.has(s))), [offers, nearIds]);
  const current = local.filter((o) => phase(o, today) === 'current');
  const withDeals = useMemo(() => new Set(current.flatMap((o) => o.storeIds)), [offers, nearIds, today]);

  if (error) return <main><h1>Could not load data</h1><p>{error}</p></main>;
  if (!data) return <main><p>Loading…</p></main>;

  const card = (o: Offer) => <OfferCard key={o.id} o={o} stores={byId} today={today} score={phase(o, today) === 'current' ? scores.get(o.id) ?? null : null} onOpen={() => setSheet({ offer: o })} />;
  const addToList = (query: string) => setList((l) => l.some((i) => i.query === query) ? l : [...l, { id: crypto.randomUUID(), query, quantity: 1 }]);
  const addOffers = (o: Offer[]) => setMine((m) => [...m, ...o]);
  const radius = h.onlyMyStores ? null : (
    <label className="f">Distance
      <select value={h.radiusMiles} onChange={(e) => setH({ ...h, radiusMiles: Number(e.target.value) as Household['radiusMiles'] })}>
        {[1, 3, 5, 10].map((n) => <option key={n} value={n}>{n} mi</option>)}
      </select>
    </label>
  );

  return (
    <>
      <main>
        {tab === 'Home' && <Home {...{ current, local, today, scores, card, list, nearby, withDeals, offers, stores: nearby }} h={planning} go={setTab} />}
        {tab === 'Deals' && <Deals {...{ local, today, scores, card, byId, h, radius }} />}
        {tab === 'Stores' && (
          <>
            <h1>Stores</h1>
            <div className="row" role="group" aria-label="Which stores">
              <button className={h.onlyMyStores ? 'primary' : undefined} aria-pressed={h.onlyMyStores} onClick={() => setH({ ...h, onlyMyStores: true })}>My stores ({h.myStores.length})</button>
              <button className={h.onlyMyStores ? undefined : 'primary'} aria-pressed={!h.onlyMyStores} onClick={() => setH({ ...h, onlyMyStores: false })}>All nearby</button>
            </div>
            <div className="row">{radius}<span className="mute grow">{nearby.length} stores{h.onlyMyStores ? ' on your list' : ` from ${h.home.label}`}. Amber pins have current deals.</span></div>
            <Suspense fallback={<p>Loading map…</p>}>
              <MapView stores={nearby} home={h.home} withDeals={withDeals} dark={theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches)} onSelect={(storeId) => setSheet({ storeId })} />
            </Suspense>
            <StoreList stores={nearby} home={h.home} current={current} list={list} h={planning} today={today} open={(storeId) => setSheet({ storeId })} />
          </>
        )}
        {tab === 'List' && <ShoppingList {...{ list, setList, offers, today, card }} h={planning} stores={nearby} />}
        {tab === 'You' && <You {...{ h, setH, theme, setTheme, mine, setMine, addOffers, today, addToList }} data={data} />}
      </main>

      {sheet && (
        <div className="sheet" role="dialog" aria-modal="true">
          <main>
            <button onClick={() => setSheet(null)}>← Back</button>
            {'offer' in sheet
              ? <OfferDetail o={sheet.offer} {...{ offers, byId, today, h, card }} score={scores.get(sheet.offer.id) ?? null}
                  addToList={addToList} remove={sheet.offer.id.startsWith('me-') ? () => { setMine((m) => m.filter((x) => x.id !== sheet.offer.id)); setSheet(null); } : undefined} />
              : <StoreDetail store={byId.get(sheet.storeId)!} {...{ offers, today, card, addOffers, h }} stores={data.stores}
                  toggleMine={() => setH({ ...h, myStores: h.myStores.includes(sheet.storeId) ? h.myStores.filter((x) => x !== sheet.storeId) : [...h.myStores, sheet.storeId] })} />}
          </main>
        </div>
      )}

      <nav>
        {TABS.map((t) => <button key={t} aria-current={tab === t && !sheet ? 'page' : undefined} onClick={() => { setTab(t); setSheet(null); window.scrollTo(0, 0); }}>{t}{t === 'List' && list.some((i) => !i.done) ? ` (${list.filter((i) => !i.done).length})` : ''}</button>)}
      </nav>
    </>
  );
}

type Card = (o: Offer) => React.ReactNode;

function Home({ current, local, today, scores, card, list, h, nearby, withDeals, offers, stores, go }: {
  current: Offer[]; local: Offer[]; today: string; scores: Map<string, { value: number } | null>; card: Card;
  list: ListItem[]; h: Household; nearby: Store[]; withDeals: Set<string>; offers: Offer[]; stores: Store[]; go: (t: Tab) => void;
}) {
  const plan = optimize(list, offers, stores, h, today);
  const best = [...current].filter((o) => scores.get(o.id)).sort((a, b) => scores.get(b.id)!.value - scores.get(a.id)!.value).slice(0, 5);
  const recent = [...current].sort((a, b) => b.source.retrievedAt.localeCompare(a.source.retrievedAt)).slice(0, 5);
  const discounts = current.filter((o) => discountPct(o) !== null).sort((a, b) => discountPct(b)! - discountPct(a)!).slice(0, 5);
  const soon = current.filter((o) => o.validTo <= addDays(today, 2)).slice(0, 5);
  const upcoming = local.filter((o) => phase(o, today) === 'upcoming').slice(0, 5);
  const staples = new Map<string, Offer>();
  for (const o of current) for (const i of list) if (matches(i.query, o)) staples.set(o.id, o);
  const section = (title: string, items: Offer[]) => items.length > 0 && <section><h2>{title}</h2>{items.map(card)}</section>;
  return (
    <>
      <h1>Grocery deals near Canarsie</h1>
      <div className="mute">{fmtDate(today)} · {h.onlyMyStores ? `${nearby.length} of your stores` : `${nearby.length} stores within ${h.radiusMiles} mi`} · {current.length} current deals at {withDeals.size} of them</div>
      {current.length === 0 && (
        <div className="card">
          <strong>No current deals are loaded.</strong>
          <p>No retailer circular is being read automatically yet, so this app shows no prices it can't stand behind. Open a store, view its circular, and add the deals you want to compare.</p>
          <button className="primary" onClick={() => go('Stores')}>Choose a store</button>
        </div>
      )}
      {plan && <button className="card" onClick={() => go('List')}><strong>Your list: {money(plan.goods)}</strong><div className="mute">{plan.lines.length} items priced at {plan.stores.length} {plan.stores.length === 1 ? 'store' : 'stores'}</div></button>}
      {section('Best deals this week', best)}
      {section('On your list', [...staples.values()].slice(0, 5))}
      {section('Largest advertised discounts', discounts)}
      {section('Ending within two days', soon)}
      {section('Recently added', recent)}
      {section('Coming up', upcoming)}
      {withDeals.size > 0 && (
        <section><h2>Best deal at each store</h2>
          {[...withDeals].filter((id) => nearby.some((s) => s.id === id)).slice(0, 8).map((id) => current.filter((o) => o.storeIds.includes(id)).sort((a, b) => (scores.get(b.id)?.value ?? -1) - (scores.get(a.id)?.value ?? -1))[0]).filter((o, i, all) => o && all.indexOf(o) === i).map(card)}
        </section>
      )}
    </>
  );
}

function Deals({ local, today, scores, card, byId, h, radius }: {
  local: Offer[]; today: string; scores: Map<string, { value: number } | null>; card: Card; byId: Map<string, Store>; h: Household; radius: React.ReactNode;
}) {
  const [f, setF] = useState({ text: '', chain: '', category: '', brand: '', max: '', maxUnit: '', minPct: '', minScore: '', endsBy: '', coupon: '', member: '', when: 'current', sort: 'value', avoid: true });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const chainOf = (o: Offer) => o.storeIds.map((s) => byId.get(s)).map((s) => s?.chain ?? s?.name ?? '');
  const uniq = (v: string[]) => [...new Set(v.filter(Boolean))].sort();
  const rows = local.filter((o) =>
    phase(o, today) === f.when
    && (!f.text || matches(f.text, o))
    && (!f.chain || chainOf(o).includes(f.chain))
    && (!f.category || o.category === f.category)
    && (!f.brand || o.brand === f.brand)
    && (!f.max || effectiveEach(o) <= Number(f.max))
    && (!f.maxUnit || (unitPrice(o)?.value ?? Infinity) <= Number(f.maxUnit))
    && (!f.minPct || (discountPct(o) ?? 0) >= Number(f.minPct))
    && (!f.minScore || (scores.get(o.id)?.value ?? -1) >= Number(f.minScore))
    && (!f.endsBy || o.validTo <= f.endsBy)
    && (!f.coupon || !o.requires?.coupon)
    && (!f.member || !o.requires?.membership)
    && (!f.avoid || !h.avoid.some((a) => o.title.toLowerCase().includes(a))));
  const dist = (o: Offer) => Math.min(...o.storeIds.map((s) => (byId.get(s) ? miles(h.home, byId.get(s)!) : Infinity)));
  rows.sort((a, b) =>
    f.sort === 'price' ? effectiveEach(a) - effectiveEach(b)
    : f.sort === 'unit' ? (unitPrice(a)?.value ?? Infinity) - (unitPrice(b)?.value ?? Infinity)
    : f.sort === 'discount' ? (discountPct(b) ?? -1) - (discountPct(a) ?? -1)
    : f.sort === 'expiry' ? a.validTo.localeCompare(b.validTo)
    : f.sort === 'distance' ? dist(a) - dist(b)
    : (scores.get(b.id)?.value ?? -1) - (scores.get(a.id)?.value ?? -1));
  const select = (label: string, k: keyof typeof f, opts: [string, string][]) => (
    <label className="f">{label}<select value={String(f[k])} onChange={set(k)}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
  );
  const input = (label: string, k: keyof typeof f, type = 'number') => <label className="f">{label}<input type={type} value={String(f[k])} onChange={set(k)} /></label>;
  return (
    <>
      <h1>Deal explorer</h1>
      <input style={{ width: '100%' }} placeholder="Search products" aria-label="Search products" value={f.text} onChange={set('text')} />
      <div className="grid" style={{ marginTop: 8 }}>
        {select('Sort by', 'sort', [['value', 'Best value'], ['price', 'Lowest price'], ['unit', 'Unit price'], ['discount', 'Biggest discount'], ['expiry', 'Ending soonest'], ['distance', 'Nearest']])}
        {select('Show', 'when', [['current', 'Current'], ['upcoming', 'Upcoming'], ['expired', 'Expired']])}
        {radius}
      </div>
      <details>
        <summary style={{ padding: '10px 0' }}>More filters</summary>
        <div className="grid">
          {select('Supermarket', 'chain', [['', 'Any'], ...uniq(local.flatMap(chainOf)).map((c) => [c, c] as [string, string])])}
          {select('Category', 'category', [['', 'Any'], ...uniq(local.map((o) => o.category)).map((c) => [c, c] as [string, string])])}
          {select('Brand', 'brand', [['', 'Any'], ...uniq(local.map((o) => o.brand ?? '')).map((c) => [c, c] as [string, string])])}
          {input('Max price $', 'max')}
          {input('Max unit price $', 'maxUnit')}
          {input('Min discount %', 'minPct')}
          {input('Min deal score', 'minScore')}
          {input('Ends by', 'endsBy', 'date')}
          {select('Coupons', 'coupon', [['', 'Include'], ['no', 'No coupon needed']])}
          {select('Membership', 'member', [['', 'Include'], ['no', 'No membership needed']])}
        </div>
        <label className="c"><input type="checkbox" checked={f.avoid} onChange={(e) => setF({ ...f, avoid: e.target.checked })} />Hide foods I avoid (matches words only — always read labels for allergies)</label>
      </details>
      <p className="mute">{rows.length} offers</p>
      {rows.map(card)}
    </>
  );
}

function StoreList({ stores, home, current, list, h, today, open }: {
  stores: Store[]; home: Household['home']; current: Offer[]; list: ListItem[]; h: Household; today: string; open: (id: string) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? stores : stores.slice(0, 30);
  return (
    <>
      {shown.map((s) => {
        const deals = current.filter((o) => o.storeIds.includes(s.id));
        const basket = list.length && deals.length ? optimize(list, deals, [s], { ...h, radiusMiles: 10, maxStops: 1 }, today) : null;
        return (
          <button key={s.id} className="card" onClick={() => open(s.id)} data-testid="store">
            <div className="row"><strong className="grow">{s.name}</strong><span className="mute">{miles(home, s).toFixed(1)} mi</span></div>
            <div className="mute">{s.address} {s.zip}</div>
            <div>
              {deals.length > 0 && <span className="tag save">{deals.length} deals · next ends {fmtDate(deals.map((d) => d.validTo).sort()[0])}</span>}
              {basket && <span className="tag">{basket.lines.length} list items: {money(basket.goods)}</span>}
              {s.membershipRequired && <span className="tag">Membership store</span>}
              {!s.chain && <span className="tag">Independent</span>}
            </div>
          </button>
        );
      })}
      {!all && stores.length > 30 && <button onClick={() => setAll(true)}>Show all {stores.length}</button>}
    </>
  );
}

function StoreDetail({ store, offers, stores, today, card, addOffers, h, toggleMine }: {
  store: Store; offers: Offer[]; stores: Store[]; today: string; card: Card; addOffers: (o: Offer[]) => void; h: Household; toggleMine: () => void;
}) {
  const [files, setFiles] = useState<(Upload & { url: string })[]>([]);
  const [find, setFind] = useState('');
  const [draft, setDraft] = useState<Draft>();
  const [msg, setMsg] = useState('');
  const load = () => uploads.all().then((all) => setFiles((old) => {
    old.forEach((f) => URL.revokeObjectURL(f.url));
    return all.filter((u) => u.storeId === store.id).map((u) => ({ ...u, url: URL.createObjectURL(u.blob) }));
  })).catch(() => setMsg('This browser cannot store files.'));
  useEffect(() => { load(); }, [store.id]);
  const source = SOURCES.find((s) => s.chain === (store.chain ?? store.name));
  const mineHere = offers.filter((o) => o.storeIds.includes(store.id) && (!find || matches(find, o)));
  return (
    <>
      <h1>{store.name}</h1>
      <div>{store.address} {store.zip} · {miles(h.home, store).toFixed(1)} mi</div>
      <div className="mute">Opening hours: not verified{store.sqft ? ` · about ${store.sqft.toLocaleString()} sq ft` : ''}</div>
      <button onClick={toggleMine}>{h.myStores.includes(store.id) ? 'Remove from my stores' : 'Add to my stores'}</button>
      <div className="row" style={{ marginTop: 8 }}>
        <a href={`https://www.openstreetmap.org/directions?route=%3B${store.lat}%2C${store.lon}`} target="_blank" rel="noreferrer">Directions</a>
        {source?.url && <a href={source.url} target="_blank" rel="noreferrer">Official {source.chain} ads</a>}
      </div>
      {source && !source.url && <p className="mute">No official circular address has been verified for {source.chain}.</p>}

      <h2>Your copy of the circular</h2>
      <div className="viewer">
        <label className="f">Add a photo or PDF (stays on this device)
          <input type="file" accept="image/*,application/pdf" multiple onChange={async (e) => {
            for (const f of Array.from(e.target.files ?? [])) await uploads.put({ id: crypto.randomUUID(), storeId: store.id, name: f.name, type: f.type, addedAt: new Date().toISOString(), blob: f }).catch(() => setMsg('Could not save that file.'));
            e.target.value = '';
            load();
          }} />
        </label>
        {msg && <p className="warn">{msg}</p>}
        {files.map((f) => (
          <div key={f.id} className="card">
            {f.type.startsWith('image/') ? <img src={f.url} alt={`Circular page ${f.name}`} /> : <a href={f.url} target="_blank" rel="noreferrer">Open {f.name}</a>}
            <Scanner file={f} onPick={(d) => setDraft((old) => ({ ...d, n: (old?.n ?? 0) + 1 }))} />
            <button onClick={() => uploads.remove(f.id).then(load)}>Remove</button>
          </div>
        ))}
      </div>
      <AddDeal store={store} stores={stores} today={today} onAdd={addOffers} draft={draft} />

      <h2>Deals at this store</h2>
      <input placeholder="Search this store's ad" aria-label="Search this store's ad" value={find} onChange={(e) => setFind(e.target.value)} />
      {(['current', 'upcoming', 'expired'] as const).map((p) => {
        const rows = mineHere.filter((o) => phase(o, today) === p);
        return rows.length > 0 && <section key={p}><h2 style={{ textTransform: 'capitalize' }}>{p}</h2>{rows.map(card)}</section>;
      })}
      {mineHere.length === 0 && <p className="mute">Nothing loaded.</p>}
    </>
  );
}

function OfferDetail({ o, offers, byId, today, h, card, score, addToList, remove }: {
  o: Offer; offers: Offer[]; byId: Map<string, Store>; today: string; h: Household; card: Card;
  score: { value: number; reasons: string[] } | null; addToList: (q: string) => void; remove?: () => void;
}) {
  const rivals = offers.filter((x) => x.id !== o.id && matchLevel(o, x));
  const live = rivals.filter((x) => phase(x, today) === 'current');
  const past = [o, ...rivals].filter((x) => phase(x, today) === 'expired' && unitPrice(x)?.per === unitPrice(o)?.per && unitPrice(x));
  const up = unitPrice(o);
  const comparable = [o, ...live].filter((x) => up && unitPrice(x)?.per === up.per && eligible(x, h));
  const winner = phase(o, today) === 'current' ? comparable.sort((a, b) => unitPrice(a)!.value - unitPrice(b)!.value)[0] : undefined;
  return (
    <>
      <h1>{o.title}</h1>
      <div className="price">{priceLabel(o)}</div>
      <div>{storeNames(o, byId)}</div>
      <div className="mute">Valid {fmtDate(o.validFrom)} to {fmtDate(o.validTo)} · {requirementLabels(o).join(' · ') || 'no purchase requirements recorded'}</div>
      {score && <div className="card"><strong>Deal score {score.value}/100</strong>{score.reasons.map((r) => <div key={r} className="mute">{r}</div>)}</div>}
      <div className="row">
        <button className="primary" onClick={() => addToList(stapleFor(o.title)?.key ?? o.title)}>Add to list</button>
        {remove && <button onClick={remove}>Delete my entry</button>}
      </div>
      <div className="card mute">
        Advertised price, not a checked shelf price.<br />
        Source: {o.source.ref} ({o.source.kind})<br />
        {o.source.method} · retrieved {new Date(o.source.retrievedAt).toLocaleString('en-US', { timeZone: 'America/New_York' })} · confidence {Math.round(o.confidence * 100)}% · {o.verification}
      </div>
      {winner && live.length > 0 && (
        <div className="card">
          <strong>Best eligible unit price: {storeNames(winner, byId)}</strong>
          <div className="mute">{winner.title} at {priceLabel(winner)} works out to ${unitPrice(winner)!.value.toFixed(3)} per {up!.per}, the lowest of {comparable.length}. Check the requirements and package size.</div>
        </div>
      )}
      <h2>Compare</h2>
      {live.length === 0 && <p className="mute">No other current offer for a comparable product.</p>}
      {live.map((x) => <div key={x.id}><div className="mute">{matchLevel(o, x)}</div>{card(x)}</div>)}
      <h2>Price history</h2>
      {past.length === 0 ? <p className="mute">No earlier advertised prices recorded.</p> : (
        <div className="card">
          <div>Lowest seen ${Math.min(...past.map((x) => unitPrice(x)!.value)).toFixed(3)} · average ${(past.reduce((s, x) => s + unitPrice(x)!.value, 0) / past.length).toFixed(3)} per {up!.per} ({past.length} ads)</div>
          {past.map((x) => <div key={x.id} className="mute">{fmtDate(x.validFrom)}: {priceLabel(x)} at {storeNames(x, byId)}</div>)}
        </div>
      )}
    </>
  );
}

function PlanView({ title, plan }: { title: string; plan: Plan }) {
  return (
    <div className="card">
      <strong>{title}: {money(plan.goods)}</strong>
      <div className="mute">+ about {money(plan.travel)} travel = {money(plan.total)} · {plan.lines.length} priced{plan.missing.length ? ` · no advertised price for ${plan.missing.map((m) => m.query).join(', ')}` : ''}</div>
      {plan.stores.map((s) => (
        <div key={s.id}>
          <h2>{s.name} <span className="mute">{s.address.split(',')[0]}</span></h2>
          {plan.lines.filter((l) => l.store.id === s.id).map((l) => (
            <div key={l.item.id} className="row">
              <span className="grow">{l.qty}{l.offer.price.kind === 'per_lb' ? ' lb' : ''} × {l.offer.title} {requirementLabels(l.offer).map((r) => <span className="tag" key={r}>{r}</span>)}</span>
              <span>{money(l.cost)}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function ShoppingList({ list, setList, offers, stores, h, today, card }: {
  list: ListItem[]; setList: (f: (l: ListItem[]) => ListItem[]) => void; offers: Offer[]; stores: Store[]; h: Household; today: string; card: Card;
}) {
  const [text, setText] = useState('');
  const one = optimize(list, offers, stores, h, today, 1);
  const best = h.maxStops > 1 ? optimize(list, offers, stores, h, today, h.maxStops) : null;
  const near = optimize(list, offers, stores, { ...h, radiusMiles: 1 }, today, 1);
  const saved = one && best && best.lines.length === one.lines.length ? one.total - best.total : null;
  const update = (id: string, p: Partial<ListItem>) => setList((l) => l.map((i) => (i.id === id ? { ...i, ...p } : i)));
  return (
    <>
      <h1>Shopping list</h1>
      <form className="row" onSubmit={(e) => { e.preventDefault(); const q = text.trim().toLowerCase(); if (q) setList((l) => [...l, { id: crypto.randomUUID(), query: q, quantity: 1 }]); setText(''); }}>
        <input className="grow" list="staples" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add an item" aria-label="Add an item" />
        <datalist id="staples">{STAPLES.map((s) => <option key={s.key} value={s.key} />)}</datalist>
        <button className="primary">Add</button>
      </form>
      {list.map((i) => {
        const found = offers.filter((o) => phase(o, today) === 'current' && matches(i.query, o));
        return (
          <div className="card" key={i.id}>
            <div className="row">
              <input type="checkbox" aria-label={`Purchased ${i.query}`} checked={!!i.done} onChange={(e) => update(i.id, { done: e.target.checked })} />
              <span className="grow" style={i.done ? { textDecoration: 'line-through' } : undefined}>{i.query}</span>
              <input type="number" min={1} aria-label={`Quantity of ${i.query} (pounds for per-pound items)`} style={{ width: 72 }} value={i.quantity} onChange={(e) => update(i.id, { quantity: Math.max(1, Number(e.target.value) || 1) })} />
              <button aria-label={`Remove ${i.query}`} onClick={() => setList((l) => l.filter((x) => x.id !== i.id))}>✕</button>
            </div>
            {!i.done && <details><summary className="mute">{found.length} current matching offers</summary>{found.map(card)}</details>}
          </div>
        );
      })}
      {list.length > 0 && !one && !best && <p className="mute">No current advertised price matches this list at {h.onlyMyStores ? 'your stores' : `stores within ${h.radiusMiles} mi`}.</p>}
      {one && <PlanView title="Cheapest single store" plan={one} />}
      {best && best.stores.length > 1 && (
        <>
          {saved !== null && <p><strong>{saved >= 3 ? `Worth it: ${money(saved)} better after travel.` : `Only ${money(Math.max(0, saved))} better after travel — probably stay with one store.`}</strong></p>}
          {one && saved === null && <p><strong>The extra stop covers {best.lines.length - one.lines.length} more items.</strong></p>}
          <PlanView title={`Best with up to ${h.maxStops} stores`} plan={best} />
        </>
      )}
      {near && one && near.stores[0].id !== one.stores[0].id && <PlanView title="Least travel (within 1 mi)" plan={near} />}
      {one && h.weeklyBudget && <p className={(best ?? one).goods > h.weeklyBudget ? 'warn' : 'mute'}>Priced items use {money((best ?? one).goods)} of your {money(h.weeklyBudget)} weekly budget.</p>}
      {one && <p className="mute">Totals use advertised prices and quantities required by each deal. Travel is a rough estimate from straight-line distance at {money(h.costPerMile)} per mile.</p>}
    </>
  );
}

function You({ h, setH, theme, setTheme, mine, setMine, addOffers, today, data, addToList }: {
  h: Household; setH: (h: Household) => void; theme: string; setTheme: (t: 'auto' | 'light' | 'dark') => void;
  mine: Offer[]; setMine: (f: (m: Offer[]) => Offer[]) => void; addOffers: (o: Offer[]) => void; today: string;
  data: { stores: Store[]; offers: Offer[]; sources: SourceStatus[]; storesAt: string }; addToList: (q: string) => void;
}) {
  const [words, setWords] = useState('');
  const [read, setRead] = useState<ReturnType<typeof parsePreferences> | null>(null);
  const [csv, setCsv] = useState('');
  const num = (label: string, value: number | null, on: (n: number) => void) => (
    <label className="f">{label}<input type="number" min={0} step="any" value={value ?? ''} onChange={(e) => on(Number(e.target.value))} /></label>
  );
  const words_ = (label: string, key: 'memberships' | 'avoid') => (
    <label className="f">{label}<input defaultValue={h[key].join(', ')} onBlur={(e) => setH({ ...h, [key]: e.target.value.split(',').map((s) => s.trim()).filter(Boolean).map((s) => (key === 'avoid' ? s.toLowerCase() : s)) })} /></label>
  );
  const cycles = observedCycles([...data.offers, ...mine], data.stores);
  return (
    <>
      <h1>Your household</h1>
      <p className="mute">Saved only on this device.</p>
      <label className="f">Describe how you shop<textarea value={words} onChange={(e) => setWords(e.target.value)} placeholder="We buy chicken breast, eggs, rice and milk. No more than two stores." /></label>
      <button onClick={() => setRead(parsePreferences(words))}>Read it</button>
      {read && (
        <div className="card">
          <div>I understood: {read.items.join(', ') || 'no items'}{Object.entries(read.household).map(([k, v]) => ` · ${k}: ${v}`)}</div>
          <p className="mute">Only common staples and simple phrases are recognised. Check before applying.</p>
          <button className="primary" onClick={() => { read.items.forEach(addToList); setH({ ...h, ...read.household }); setRead(null); }}>Apply</button>
        </div>
      )}
      <div className="grid" style={{ marginTop: 12 }} key={JSON.stringify([h.memberships, h.avoid])}>
        {num('People', h.size, (size) => setH({ ...h, size }))}
        {num('Weekly budget $', h.weeklyBudget, (n) => setH({ ...h, weeklyBudget: n || null }))}
        <label className="f">Most stores per trip<select value={h.maxStops} onChange={(e) => setH({ ...h, maxStops: Number(e.target.value) as 1 | 2 | 3 })}>{[1, 2, 3].map((n) => <option key={n}>{n}</option>)}</select></label>
        {num('Travel cost per mile $', h.costPerMile, (costPerMile) => setH({ ...h, costPerMile }))}
        {words_('Memberships (e.g. BJ\'s)', 'memberships')}
        {words_('Foods to avoid', 'avoid')}
      </div>
      <label className="c"><input type="checkbox" checked={h.useCoupons} onChange={(e) => setH({ ...h, useCoupons: e.target.checked })} />I use digital coupons</label>
      <div className="row">
        <button onClick={() => navigator.geolocation.getCurrentPosition(
          (p) => setH({ ...h, home: { lat: p.coords.latitude, lon: p.coords.longitude, label: 'your location' } }),
          () => alert('Location was not available.'))}>Use my location</button>
        <span className="mute">Now: {h.home.label}</span>
      </div>
      <label className="f">Appearance<select value={theme} onChange={(e) => setTheme(e.target.value as 'auto')}><option value="auto">Match phone</option><option value="light">Light</option><option value="dark">Dark</option></select></label>

      <h2>Sale calendar</h2>
      {cycles.length === 0 && <p className="mute">No weekly pattern recorded from loaded ads yet. The cycles listed under Sources are reported, not confirmed.</p>}
      {cycles.map((c) => <div className="card" key={c.store.id}>{c.store.name}, {c.store.address.split(',')[0]}: {c.startDay}–{c.endDay} <span className="mute">({c.basis}, {c.weeks} week{c.weeks > 1 ? 's' : ''})</span></div>)}

      <h2>Sources</h2>
      {data.sources.map((s) => (
        <div className="card" key={s.chain}>
          <div className="row"><strong className="grow">{s.chain}</strong><span className="tag">{{ manual_only: 'manual entry', blocked: 'not reachable from build server', ok: 'automatic', failed: 'site error', not_investigated: 'not checked' }[s.status]}</span></div>
          <div className="mute">{s.format}{s.cycle ? ` · ${s.cycle.startDay}–${s.cycle.endDay} (${s.cycle.basis})` : ''} · last successful check: {s.lastSuccess ? new Date(s.lastSuccess).toLocaleDateString('en-US') : 'never'}</div>
          {s.note && <div className="mute">{s.note}</div>}
          {s.url && <a href={s.url} target="_blank" rel="noreferrer">Open</a>}
        </div>
      ))}
      <p className="mute">Store list: NY State Retail Food Stores licences, retrieved {new Date(data.storesAt).toLocaleDateString('en-US')}. A licence does not prove a store is open today.</p>

      <h2>Your entered deals ({mine.length})</h2>
      <label className="f">Open a CSV file
        <input type="file" accept=".csv,text/csv,text/plain" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); e.target.value = ''; }} />
      </label>
      <label className="f">Paste CSV<textarea value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={CSV_HEADER} /></label>
      <div className="row">
        <button onClick={() => {
          const r = parseCsv(csv, data.stores, new Date().toISOString());
          // importing the same file again must not duplicate entries
          const key = (o: Offer) => JSON.stringify([o.storeIds, o.title, o.brand, o.price, o.validFrom]);
          const have = new Set(mine.map(key));
          const fresh = r.offers.filter((o) => !have.has(key(o)));
          addOffers(fresh.map((o) => ({ ...o, id: `me-${crypto.randomUUID()}` })));
          alert(`Imported ${fresh.length} of ${r.offers.length} (duplicates skipped). ${r.errors.join('; ')}`);
        }}>Import</button>
        <button onClick={() => {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([JSON.stringify(mine, null, 2)], { type: 'application/json' }));
          a.download = `my-deals-${today}.json`;
          a.click();
        }}>Export</button>
        <button onClick={() => confirm('Delete every deal you entered?') && setMine(() => [])}>Delete all</button>
      </div>
    </>
  );
}
