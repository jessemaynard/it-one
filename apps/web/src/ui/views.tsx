import type { AccuracyResponse, HistoryResponse, Overview, PlanResponse, Station, StationArrivals } from '@ntl/shared';
import { useMemo, useState } from 'react';
import { app, clearFilters, focusOn, getJson, selectStation, selectTrain, setFilters, setMode, setPrefs, setView } from '../lib/app.ts';
import { age, clock, countdown } from '../lib/format.ts';
import { troubledFeeds } from '../lib/freshness.ts';
import { defaultPrefs, toggle } from '../lib/prefs.ts';
import { nearest, search } from '../lib/search.ts';
import { BOROUGHS, NO_FILTERS } from '../lib/urlState.ts';
import { AlertCard, Bullet, Bullets, Button, Empty, Section, useNow } from './common.tsx';
import { CommuteView } from './commute.tsx';
import { useApi } from './details.tsx';

const input = 'w-full rounded-lg border border-line bg-bg px-3 py-2 text-[13px] text-ink placeholder:text-dim';

export function StationRow({ station, extra }: { station: Station; extra?: string }) {
  return (
    <button type="button" onClick={() => selectStation(station.id)} className="flex w-full items-center justify-between gap-2 rounded-lg px-1.5 py-1.5 text-left hover:bg-hover">
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-medium">{station.name}</span>
        <span className="block truncate text-[11px] text-dim">{extra ?? [station.neighborhood, station.borough].filter(Boolean).join(' · ')}</span>
      </span>
      <Bullets ids={station.routes} size={16} />
    </button>
  );
}

function LineDiagram({ routeId }: { routeId: string }) {
  const network = app.use((s) => s.network)!;
  const trains = app.use((s) => s.trains);
  const stations = app.use((s) => s.stations);
  const [dir, setDir] = useState<'N' | 'S'>('S');
  const longest = (d: 'N' | 'S') => network.linePatterns.filter((p) => p.routeId === routeId && p.direction === d).sort((a, b) => b.stationIds.length - a.stationIds.length || b.tripCount - a.tripCount)[0];
  const pattern = longest(dir);
  if (!pattern) return <Empty>No scheduled pattern for this direction.</Empty>;
  const at = new Map<string, string[]>();
  for (const t of trains.values()) {
    if (t.routeId !== routeId || t.direction !== dir || !t.nextStationId || t.classification === 'schedule' || t.classification === 'unknown') continue;
    at.set(t.nextStationId, [...(at.get(t.nextStationId) ?? []), t.id]);
  }
  const color = network.routes.find((r) => r.id === routeId)?.color;
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-2">
        {(['S', 'N'] as const).map((d) => (
          <Button key={d} active={dir === d} onClick={() => setDir(d)}>To {stations.get(longest(d)?.stationIds.at(-1) ?? '')?.name ?? (d === 'N' ? 'north' : 'south')}</Button>
        ))}
      </div>
      <p className="mb-1 text-[11px] text-dim">Longest scheduled stop pattern. ▶ marks a live train heading to that stop.</p>
      <ol>
        {pattern.stationIds.map((sid) => (
          <li key={sid} className="flex items-stretch gap-2">
            <span className="w-1.5 shrink-0" style={{ background: color }} />
            <button type="button" className="flex-1 rounded px-1 py-1 text-left text-[13px] hover:bg-hover" onClick={() => selectStation(sid)}>{stations.get(sid)?.name ?? sid}</button>
            {(at.get(sid) ?? []).map((tid) => (
              <button key={tid} type="button" aria-label={`Select train approaching ${stations.get(sid)?.name}`} className="self-center px-1 text-accent" onClick={() => selectTrain(tid)}>▶</button>
            ))}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Lines() {
  const routes = app.use((s) => s.network?.routes);
  const alerts = app.use((s) => s.alerts);
  const trains = app.use((s) => s.trains);
  const filters = app.use((s) => s.filters);
  const favRoutes = app.use((s) => s.prefs.favRoutes);
  const [open, setOpen] = useState<string | null>(filters.routes[0] ?? null);
  if (!routes) return <Section title="Lines"><Empty>Loading the network…</Empty></Section>;
  const sorted = [...routes].sort((a, b) => a.sortOrder - b.sortOrder);
  const counts = new Map<string, number>();
  for (const t of trains.values()) if (t.classification !== 'schedule' && t.classification !== 'unknown') counts.set(t.routeId, (counts.get(t.routeId) ?? 0) + 1);
  return (
    <>
      <Section title="Filter map by line" aside={filters.routes.length > 0 && <Button onClick={() => setFilters({ routes: [] })}>Show all</Button>}>
        <div className="flex flex-wrap gap-1.5">
          {sorted.map((r) => (
            <button key={r.id} type="button" aria-pressed={filters.routes.includes(r.id)} aria-label={`Filter ${r.shortName} (${r.id})`}
              onClick={() => { setFilters({ routes: toggle(filters.routes, r.id) }); setOpen(r.id); }}
              className={`rounded-full p-0.5 ${filters.routes.includes(r.id) ? 'ring-2 ring-accent' : filters.routes.length ? 'opacity-40' : ''}`}>
              <Bullet id={r.id} size={30} />
            </button>
          ))}
        </div>
      </Section>
      <Section title="Lines">
        <ul>
          {sorted.map((r) => {
            const mine = (alerts?.alerts ?? []).filter((a) => a.activeNow && a.routeIds.includes(r.id));
            const major = mine.some((a) => a.severity === 'major'), minor = mine.some((a) => a.severity === 'minor');
            return (
              <li key={r.id}>
                <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)} className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left hover:bg-hover">
                  <Bullet id={r.id} />
                  <span className="min-w-0 flex-1 truncate text-[13px]">{r.longName}</span>
                  {(major || minor) && <span className="text-[11px] font-semibold" style={{ color: major ? '#ff5a5f' : '#ffb020' }}>{major ? 'Major' : 'Minor'}</span>}
                  <span className="w-12 text-right text-[12px] tabular-nums text-dim">{counts.get(r.id) ?? 0} live</span>
                </button>
                {open === r.id && (
                  <div className="space-y-2 pb-3 pl-2 pt-1">
                    <p className="text-[12px] text-dim">{r.description}</p>
                    <Button active={favRoutes.includes(r.id)} onClick={() => setPrefs({ favRoutes: toggle(favRoutes, r.id) })}>{favRoutes.includes(r.id) ? '★ Saved' : '☆ Save line'}</Button>
                    {mine.map((a) => <AlertCard key={a.id} alert={a} />)}
                    <LineDiagram routeId={r.id} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Section>
    </>
  );
}

function StationPicker({ label, value, onPick }: { label: string; value: string | null; onPick: (id: string | null) => void }) {
  const network = app.use((s) => s.network);
  const [q, setQ] = useState('');
  const current = app.use((s) => (value ? s.stations.get(value) : undefined));
  const hits = q && network ? search(q, [], network.stations, [], 20).filter((h) => h.kind === 'station').slice(0, 5) : [];
  return (
    <div>
      <input className={input} aria-label={label} placeholder={label} value={current ? current.name : q}
        onChange={(e) => { onPick(null); setQ(e.target.value); }} />
      {!current && hits.map((h) => (
        <button key={h.id} type="button" className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-[13px] hover:bg-hover" onClick={() => { onPick(h.id); setQ(''); }}>
          {h.label}{h.kind === 'station' && <Bullets ids={h.routes} size={14} />}
        </button>
      ))}
    </div>
  );
}

function Planner() {
  const stations = app.use((s) => s.stations);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [result, setResult] = useState<PlanResponse | string | null>(null);
  const name = (id: string) => stations.get(id)?.name ?? id;
  const run = () => {
    setResult('Planning…');
    getJson<PlanResponse>(`/api/plan?from=${encodeURIComponent(from!)}&to=${encodeURIComponent(to!)}`)
      .then(setResult).catch((e: Error) => setResult(`Could not plan this trip (${e.message}).`));
  };
  return (
    <Section title="Plan a trip · timetable based">
      <div className="space-y-2">
        <StationPicker label="From station" value={from} onPick={(v) => { setFrom(v); setResult(null); }} />
        <StationPicker label="To station" value={to} onPick={(v) => { setTo(v); setResult(null); }} />
        <Button onClick={run} disabled={!from || !to}>Find trips</Button>
        {typeof result === 'string' && <Empty>{result}</Empty>}
        {result && typeof result !== 'string' && (
          <>
            <p className="text-[12px] text-dim">Timetable estimate, not live train positions. {result.note}</p>
            {!result.itineraries.length && <Empty>No itinerary found.</Empty>}
            {result.itineraries.map((it, i) => (
              <div key={i} className="rounded-lg border border-line p-2 text-[13px]" data-testid="itinerary">
                <div className="font-semibold tabular-nums">{clock(it.depart)} → {clock(it.arrive)} <span className="font-normal text-dim">· {Math.round((it.arrive - it.depart) / 60)} min · {it.transfers} transfer{it.transfers === 1 ? '' : 's'}</span></div>
                {it.legs.map((l, j) => (
                  <div key={j} className="mt-1 flex items-center gap-2">
                    {l.kind === 'ride' && l.routeId ? <Bullet id={l.routeId} size={18} /> : <span className="w-[18px] text-center text-dim">⇄</span>}
                    <span>{l.kind === 'ride' ? `${name(l.fromStationId)} to ${name(l.toStationId)} · ${l.stops} stop${l.stops === 1 ? '' : 's'}${l.headsignStationId ? ` · toward ${name(l.headsignStationId)}` : ''}` : `Transfer to ${name(l.toStationId)}`}</span>
                  </div>
                ))}
              </div>
            ))}
          </>
        )}
      </div>
    </Section>
  );
}

function Stations() {
  const network = app.use((s) => s.network);
  const borough = app.use((s) => s.filters.borough);
  const [q, setQ] = useState('');
  const [near, setNear] = useState<{ station: Station; metres: number }[] | string | null>(null);
  const list = useMemo(() => {
    const all = [...(network?.stations ?? [])].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const found = q ? search(q, [], all, [], 500) : null;
    const ids = found ? new Set(found.flatMap((h) => (h.kind === 'station' ? [h.id] : all.filter((s) => s.neighborhood === h.id).map((s) => s.id)))) : null;
    return all.filter((s) => (!borough || s.borough === borough) && (!ids || ids.has(s.id)));
  }, [network, q, borough]);
  const locate = () => {
    if (!navigator.geolocation) return setNear('This browser does not offer location.');
    setNear('Locating…');
    navigator.geolocation.getCurrentPosition(
      (p) => { setNear(nearest(network?.stations ?? [], p.coords.longitude, p.coords.latitude)); focusOn(p.coords.longitude, p.coords.latitude, 14); },
      (e) => setNear(e.code === 1 ? 'Location permission was declined.' : 'Your location is not available.'),
      { timeout: 10000 },
    );
  };
  return (
    <>
      <Section title="Nearby" aside={<Button onClick={locate}>Use my location</Button>}>
        {typeof near === 'string' ? <Empty>{near}</Empty>
          : near ? near.map((n) => <StationRow key={n.station.id} station={n.station} extra={`${n.metres < 950 ? `${Math.round(n.metres / 10) * 10} m` : `${(n.metres / 1000).toFixed(1)} km`} away, straight line`} />)
          : <Empty>Your location is only read when you ask, and stays on this device.</Empty>}
      </Section>
      <Planner />
      <Section title={`Stations (${list.length})`}>
        <div className="mb-2 space-y-2">
          <input className={input} aria-label="Filter stations" placeholder="Name or neighborhood" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className={input} aria-label="Borough" value={borough ?? ''} onChange={(e) => setFilters({ borough: (e.target.value || null) as never })}>
            <option value="">All boroughs</option>
            {BOROUGHS.map((b) => <option key={b}>{b}</option>)}
          </select>
        </div>
        {list.slice(0, 150).map((s) => <StationRow key={s.id} station={s} />)}
        {list.length > 150 && <Empty>{list.length - 150} more. Type to narrow the list.</Empty>}
      </Section>
    </>
  );
}

function Alerts() {
  const alerts = app.use((s) => s.alerts);
  const routes = app.use((s) => s.filters.routes);
  const [when, setWhen] = useState<'now' | 'other'>('now');
  if (!alerts) return <Section title="Service alerts"><Empty>Alerts have not loaded yet.</Empty></Section>;
  const rank = { major: 0, minor: 1, info: 2 };
  const list = alerts.alerts
    .filter((a) => a.activeNow === (when === 'now') && (!routes.length || a.routeIds.some((r) => routes.includes(r))))
    .sort((a, b) => rank[a.severity] - rank[b.severity] || (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  return (
    <Section title={`MTA service alerts (${list.length})`}>
      {alerts.feed.state !== 'ok' && <p role="alert" className="mb-2 text-[13px] text-[#ffb020]">The alert feed is {alerts.feed.state}; this list may be incomplete.</p>}
      <div className="mb-2 flex gap-2">
        <Button active={when === 'now'} onClick={() => setWhen('now')}>Active now</Button>
        <Button active={when === 'other'} onClick={() => setWhen('other')}>Not active now</Button>
      </div>
      {routes.length > 0 && <p className="mb-2 text-[12px] text-dim">Showing lines <Bullets ids={routes} size={14} /></p>}
      <p className="mb-2 text-[11px] text-dim">The colour bar is this app’s grouping of MTA alert types, not an MTA severity rating.</p>
      <div className="space-y-2">{list.slice(0, 100).map((a) => <AlertCard key={a.id} alert={a} />)}</div>
      {list.length > 100 && <Empty>{list.length - 100} more. Filter by line to narrow.</Empty>}
      {!list.length && <Empty>No alerts to show.</Empty>}
    </Section>
  );
}

function PinCard({ stationId, routeId, direction }: { stationId: string; routeId: string; direction: 'N' | 'S' }) {
  const now = useNow();
  const station = app.use((s) => s.stations.get(stationId));
  const stations = app.use((s) => s.stations);
  const pins = app.use((s) => s.prefs.pins);
  const generated = app.use((s) => s.snapshot?.generatedAt);
  const { data, error } = useApi<StationArrivals>(`/api/stations/${encodeURIComponent(stationId)}/arrivals`, 20000, generated);
  const feeds = app.use((s) => s.snapshot?.feeds);
  const feedDown = troubledFeeds(feeds ?? [], [routeId]).length > 0;
  const next = (data ? (direction === 'N' ? data.north : data.south) : []).filter((a) => a.routeId === routeId && a.arrival - now > -30).slice(0, 2);
  const dest = next[0]?.destinationId ? stations.get(next[0].destinationId)?.name : null;
  return (
    <div className="flex items-center gap-2 rounded-lg border border-line p-2" data-testid="pin">
      <Bullet id={routeId} size={26} />
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => selectStation(stationId)}>
        <span className="block truncate text-[13px] font-medium">{station?.name ?? stationId}</span>
        <span className="block truncate text-[11px] text-dim">{dest ? `toward ${dest}` : direction === 'N' ? 'northbound' : 'southbound'}</span>
      </button>
      <span className="text-right tabular-nums">
        <span className="block text-base font-semibold">{error && !data ? '—' : next[0] ? countdown(next[0].arrival, now) : feedDown ? 'no data' : data ? 'none' : '…'}</span>
        {feedDown && next[0] && <span className="block text-[11px] text-[#ffb020]">old data</span>}
        {next[1] && <span className="block text-[11px] text-dim">then {countdown(next[1].arrival, now)}</span>}
      </span>
      <Button label="Remove pin" onClick={() => setPrefs({ pins: pins.filter((p) => !(p.stationId === stationId && p.routeId === routeId && p.direction === direction)) })}>✕</Button>
    </div>
  );
}

function Favorites() {
  const prefs = app.use((s) => s.prefs);
  const stations = app.use((s) => s.stations);
  const alerts = app.use((s) => s.alerts);
  const [name, setName] = useState('');
  const mine = (alerts?.alerts ?? []).filter((a) => a.activeNow && a.routeIds.some((r) => prefs.favRoutes.includes(r)));
  const applyPreset = (p: (typeof prefs.presets)[number]) => {
    setFilters({ routes: p.routes });
    const first = stations.get(p.stations[0]);
    if (first) focusOn(first.lon, first.lat, 13.5);
  };
  const empty = !prefs.favStations.length && !prefs.favRoutes.length;
  return (
    <>
      <Section title="Pinned countdowns">
        <div className="space-y-2">{prefs.pins.map((p) => <PinCard key={`${p.stationId}${p.routeId}${p.direction}`} {...p} />)}</div>
        {!prefs.pins.length && <Empty>Pin a line and direction from any station.</Empty>}
      </Section>
      <Section title="Stations">
        {prefs.favStations.map((id) => stations.get(id)).filter((s): s is Station => !!s).map((s) => <StationRow key={s.id} station={s} />)}
        {!prefs.favStations.length && <Empty>Save stations to find them here.</Empty>}
      </Section>
      <Section title="Lines" aside={prefs.favRoutes.length > 0 && <Button onClick={() => setFilters({ routes: prefs.favRoutes })}>Show on map</Button>}>
        {prefs.favRoutes.length ? <Bullets ids={prefs.favRoutes} size={26} /> : <Empty>Save lines to get their alerts here.</Empty>}
        <div className="mt-2 space-y-2">{mine.map((a) => <AlertCard key={a.id} alert={a} />)}</div>
        {prefs.favRoutes.length > 0 && alerts && !mine.length && <Empty>No active alerts on your lines.</Empty>}
      </Section>
      <Section title="Commute presets">
        <div className="space-y-1.5">
          {prefs.presets.map((p) => (
            <div key={p.id} className="flex items-center gap-2">
              <Button className="flex-1 text-left" onClick={() => applyPreset(p)}>{p.name} <span className="text-dim">· {p.stations.length} station{p.stations.length === 1 ? '' : 's'}, {p.routes.length} line{p.routes.length === 1 ? '' : 's'}</span></Button>
              <Button label={`Delete preset ${p.name}`} onClick={() => setPrefs({ presets: prefs.presets.filter((x) => x.id !== p.id) })}>✕</Button>
            </div>
          ))}
        </div>
        <form className="mt-2 flex gap-2" onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || empty) return;
          setPrefs({ presets: [...prefs.presets, { id: String(Date.now()), name: name.trim(), stations: prefs.favStations, routes: prefs.favRoutes }] });
          setName('');
        }}>
          <input className={input} aria-label="Preset name" placeholder="Name, e.g. Morning" value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" disabled={!name.trim() || empty}>Save</Button>
        </form>
        <p className="mt-1 text-[11px] text-dim">A preset stores your current saved stations and lines.</p>
      </Section>
    </>
  );
}

const Stat = ({ label, value }: { label: string; value: string | number }) => (
  <div className="rounded-lg border border-line p-2">
    <div className="text-xl font-semibold tabular-nums">{value}</div>
    <div className="text-[11px] text-dim">{label}</div>
  </div>
);

function Accuracy() {
  const { data, error } = useApi<AccuracyResponse>('/api/accuracy', 60000);
  if (!data) return <Empty>{error ? `Unavailable (${error.message}).` : 'Loading…'}</Empty>;
  return (
    <>
      {data.buckets.length ? (
        <table className="w-full text-right text-[12px] tabular-nums">
          <thead className="text-dim"><tr><th className="text-left font-medium">Min ahead</th><th className="font-medium">Samples</th><th className="font-medium">Median</th><th className="font-medium">90th pct</th><th className="font-medium">Bias</th></tr></thead>
          <tbody>{data.buckets.map((b) => <tr key={b.leadMinutes} className="border-t border-line"><td className="text-left">{b.leadMinutes}</td><td>{b.samples}</td><td>{Math.round(b.medianAbsErrorSeconds)}s</td><td>{Math.round(b.p90AbsErrorSeconds)}s</td><td>{Math.round(b.meanBiasSeconds)}s</td></tr>)}</tbody>
        </table>
      ) : <Empty>No arrivals have been observed yet.</Empty>}
      <p className="mt-1 text-[11px] text-dim">{data.note}{data.since ? ` Since ${clock(data.since)}.` : ''}</p>
    </>
  );
}

function OverviewView() {
  const generated = app.use((s) => s.snapshot?.generatedAt);
  const density = app.use((s) => s.density);
  const stations = app.use((s) => s.stations);
  const trains = app.use((s) => s.trains);
  const alerts = app.use((s) => s.alerts);
  const now = useNow();
  const { data, error } = useApi<Overview>('/api/overview', 15000, generated);
  const [minutes, setMinutes] = useState(60);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const approaching = [...new Set([...trains.values()].filter((t) => t.nextStationId && t.nextArrival && t.nextArrival - now < 120 && t.nextArrival - now > -30 && t.classification !== 'schedule' && t.classification !== 'stale').map((t) => t.nextStationId!))];
  const playback = () => {
    setHistoryError(null);
    getJson<HistoryResponse>(`/api/history?minutes=${minutes}`).then((h) => {
      if (!h.frames.length) return setHistoryError('No recorded positions yet.');
      setView('map');
      const mode = app.get().mode;
      if (mode === 'follow') setMode(app.get().prefs.mode);
      app.set({ history: { data: h, t: h.frames[0].t, playing: true, speed: 30 } });
    }).catch((e: Error) => setHistoryError(`History unavailable (${e.message}).`));
  };
  const major = (alerts?.alerts ?? []).filter((a) => a.activeNow && a.severity === 'major');
  return (
    <>
      {!data && <Section title="System overview"><Empty>{error ? `Overview unavailable (${error.message}).` : 'Loading…'}</Empty></Section>}
      {data && (
        <>
          <Section title="Trips in the feeds (computed by this app)">
            <div className="grid grid-cols-3 gap-2">
              <Stat label="Trips" value={data.totals.trains} /><Stat label="Assigned" value={data.totals.assigned} /><Stat label="Estimated" value={data.totals.estimated} />
              <Stat label="Reported" value={data.totals.reported} /><Stat label="Schedule only" value={data.totals.schedule} /><Stat label="Stale" value={data.totals.stale} />
              <Stat label="Unknown, not drawn" value={data.totals.unknown} /><Stat label="Stations, train due" value={data.stationsWithApproachingTrain} />
              <Stat label="Oldest feed" value={age(data.oldestFeedAgeSeconds)} />
            </div>
            <p className="mt-2 text-[12px] text-dim">Last successful update {clock(data.lastSuccessfulUpdate)}.</p>
            <div className="mt-2"><Button active={density} onClick={() => app.set({ density: !density })}>Train density layer</Button></div>
          </Section>
          <Section title="Major disruptions (MTA alerts)">
            <div className="space-y-2">{major.slice(0, 5).map((a) => <AlertCard key={a.id} alert={a} />)}</div>
            {major.length > 5 && <Button className="mt-2" onClick={() => setView('alerts')}>All {major.length} major alerts</Button>}
            {!major.length && <Empty>{alerts?.feed.state === 'ok' ? 'No active major alerts.' : 'Alert feed unavailable.'}</Empty>}
          </Section>
          <Section title="Lines">
            <table className="w-full text-[12px]">
              <thead className="text-[11px] text-dim">
                <tr><th /><th className="text-left font-medium">Official MTA alerts</th><th colSpan={3} className="border-l border-line pl-2 text-right font-medium">Computed by app</th></tr>
                <tr><th /><th /><th className="border-l border-line pl-2 text-right font-medium">Live</th><th className="text-right font-medium">N/S</th><th className="text-right font-medium">Stale</th></tr>
              </thead>
              <tbody>
                {data.lines.map((l) => (
                  <tr key={l.routeId} className="border-t border-line align-top">
                    <td className="py-1 pr-2"><Bullet id={l.routeId} size={18} /></td>
                    <td className="py-1" style={{ color: l.official.worst === 'major' ? '#ff5a5f' : l.official.worst === 'minor' ? '#ffb020' : undefined }}>{l.official.alertTypes.join(', ') || <span className="text-dim">none</span>}</td>
                    <td className="border-l border-line py-1 pl-2 text-right tabular-nums">{l.computed.assigned}</td>
                    <td className="py-1 text-right tabular-nums text-dim">{l.computed.northbound}/{l.computed.southbound}</td>
                    <td className="py-1 text-right tabular-nums text-dim">{l.computed.stale}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
          <Section title="Feeds">
            <ul className="space-y-1">
              {data.feeds.map((f) => (
                <li key={f.id} className="flex items-center gap-2 text-[12px]">
                  <span className="size-2 shrink-0 rounded-full" style={{ background: f.state === 'ok' ? '#3ddc84' : f.state === 'down' ? '#ff5a5f' : '#ffb020' }} />
                  <span className="flex-1 truncate" title={f.error ?? undefined}>{f.label}</span>
                  <span className="text-dim">{f.state}</span>
                  <span className="w-24 text-right tabular-nums text-dim">{f.feedTimestamp ? `${age(now - f.feedTimestamp)} old` : 'no data'}</span>
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
      <Section title={`Stations with a train due within 2 min (${approaching.length})`}>
        <div className="scroll max-h-40">{approaching.map((id) => stations.get(id)).filter((s): s is Station => !!s).map((s) => <StationRow key={s.id} station={s} />)}</div>
        {!approaching.length && <Empty>None right now.</Empty>}
      </Section>
      <Section title="History playback">
        <div className="flex gap-2">
          <select className={input} aria-label="History range" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            <option value={15}>Last 15 minutes</option><option value={60}>Last hour</option><option value={180}>Last 3 hours</option>
          </select>
          <Button onClick={playback}>Replay</Button>
        </div>
        {historyError && <p className="mt-1 text-[12px] text-dim">{historyError}</p>}
      </Section>
      <Section title="Arrival prediction accuracy"><Accuracy /></Section>
    </>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 py-1 text-[13px]">
      {label}
      <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function Settings() {
  const p = app.use((s) => s.prefs);
  const filters = app.use((s) => s.filters);
  return (
    <>
      <Section title="Appearance">
        <div className="mb-2 flex gap-2">{(['dark', 'light'] as const).map((t) => <Button key={t} active={p.theme === t} onClick={() => setPrefs({ theme: t })}>{t === 'dark' ? 'Dark' : 'Light'}</Button>)}</div>
        <Check label="Station names" checked={p.labels} onChange={(v) => setPrefs({ labels: v })} />
        <Check label="3D buildings (City mode)" checked={p.buildings} onChange={(v) => setPrefs({ buildings: v })} />
        <Check label="Reduce motion" checked={p.reduceMotion} onChange={(v) => { setPrefs({ reduceMotion: v }); if (v && app.get().mode === 'cinematic') setMode(p.mode); }} />
      </Section>
      <Section title="Trains shown">
        <Check label="Schedule-only trips (hollow rings)" checked={p.showSchedule} onChange={(v) => setPrefs({ showSchedule: v })} />
        <Check label="Stale trains (amber !)" checked={p.showStale} onChange={(v) => setPrefs({ showStale: v })} />
      </Section>
      <Section title="Filters">
        <Button onClick={clearFilters} disabled={JSON.stringify(filters) === JSON.stringify(NO_FILTERS)}>Clear all filters</Button>
      </Section>
      <Section title="This device">
        <Button onClick={() => setPrefs(defaultPrefs({ reducedMotion: p.reduceMotion }))}>Reset settings and favorites</Button>
        <p className="mt-2 text-[12px] text-dim">Preferences are stored only in this browser. No analytics, no third-party services.</p>
      </Section>
    </>
  );
}

export const VIEW_TITLES = { commute: 'Commute', lines: 'Train lines', stations: 'Stations', alerts: 'Service alerts', favorites: 'Favorites', overview: 'System overview', settings: 'Settings' } as const;
export const VIEW_BODIES = { commute: CommuteView, lines: Lines, stations: Stations, alerts: Alerts, favorites: Favorites, overview: OverviewView, settings: Settings };
