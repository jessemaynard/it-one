import { useEffect, useRef, useState } from 'react';
import { app, clearFilters, focusOn, selectStation, serverNow, setFilters, setMode, setView, webgl2 } from '../lib/app.ts';
import { age, clock } from '../lib/format.ts';
import { health } from '../lib/freshness.ts';
import { commute } from '../lib/commute.ts';
import { search, type Hit } from '../lib/search.ts';
import { BOROUGHS, MODES, VIEWS, type Mode, type View } from '../lib/urlState.ts';
import { Bullet, Bullets, Button, useNow } from './common.tsx';
import { StationPanel, TrainPanel } from './details.tsx';
import { VIEW_BODIES, VIEW_TITLES } from './views.tsx';

const NAV: Record<View, { label: string; short: string; icon: string }> = {
  map: { label: 'Live Map', short: 'Map', icon: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Zm0 0v14m6-12v14' },
  commute: { label: 'Commute and buses', short: 'Commute', icon: 'M5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm14-10a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM7 17h9a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h8' },
  lines: { label: 'Train Lines', short: 'Lines', icon: 'M4 6h10a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h11M4 6h.01M20 18h.01' },
  stations: { label: 'Stations', short: 'Stations', icon: 'M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11Zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z' },
  alerts: { label: 'Service Alerts', short: 'Alerts', icon: 'M12 4 2.5 20h19L12 4Zm0 6v4m0 3h.01' },
  favorites: { label: 'Favorites', short: 'Saved', icon: 'm12 3 2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9L12 3Z' },
  overview: { label: 'System Overview', short: 'System', icon: 'M4 20V10m5 10V4m6 16v-7m5 7V8' },
  settings: { label: 'Settings', short: 'Settings', icon: 'M4 7h10m4 0h2M4 17h4m4 0h8M16 5v4M10 15v4' },
};
const Icon = ({ d, className = 'size-[22px]' }: { d: string; className?: string }) => <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;

const MODE_LABEL: Record<Mode, string> = { city: 'City', underground: 'Underground', transit: 'Transit', '2d': '2D', follow: 'Follow', cinematic: 'Cinematic' };

/** Phones show the first four views as tabs; the rest sit behind "More". */
const PHONE_TABS: readonly View[] = VIEWS.slice(0, 4);

function Nav() {
  const view = app.use((s) => s.view);
  const alerts = app.use((s) => s.alerts);
  const [more, setMore] = useState(false);
  const major = alerts?.alerts.filter((a) => a.activeNow && a.severity === 'major').length ?? 0;
  const tab = (active: boolean) => `press relative flex flex-1 flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[10px] font-medium tracking-tight md:w-16 ${active ? 'text-accent md:bg-hover' : 'text-dim hover:text-ink md:hover:bg-hover'}`;
  const item = (v: View, className: string) => (
    <button key={v} type="button" aria-current={view === v ? 'page' : undefined} aria-label={NAV[v].label} title={NAV[v].label} onClick={() => { setView(v); setMore(false); }} className={`${tab(view === v)} ${className}`}>
      <Icon d={NAV[v].icon} />
      {NAV[v].short}
      {v === 'alerts' && major > 0 && <span className="absolute right-[18%] top-0.5 rounded-full bg-[#ff5a5f] px-1 text-[9px] font-bold text-black md:right-1">{major}</span>}
    </button>
  );
  const rest = VIEWS.filter((v) => !PHONE_TABS.includes(v));
  return (
    <nav aria-label="Main" className="glass pointer-events-auto z-30 flex justify-between max-md:z-40 gap-0.5 p-1 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:rounded-none max-md:border-x-0 max-md:border-b-0 max-md:pb-[max(4px,env(safe-area-inset-bottom))] md:absolute md:left-3 md:top-3 md:flex-col md:rounded-2xl">
      {VIEWS.map((v) => item(v, PHONE_TABS.includes(v) ? '' : 'max-md:hidden'))}
      <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className={`${tab(more || rest.includes(view))} md:hidden`}>
        {major > 0 && <span className="absolute right-[18%] top-0.5 rounded-full bg-[#ff5a5f] px-1 text-[9px] font-bold text-black">{major}</span>}
        <Icon d="M5 12h.01M12 12h.01M19 12h.01" />
        More
      </button>
      {more && (
        <div className="glass absolute bottom-full right-1 mb-2 flex w-56 gap-0.5 rounded-2xl p-1 md:hidden">{rest.map((v) => item(v, ''))}</div>
      )}
    </nav>
  );
}

function Search() {
  const network = app.use((s) => s.network);
  const trains = app.use((s) => s.trains);
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  const hits = q && network ? search(q, network.routes, network.stations, [...trains.values()]) : [];
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement).tagName)) { e.preventDefault(); ref.current?.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const pick = (h: Hit) => {
    setQ('');
    ref.current?.blur();
    if (h.kind === 'station') selectStation(h.id);
    else if (h.kind === 'route') { setFilters({ routes: [h.id], destination: null }); app.set({ station: null, train: null }); }
    else if (h.kind === 'destination') { setFilters({ destination: h.id }); app.set({ station: null, train: null, view: 'map' }); }
    else {
      const list = network!.stations.filter((s) => s.neighborhood === h.id);
      app.set({ view: 'map', station: null, train: null });
      focusOn(list.reduce((a, s) => a + s.lon, 0) / list.length, list.reduce((a, s) => a + s.lat, 0) / list.length, 14);
    }
  };
  return (
    <div className="relative min-w-0 flex-1 md:w-80 md:flex-none">
      <span className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-dim"><Icon d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 4 4" className="size-[18px]" /></span>
      <input
        ref={ref} role="combobox" aria-expanded={hits.length > 0} aria-controls="search-results" aria-label="Search stations, neighborhoods, lines and destinations"
        placeholder="Search station, area, line" value={q} autoComplete="off"
        onChange={(e) => { setQ(e.target.value); setIndex(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(i + 1, hits.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)); }
          else if (e.key === 'Enter' && hits[index]) pick(hits[index]);
          else if (e.key === 'Escape') { setQ(''); e.stopPropagation(); }
        }}
        className="glass w-full rounded-2xl py-3 pl-11 pr-3.5 text-[16px] text-ink placeholder:text-dim md:text-[14px]"
      />
      {q && (
        <ul id="search-results" role="listbox" className="glass scroll absolute inset-x-0 top-full z-40 mt-1 max-h-80 rounded-xl p-1">
          {hits.map((h, i) => (
            <li key={h.kind + h.id} role="option" aria-selected={i === index}>
              <button type="button" onClick={() => pick(h)} className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left ${i === index ? 'bg-hover' : 'hover:bg-hover'}`}>
                {h.kind === 'route' && <Bullet id={h.id} />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{h.label}</span>
                  <span className="block truncate text-[11px] text-dim">{h.detail}</span>
                </span>
                {h.kind === 'station' && <Bullets ids={h.routes} size={16} />}
              </button>
            </li>
          ))}
          {!hits.length && <li className="px-3 py-2 text-[13px] text-dim">No matches.</li>}
        </ul>
      )}
    </div>
  );
}

function Status() {
  useNow();
  const snapshot = app.use((s) => s.snapshot);
  const conn = app.use((s) => s.conn);
  const replay = app.use((s) => !!s.history);
  const live = health(snapshot, conn, serverNow());
  const h = replay ? { level: 'none' as const, label: 'History', age: null } : live;
  const color = replay ? '#ffbe3c' : { live: '#3ddc84', degraded: '#ffb020', stale: '#ff5a5f', none: '#8b95a8' }[h.level];
  return (
    <button type="button" data-testid="status" onClick={() => setView('overview')} className="glass press pointer-events-auto flex shrink-0 items-center gap-2 self-stretch rounded-2xl px-3.5 text-[13px]" aria-label={`Data status: ${h.label}, age ${age(h.age)}`}>
      <span className="size-2.5 rounded-full" style={{ background: color }} />
      <span className="font-semibold">{h.label}</span>
      <span className="tabular-nums text-dim">{h.age === null ? '' : age(h.age)}</span>
    </button>
  );
}

function Banners() {
  useNow();
  const snapshot = app.use((s) => s.snapshot);
  const conn = app.use((s) => s.conn);
  const networkError = app.use((s) => s.networkError);
  const network = app.use((s) => s.network);
  const mode = app.use((s) => s.mode);
  const basemap = app.use((s) => s.basemap);
  const h = health(snapshot, conn, serverNow());
  const picking = commute.use((c) => c.picking);
  const box = 'pointer-events-auto max-w-full rounded-full px-3.5 py-1.5 text-center text-[12px] font-semibold shadow-lg';
  return (
    <div className="flex flex-col items-center gap-1.5" aria-live="polite">
      {picking && <div className={`${box} glass`}>Tap the map to set {picking === 'home' ? 'Home' : 'Work'} <button type="button" className="ml-2 font-bold text-accent" onClick={() => commute.set({ picking: null })}>Cancel</button></div>}
      {snapshot?.source === 'test' && <div className={`${box} bg-[#b14cff] text-black`} data-testid="test-banner">TEST DATA — these are not real trains</div>}
      {networkError && !network && <div role="alert" className={`${box} bg-[#ff5a5f] text-black`}>The route network could not be loaded. Retrying…</div>}
      {h.banner && <div role="alert" data-testid="health-banner" className={`${box} ${h.level === 'degraded' ? 'bg-[#ffb020]' : 'bg-[#ff5a5f]'} text-black`}>{h.banner}</div>}
      {mode === 'underground' && <div className={`${box} glass !font-medium text-dim`}><span className="max-md:hidden">Underground view · schematic vertical positioning, not to scale</span><span className="md:hidden">Depth is schematic, not to scale</span></div>}
      {mode === 'transit' && <div className={`${box} glass`}>Simplified geographic transit map</div>}
      {!webgl2 && <div className={`${box} glass`}>This device has no WebGL2: showing the lightweight 2D map.</div>}
      {basemap === false && mode === 'city' && <div className={`${box} glass !font-normal text-dim`}>Street and building basemap not installed.</div>}
    </div>
  );
}

function ModeBar() {
  const mode = app.use((s) => s.mode);
  const reduce = app.use((s) => s.prefs.reduceMotion);
  const train = app.use((s) => s.train);
  const usable = (m: Mode) => (webgl2 || m === '2d') && (m !== 'follow' || !!train) && (m !== 'cinematic' || !reduce);
  return (
    <>
      <div role="group" aria-label="Map mode" className="glass pointer-events-auto hidden gap-1 rounded-xl p-1 md:flex">
        {MODES.map((m) => <Button key={m} active={mode === m} disabled={!usable(m)} onClick={() => setMode(m)} className="!border-transparent aria-pressed:!border-accent">{MODE_LABEL[m]}</Button>)}
      </div>
      <div className="glass float press pointer-events-auto relative text-ink md:hidden" title={`Map mode: ${MODE_LABEL[mode]}`}>
        <Icon d="m12 4 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5" />
        <select aria-label="Map mode" className="absolute inset-0 size-full cursor-pointer rounded-full text-[16px] opacity-0" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
          {MODES.map((m) => <option key={m} value={m} disabled={!usable(m)}>{MODE_LABEL[m]}</option>)}
        </select>
      </div>
    </>
  );
}

function FilterBar() {
  const [open, setOpen] = useState(false);
  const f = app.use((s) => s.filters);
  const dest = app.use((s) => (s.filters.destination ? s.stations.get(s.filters.destination)?.name : null));
  const count = f.routes.length + +!!f.borough + +!!f.direction + +f.disrupted + +!!f.destination;
  const select = 'rounded-lg border border-line bg-bg px-2 py-1.5 text-[13px] text-ink';
  return (
    <div className="pointer-events-auto relative">
      <button type="button" aria-expanded={open} aria-label="Filters" onClick={() => setOpen(!open)} className={`glass press rounded-2xl px-3.5 py-2 text-[13px] font-medium max-md:grid max-md:size-12 max-md:place-items-center max-md:rounded-full max-md:p-0 ${count ? 'text-accent' : ''}`}>
        <span className="max-md:hidden">Filters{count ? ` · ${count}` : ''}</span>
        <span className="relative md:hidden">
          <Icon d="M4 7h16M7 12h10m-7 5h4" />
          {count > 0 && <span className="absolute -right-2.5 -top-2.5 grid size-4 place-items-center rounded-full bg-accent text-[10px] font-bold text-white">{count}</span>}
        </span>
      </button>
      {open && (
        <div className="glass absolute right-0 top-full z-40 mt-1 flex w-64 max-md:bottom-full max-md:top-auto max-md:mb-2 flex-col gap-2 rounded-xl p-3">
          <select aria-label="Filter by borough" className={select} value={f.borough ?? ''} onChange={(e) => setFilters({ borough: (e.target.value || null) as never })}>
            <option value="">All boroughs</option>
            {BOROUGHS.map((b) => <option key={b}>{b}</option>)}
          </select>
          <select aria-label="Filter by direction" className={select} value={f.direction ?? ''} onChange={(e) => setFilters({ direction: (e.target.value || null) as never })}>
            <option value="">Both directions</option>
            <option value="N">Northbound (GTFS)</option>
            <option value="S">Southbound (GTFS)</option>
          </select>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={f.disrupted} onChange={(e) => setFilters({ disrupted: e.target.checked })} />Only lines with active alerts</label>
          {f.routes.length > 0 && <div className="text-[12px]">Lines <Bullets ids={f.routes} size={16} /></div>}
          {dest && <div className="text-[12px]">Bound for {dest}</div>}
          <div className="flex gap-2">
            <Button onClick={() => { setView('lines'); setOpen(false); }}>Choose lines</Button>
            <Button onClick={clearFilters} disabled={!count}>Clear</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Legend() {
  const showSchedule = app.use((s) => s.prefs.showSchedule);
  const dot = 'inline-block size-2.5 rounded-full';
  return (
    <div className="glass pointer-events-auto hidden items-center gap-3 rounded-lg px-2.5 py-1 text-[11px] md:flex" role="group" aria-label="Legend">
      <span className="flex items-center gap-1.5"><i className={`${dot} bg-accent ring-2 ring-ink`} />Reported</span>
      <span className="flex items-center gap-1.5"><i className={`${dot} bg-accent`} />Estimated</span>
      {showSchedule && <span className="flex items-center gap-1.5"><i className={`${dot} border-2 border-accent`} />Schedule only</span>}
      <span className="flex items-center gap-1.5"><i className="inline-flex size-3.5 items-center justify-center rounded-full bg-[#ffb020] text-[10px] font-bold leading-none text-black">!</i>Stale</span>
    </div>
  );
}

function HistoryBar() {
  const h = app.use((s) => s.history);
  useEffect(() => {
    if (!h?.playing) return;
    let last = performance.now();
    const t = setInterval(() => {
      const cur = app.get().history;
      if (!cur) return;
      const now = performance.now();
      const end = cur.data.frames.at(-1)!.t;
      const next = Math.min(end, cur.t + ((now - last) / 1000) * cur.speed);
      last = now;
      app.set({ history: { ...cur, t: next, playing: next < end } });
    }, 100);
    return () => clearInterval(t);
  }, [h?.playing]);
  if (!h) return null;
  const first = h.data.frames[0].t, end = h.data.frames.at(-1)!.t;
  return (
    <div className="pointer-events-auto w-full max-w-2xl rounded-xl border-2 border-[#ffbe3c] bg-panel p-3 shadow-xl" data-testid="history-bar">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <strong className="text-[13px] uppercase tracking-wide text-[#c78a00] dark:text-[#ffbe3c]">History playback — not live</strong>
        <span className="tabular-nums">{clock(h.t)}</span>
        <Button onClick={() => app.set({ history: null })}>Return to live</Button>
      </div>
      <input type="range" aria-label="History time" className="w-full accent-[#ffbe3c]" min={first} max={end} step={1} value={h.t} onChange={(e) => app.set({ history: { ...h, t: Number(e.target.value), playing: false } })} />
      <div className="flex flex-wrap items-center gap-1.5">
        <Button onClick={() => app.set({ history: { ...h, t: h.t >= end ? first : h.t, playing: !h.playing } })}>{h.playing ? 'Pause' : 'Play'}</Button>
        {[1, 10, 30, 60, 120].map((s) => <Button key={s} active={h.speed === s} onClick={() => app.set({ history: { ...h, speed: s } })}>{s}×</Button>)}
      </div>
    </div>
  );
}

function Panels() {
  const view = app.use((s) => s.view);
  const station = app.use((s) => s.station);
  const train = app.use((s) => s.train);
  const sheet = 'glass sheet scroll pointer-events-auto z-20 max-md:fixed max-md:inset-x-0 max-md:bottom-[58px] max-md:rounded-t-[28px] max-md:rounded-b-none md:absolute md:bottom-10 md:rounded-3xl';
  const detail = train ? <TrainPanel id={train} key={train} /> : station ? <StationPanel id={station} key={station} /> : null;
  const [tall, setTall] = useState(false);
  const picking = commute.use((c) => c.picking);
  // while a place is being picked on the map, phones need the map uncovered
  const Body = view !== 'map' ? VIEW_BODIES[view] : null;
  const grip = (
    <button type="button" aria-label={tall ? 'Shrink panel' : 'Expand panel'} onClick={() => setTall(!tall)} className="sticky top-0 z-20 flex w-full justify-center py-2 md:hidden">
      <span className="h-[5px] w-9 rounded-full bg-dim/50" />
    </button>
  );
  const height = tall ? 'max-md:h-[72dvh]' : 'max-md:max-h-[45dvh]';
  return (
    <>
      {Body && (
        <aside aria-label={VIEW_TITLES[view as keyof typeof VIEW_TITLES]} className={`${sheet} ${height} ${detail || picking ? 'max-md:hidden' : ''} md:left-24 md:top-[72px] md:w-[360px]`}>
          {grip}
          <div className="flex items-center justify-between px-4 pb-2 pt-1 md:pt-4">
            <h1 className="text-[22px] font-bold tracking-tight">{VIEW_TITLES[view as keyof typeof VIEW_TITLES]}</h1>
            <button type="button" onClick={() => setView('map')} aria-label="Close panel" title="Close panel" className="press grid size-8 place-items-center rounded-full bg-hover text-dim"><Icon d="m7 7 10 10M17 7 7 17" className="size-4" /></button>
          </div>
          <Body />
        </aside>
      )}
      {detail && (
        <aside aria-label="Details" data-testid="detail" className={`${sheet} ${height} md:right-3 md:top-[124px] md:w-[360px]`}>
          {grip}
          {detail}
        </aside>
      )}
    </>
  );
}

export function Shell() {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const s = app.get();
      if (s.train || s.station) app.set({ train: null, station: null, mode: s.mode === 'follow' ? s.prefs.mode : s.mode });
      else if (s.view !== 'map') setView('map');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const history = app.use((s) => !!s.history);
  // on phones an open sheet covers the lower half, so the floating map buttons make way for it
  const sheetOpen = app.use((s) => s.view !== 'map' || !!s.station || !!s.train);
  return (
    <div className="pointer-events-none absolute inset-0">
      <Nav />
      <div className="absolute inset-x-2 top-2 z-30 flex flex-col gap-2 md:left-24 md:right-3 md:top-3">
        <div className="flex items-start gap-2">
          <div className="pointer-events-auto flex min-w-0 flex-1 md:flex-none"><Search /></div>
          <span className="hidden flex-1 md:block" />
          <Status />
        </div>
        <div className={`flex items-start justify-end gap-2 max-md:fixed max-md:bottom-[92px] max-md:right-3 max-md:flex-col max-md:items-end ${sheetOpen || history ? 'max-md:hidden' : ''}`}>
          <ModeBar />
          <FilterBar />
        </div>
      </div>
      <div className="absolute inset-x-2 top-[62px] z-10 md:left-24 md:right-3 md:top-[124px] xl:left-[480px] xl:right-[388px]"><Banners /></div>
      <Panels />
      <div className={`absolute inset-x-2 bottom-[84px] flex flex-col items-center gap-1.5 md:bottom-7 md:left-24 ${history ? 'z-30' : ''}`}>
        <HistoryBar />
        <Legend />
      </div>
      <footer className="pointer-events-auto absolute left-1 text-[10px] text-dim max-md:bottom-[62px] md:bottom-1 md:left-24">
        <span className="rounded bg-panel px-1.5 py-0.5"><span className="max-md:hidden">Data: MTA · © OpenStreetMap contributors, Overture Maps Foundation</span><span className="md:hidden">MTA · © OpenStreetMap · Overture</span></span>
      </footer>
    </div>
  );
}
