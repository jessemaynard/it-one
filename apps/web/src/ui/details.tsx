import type { Arrival, Direction, Station, StationArrivals, TrainDetail } from '@ntl/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { app, getJson, selectStation, selectTrain, setMode, setPrefs, webgl2 } from '../lib/app.ts';
import { age, CLASS_INFO, clock, countdown, directionLabel, statusText } from '../lib/format.ts';
import { classAt, troubledFeeds } from '../lib/freshness.ts';
import { samePin, toggle, type Pin } from '../lib/prefs.ts';
import { AlertCard, Bullet, Bullets, Button, ClassBadge, Empty, FavStation, Section, ShareButton, useNow } from './common.tsx';

/** Poll an endpoint; keeps the last good answer and reports failures. */
export function useApi<T>(path: string | null, everyMs: number, trigger?: unknown) {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: (Error & { status?: number }) | null }>({ path: null, data: null, error: null });
  useEffect(() => {
    if (!path) return;
    let live = true;
    const load = () =>
      getJson<T>(path)
        .then((data) => live && setState({ path, data, error: null }))
        .catch((error) => live && setState((s) => ({ path, data: s.path === path ? s.data : null, error })));
    void load();
    const t = setInterval(load, everyMs);
    return () => { live = false; clearInterval(t); };
  }, [path, everyMs, trigger]);
  return state.path === path ? state : { path, data: null, error: null };
}

function Header({ title, sub, onClose, children }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children?: ReactNode }) {
  return (
    <header className="border-b border-line px-4 py-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold leading-tight">{title}</h2>
          {sub && <div className="mt-1 text-[13px] text-dim">{sub}</div>}
        </div>
        <Button onClick={onClose} label="Close panel">✕</Button>
      </div>
      {children && <div className="mt-2 flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export function ArrivalRow({ a, now }: { a: Arrival; now: number }) {
  const name = app.use((s) => (a.destinationId ? s.stations.get(a.destinationId)?.name : null));
  const onMap = app.use((s) => s.trains.has(a.trainId));
  const track = a.actualTrack && a.scheduledTrack && a.actualTrack !== a.scheduledTrack ? `track ${a.actualTrack} (scheduled ${a.scheduledTrack})` : null;
  const note = [!a.assigned || a.classification === 'schedule' ? 'scheduled, no train assigned' : null, a.classification === 'stale' ? 'stale data' : null, track].filter(Boolean).join(' · ');
  return (
    <li>
      <button type="button" disabled={!onMap} onClick={() => selectTrain(a.trainId)} className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left hover:bg-hover disabled:hover:bg-transparent">
        <Bullet id={a.routeId} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium">{name ?? 'Destination not listed'}</span>
          {note && <span className="block text-[11px] text-dim">{note}</span>}
        </span>
        <span className="text-right tabular-nums">
          <span className="block font-semibold">{countdown(a.arrival, now)}</span>
          <span className="block text-[11px] text-dim">{clock(a.arrival)}</span>
        </span>
      </button>
    </li>
  );
}

function PlatformArrivals({ station, showName }: { station: Station; showName: boolean }) {
  const now = useNow();
  const generated = app.use((s) => s.snapshot?.generatedAt);
  const stations = app.use((s) => s.stations);
  const pins = app.use((s) => s.prefs.pins);
  const { data, error } = useApi<StationArrivals>(`/api/stations/${encodeURIComponent(station.id)}/arrivals`, 15000, generated);
  const block = (dir: Direction, list: Arrival[]) => {
    const upcoming = list.filter((a) => a.arrival - now > -30).slice(0, 5);
    const routes = [...new Set(upcoming.map((a) => a.routeId))];
    return (
      <Section title={directionLabel(dir, upcoming, stations)} key={dir}>
        {upcoming.length ? <ul>{upcoming.map((a) => <ArrivalRow key={a.trainId} a={a} now={now} />)}</ul> : <Empty>No upcoming arrivals in the feed.</Empty>}
        {routes.length > 0 && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px] text-dim">
            Pin countdown
            {routes.map((routeId) => {
              const pin: Pin = { stationId: station.id, routeId, direction: dir };
              const on = pins.some((p) => samePin(p, pin));
              return (
                <Button key={routeId} active={on} label={`${on ? 'Unpin' : 'Pin'} ${routeId} ${dir === 'N' ? 'northbound' : 'southbound'} countdown`} className="!px-1.5 !py-1"
                  onClick={() => setPrefs({ pins: on ? pins.filter((p) => !samePin(p, pin)) : [...pins, pin] })}>
                  <Bullet id={routeId} size={16} />
                </Button>
              );
            })}
          </div>
        )}
      </Section>
    );
  };
  const feeds = app.use((s) => s.snapshot?.feeds);
  const troubled = troubledFeeds(feeds ?? [], station.routes);
  return (
    <div className="border-t border-line">
      {troubled.length > 0 && (
        <p role="alert" data-testid="arrivals-feed-warning" className="px-4 py-2 text-[13px] text-[#c77700] dark:text-[#ffb020]">
          Live data for {troubled.flatMap((f) => f.routes).join(', ')} is unavailable or old. Arrivals may be missing or out of date.
        </p>
      )}
      {showName && <div className="flex items-center gap-2 px-4 pt-3 text-[13px] font-semibold">{station.name} <Bullets ids={station.routes} size={16} /></div>}
      {!data && !error && <div className="px-4 py-3"><Empty>Loading arrivals…</Empty></div>}
      {error && <div className="px-4 py-2 text-[13px] text-[#ff8a8f]" role="alert">Arrivals could not be refreshed ({error.message}).</div>}
      {data && [block('N', data.north), block('S', data.south)]}
    </div>
  );
}

export function StationPanel({ id }: { id: string }) {
  const station = app.use((s) => s.stations.get(id));
  const stations = app.use((s) => s.stations);
  const complex = app.use((s) => s.network?.complexes.find((c) => c.id === station?.complexId));
  const alerts = app.use((s) => s.alerts);
  const outages = app.use((s) => s.outages);
  const loaded = app.use((s) => !!s.network);
  if (!station) return <Header title={loaded ? 'Station not found' : 'Loading station…'} onClose={() => selectStation(null)} />;
  const members = [station, ...(complex?.stationIds ?? []).filter((x) => x !== id).map((x) => stations.get(x)).filter((x): x is Station => !!x)];
  const ids = new Set(members.map((m) => m.id));
  const routes = [...new Set(members.flatMap((m) => m.routes))];
  const stationAlerts = (alerts?.alerts ?? []).filter((a) => a.activeNow && (a.stationIds.some((x) => ids.has(x)) || a.routeIds.some((r) => routes.includes(r))));
  const down = (outages?.outages ?? []).filter((o) => o.stationIds.some((x) => ids.has(x)));
  const ada = station.ada === null ? 'Not available' : { full: 'Accessible station', partial: 'Partially accessible', none: 'Not accessible' }[station.ada];
  return (
    <>
      <Header title={station.name} onClose={() => selectStation(null)} sub={<><Bullets ids={routes} /><div className="mt-1">{[station.neighborhood, station.borough].filter(Boolean).join(' · ')}</div></>}>
        <FavStation station={station} />
        <ShareButton />
      </Header>
      {members.map((m) => <PlatformArrivals key={m.id} station={m} showName={members.length > 1} />)}
      {members.length > 1 && (
        <Section title="Free transfers">
          <Empty>Transfer between <Bullets ids={routes} size={16} /></Empty>
        </Section>
      )}
      <Section title="Accessibility">
        <p className="text-[13px]">{ada}</p>
        {station.adaNotes && <p className="mt-1 text-[12px] text-dim">{station.adaNotes}</p>}
        <div className="mt-2 space-y-1.5">
          {down.map((o) => (
            <p key={o.equipmentId} className="rounded-lg border border-line p-2 text-[12px]">
              <strong className="capitalize">{o.kind} out of service</strong>
              {o.serving ? ` — ${o.serving}` : ''}
              <span className="block text-dim">{[o.reason, o.estimatedReturn ? `estimated return ${o.estimatedReturn}` : null].filter(Boolean).join(' · ')}</span>
            </p>
          ))}
          {!outages || outages.feed.state !== 'ok'
            ? <Empty>Elevator and escalator status is {outages ? outages.feed.state : 'not loaded'}.</Empty>
            : !down.length && <Empty>No elevator or escalator outages reported here.</Empty>}
        </div>
      </Section>
      <Section title="Advisories">
        {!alerts || alerts.feed.state === 'down' ? <Empty>The alert feed is unavailable.</Empty> : null}
        <div className="space-y-2">{stationAlerts.map((a) => <AlertCard key={a.id} alert={a} />)}</div>
        {alerts && alerts.feed.state === 'ok' && !stationAlerts.length && <Empty>No active alerts for this station.</Empty>}
      </Section>
    </>
  );
}

export function TrainPanel({ id }: { id: string }) {
  const now = useNow();
  const stations = app.use((s) => s.stations);
  const train = app.use((s) => s.trains.get(id));
  const mode = app.use((s) => s.mode);
  const favMode = app.use((s) => s.prefs.mode);
  const favRoutes = app.use((s) => s.prefs.favRoutes);
  const alerts = app.use((s) => s.alerts);
  const generated = app.use((s) => s.snapshot?.generatedAt);
  const hasSnapshot = app.use((s) => !!s.snapshot);
  const { data, error } = useApi<TrainDetail>(`/api/trains/${encodeURIComponent(id)}`, 20000, generated);
  const t = train ?? data;
  const name = (x: string | null | undefined) => (x ? stations.get(x)?.name ?? null : null);
  if (!t) {
    return (
      <Header title={error?.status === 404 || hasSnapshot ? 'Train no longer in the feed' : 'Loading train…'} onClose={() => selectTrain(null)}
        sub="Trains leave the feed when their trip ends or is cancelled." />
    );
  }
  const gone = !train;
  const upcoming = (data?.upcoming ?? []).filter((p) => (p.arrival ?? p.departure ?? 0) - now > -30);
  const related = (alerts?.alerts ?? []).filter((a) => a.activeNow && a.routeIds.includes(t.routeId));
  return (
    <>
      <Header
        onClose={() => selectTrain(null)}
        title={<span className="flex items-center gap-2"><Bullet id={t.routeId} size={28} /> to {name(t.destinationId) ?? 'unlisted destination'}</span>}
        sub={<>{t.direction === 'N' ? 'Northbound' : 'Southbound'}{t.rerouted && <span className="ml-2 rounded bg-[#ffb020] px-1.5 text-[11px] font-bold text-black">REROUTED</span>}</>}
      >
        {webgl2 && (
          <Button active={mode === 'follow'} disabled={gone || (!t.keyframes.length && !t.reportedPosition)} onClick={() => setMode(mode === 'follow' ? favMode : 'follow')}>
            {mode === 'follow' ? 'Following' : 'Follow'}
          </Button>
        )}
        <Button active={favRoutes.includes(t.routeId)} onClick={() => setPrefs({ favRoutes: toggle(favRoutes, t.routeId) })}>
          {favRoutes.includes(t.routeId) ? '★ Line saved' : '☆ Save line'}
        </Button>
        <ShareButton />
      </Header>
      {gone && <p className="px-4 py-2 text-[13px] text-[#ffb020]">This train is no longer in the latest snapshot.</p>}
      <Section title="Position" aside={<ClassBadge value={classAt(t, now)} />}>
        <p className="text-[13px]">{CLASS_INFO[classAt(t, now)].explain}</p>
        <p className="mt-1 text-[11px] text-dim">The car drawn on the map is illustrative. The feeds do not say which car type runs a trip.</p>
        <p className="mt-1 text-[12px] text-dim">{t.basis}</p>
        {t.rerouted && <p className="mt-1 text-[12px] text-dim">Its predicted stops differ from the scheduled patterns for this line.</p>}
      </Section>
      <Section title="Status">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
          <dt className="text-dim">Last reported</dt><dd>{statusText(t.status, name(t.statusStationId))}</dd>
          <dt className="text-dim">Next (predicted)</dt>
          <dd>{name(t.nextStationId) ?? 'Not available'}{t.nextArrival ? ` · ${countdown(t.nextArrival, now)}` : ''}</dd>
          <dt className="text-dim">Data updated</dt><dd className="tabular-nums">{clock(t.feedTimestamp)} · {age(now - t.feedTimestamp)} ago</dd>
          {t.vehicleTimestamp && <><dt className="text-dim">Train last seen</dt><dd className="tabular-nums">{age(now - t.vehicleTimestamp)} ago</dd></>}
        </dl>
      </Section>
      <Section title="Upcoming stops (predicted)">
        {!data && !error && <Empty>Loading…</Empty>}
        {error && <Empty>Could not load predictions ({error.message}).</Empty>}
        {data && !upcoming.length && <Empty>No further stops predicted.</Empty>}
        <ol>
          {upcoming.map((p) => (
            <li key={p.stationId}>
              <button type="button" onClick={() => selectStation(p.stationId)} className="flex w-full justify-between gap-2 rounded px-1.5 py-1 text-left text-[13px] hover:bg-hover">
                <span className="truncate">{name(p.stationId) ?? p.stationId}</span>
                <span className="shrink-0 tabular-nums text-dim">{countdown((p.arrival ?? p.departure)!, now)} · {clock(p.arrival ?? p.departure)}</span>
              </button>
            </li>
          ))}
        </ol>
      </Section>
      {related.length > 0 && <Section title="Alerts on this line"><div className="space-y-2">{related.map((a) => <AlertCard key={a.id} alert={a} />)}</div></Section>}
    </>
  );
}
