import type { BusArrival, CommuteLeg, DoorAdvice, Place } from '@ntl/shared';
import { useEffect, useState } from 'react';
import { app, focusOn, setPrefs } from '../lib/app.ts';
import { arrivals, commute, locate, plan, setSpot, showOption, type Spot } from '../lib/commute.ts';
import { clock, countdown } from '../lib/format.ts';
import { Bullet, Button, Empty, Section, useNow } from './common.tsx';

const input = 'w-full rounded-xl border border-line bg-bg px-3 py-2 text-[16px] text-ink placeholder:text-dim md:text-[13px]';
const LABEL: Record<Spot, string> = { home: 'Home', work: 'Work' };

export function BusTag({ id }: { id: string }) {
  const s = commute.use((c) => c.network?.services.find((x) => x.id === id));
  return <span className="inline-block shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold leading-none text-black" style={{ background: s?.color ?? '#999' }}>{s?.label ?? id}</span>;
}

function SpotRow({ spot }: { spot: Spot }) {
  const place = app.use((s) => s.prefs[spot]);
  const network = app.use((s) => s.network);
  const buses = commute.use((c) => c.network);
  const picking = commute.use((c) => c.picking === spot);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const needle = q.trim().toLowerCase();
  const hits: (Place & { detail: string })[] = needle.length < 2 ? [] : [
    ...(network?.stations ?? []).filter((s) => s.name.toLowerCase().includes(needle)).map((s) => ({ name: s.name, lon: s.lon, lat: s.lat, detail: `Subway · ${s.routes.join(' ')}` })),
    ...(buses?.stops ?? []).filter((s) => s.name.toLowerCase().includes(needle)).map((s) => ({ name: s.name, lon: s.lon, lat: s.lat, detail: `Bus stop · ${s.services.join(' ')}` })),
  ].slice(0, 6);
  const pick = (p: Place) => { setSpot(spot, { name: p.name, lon: p.lon, lat: p.lat }); setOpen(false); setQ(''); };
  return (
    <div className="py-1">
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => place && focusOn(place.lon, place.lat, 15)}>
          <span className="block text-[15px] font-semibold">{LABEL[spot]}</span>
          <span className="block truncate text-[12px] text-dim">{place?.name ?? 'Not set'}</span>
        </button>
        <Button onClick={() => { setOpen(!open); setError(''); }}>{place ? 'Change' : 'Set'}</Button>
      </div>
      {open && (
        <div className="mt-2 space-y-2">
          <div className="flex gap-2">
            <Button onClick={() => locate().then(pick).catch((e: Error) => setError(e.message))}>Use my location</Button>
            <Button active={picking} onClick={() => { commute.set({ picking: picking ? null : spot }); setOpen(false); }}>Tap on map</Button>
            {place && <Button onClick={() => { setSpot(spot, null); setOpen(false); }}>Remove</Button>}
          </div>
          <input className={input} aria-label={`Search for ${LABEL[spot]}`} placeholder="Or search a station or bus stop" value={q} onChange={(e) => setQ(e.target.value)} />
          {hits.map((h) => (
            <button key={h.detail + h.name + h.lat} type="button" onClick={() => pick(h)} className="block w-full rounded-lg px-2 py-1.5 text-left hover:bg-hover">
              <span className="block truncate text-[13px]">{h.name}</span><span className="block text-[11px] text-dim">{h.detail}</span>
            </button>
          ))}
          {error && <Empty>Could not use your location: {error}.</Empty>}
        </div>
      )}
    </div>
  );
}

const minutes = (seconds: number) => `${Math.max(1, Math.round(seconds / 60))} min`;

const PLACE = { front: 'near the front of the train', middle: 'in the middle of the train', back: 'near the back of the train' };

function Door({ advice }: { advice: DoorAdvice }) {
  const doors = app.use((s) => s.prefs.doors);
  const saved = doors[advice.key];
  const [editing, setEditing] = useState(false);
  const [car, setCar] = useState(saved?.car ?? 1);
  const [door, setDoor] = useState(saved?.door ?? 1);
  const select = (label: string, value: number, max: number, set: (n: number) => void) => (
    <label className="flex items-center gap-1 text-[12px]">{label}
      <select className="rounded-lg border border-line bg-bg px-1.5 py-1 text-[16px] md:text-[12px]" value={value} onChange={(e) => set(Number(e.target.value))}>
        {Array.from({ length: max }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
      </select>
    </label>
  );
  const save = (value: { car: number; door: number } | null) => {
    const { [advice.key]: _old, ...rest } = doors;
    setPrefs({ doors: value ? { ...rest, [advice.key]: value } : rest });
    setEditing(false);
  };
  return (
    <span className="my-1 block rounded-xl bg-hover px-2.5 py-1.5" data-testid="door">
      <span className="block text-[12px] font-semibold">
        {saved ? `Your spot: car ${saved.car} from the front, door ${saved.door}`
          : advice.position ? `Ride ${PLACE[advice.position]}`
            : advice.changeTo ? `Changing to the ${advice.changeTo}: no data on where its stairs are`
              : 'No data on where to stand for this stop'}
      </span>
      {!saved && advice.position && advice.exit && <span className="block text-[11px] text-dim">Estimate: the closest street exit ({advice.exit.type.startsWith('Easement') ? 'exit' : advice.exit.type.toLowerCase()}, about {advice.exit.metres} m from where you are going) is toward that end.</span>}
      {!editing && <button type="button" className="mt-0.5 text-[12px] font-semibold text-accent" onClick={() => setEditing(true)}>{saved ? 'Edit' : 'Save the exact car and door'}</button>}
      {editing && (
        <span className="mt-1 flex flex-wrap items-center gap-2">
          {select('Car', car, 11, setCar)}
          {select('Door', door, 4, setDoor)}
          <Button onClick={() => save({ car, door })}>Save</Button>
          {saved && <Button onClick={() => save(null)}>Forget</Button>}
        </span>
      )}
    </span>
  );
}

function Leg({ leg }: { leg: CommuteLeg }) {
  const text = leg.kind === 'walk'
    ? `Walk ${minutes(leg.arrive - leg.depart)} to ${leg.to.name}`
    : `${leg.from.name} → ${leg.to.name}, ${leg.stops} stop${leg.stops === 1 ? '' : 's'}`;
  return (
    <li className="flex gap-2.5 py-1">
      <span className="flex w-14 shrink-0 justify-center pt-0.5">
        {leg.kind === 'walk' ? <span className="text-dim" aria-label="walk">···</span> : leg.kind === 'bus' ? <BusTag id={leg.route!} /> : <Bullet id={leg.route!} size={20} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px]">{text}</span>
        {leg.door && <Door advice={leg.door} />}
        {leg.kind !== 'walk' && <span className="block text-[11px] text-dim">{clock(leg.depart)} · {leg.source === 'live' ? 'live prediction' : 'timetable'}{leg.headsign ? ` · toward ${leg.headsign}` : ''}</span>}
      </span>
    </li>
  );
}

function Results() {
  const result = commute.use((c) => c.result);
  const selected = commute.use((c) => c.selected);
  if (!result) return null;
  if (result === 'loading') return <Section title="Trips"><Empty>Planning…</Empty></Section>;
  if ('error' in result) return <Section title="Trips"><Empty>Could not plan this trip: {result.error}.</Empty></Section>;
  return (
    <Section title="Trips">
      <div className="space-y-2">
        {!result.options.length && <Empty>No trip found with the B6, B82 and the subway.</Empty>}
        {result.options.map((o, i) => (
          <div key={i} className={`rounded-2xl border p-2.5 ${i === selected ? 'border-accent' : 'border-line'}`} data-testid="commute-option">
            <button type="button" aria-expanded={i === selected} onClick={() => showOption(i)} className="flex w-full items-center justify-between gap-2 text-left">
              <span className="text-[17px] font-bold tabular-nums">{minutes(o.arrive - o.depart)}</span>
              <span className="flex flex-1 flex-wrap justify-center gap-1">{o.legs.map((l, j) => l.kind === 'bus' ? <BusTag key={j} id={l.route!} /> : l.kind === 'subway' ? <Bullet key={j} id={l.route!} size={18} /> : null)}</span>
              <span className="text-[12px] tabular-nums text-dim">{clock(o.depart)} – {clock(o.arrive)}</span>
            </button>
            {i === selected && <ul className="mt-2 border-t border-line pt-1">{o.legs.map((l, j) => <Leg key={j} leg={l} />)}</ul>}
          </div>
        ))}
        <p className="text-[11px] text-dim">{result.note}</p>
      </div>
    </Section>
  );
}

function StopArrivals({ id }: { id: string }) {
  const stop = commute.use((c) => c.network?.stops.find((s) => s.id === id));
  const [list, setList] = useState<BusArrival[] | string | null>(null);
  const now = useNow();
  useEffect(() => {
    let off = false;
    const load = () => arrivals(id).then((a) => !off && setList(a)).catch((e: Error) => !off && setList(e.message));
    setList(null);
    load();
    const t = setInterval(load, 20_000);
    return () => { off = true; clearInterval(t); };
  }, [id]);
  return (
    <Section title={stop?.name ?? 'Bus stop'} aside={<Button onClick={() => commute.set({ stop: null })}>Close</Button>}>
      {list === null && <Empty>Loading…</Empty>}
      {typeof list === 'string' && <Empty>{list}</Empty>}
      {Array.isArray(list) && !list.length && <Empty>No buses scheduled in the next few hours.</Empty>}
      {Array.isArray(list) && list.map((a, i) => (
        <div key={i} className="flex items-center gap-2 py-1 text-[13px]">
          <BusTag id={a.service} />
          <span className="min-w-0 flex-1 truncate">{a.headsign}</span>
          <span className="tabular-nums">{countdown(a.time, now)}</span>
          <span className="w-12 text-right text-[11px] text-dim">{a.source === 'live' ? 'live' : 'sched.'}</span>
        </div>
      ))}
    </Section>
  );
}

const LIVE_TEXT = {
  on: (n: number) => `Live: ${n} buses reporting on these routes.`,
  test: (n: number) => `TEST DATA: ${n} buses that are not real.`,
  'no-key': () => 'Live bus positions are off (no MTA Bus Time key), so no buses are drawn. Times below are the timetable.',
  unavailable: () => 'The live bus feed is not answering, so no buses are drawn. Times below are the timetable.',
};

export function CommuteView() {
  const home = app.use((s) => s.prefs.home);
  const work = app.use((s) => s.prefs.work);
  const show = app.use((s) => s.prefs.showBuses);
  const network = commute.use((c) => c.network);
  const vehicles = commute.use((c) => c.vehicles);
  const stop = commute.use((c) => c.stop);
  const to = commute.use((c) => c.to);
  const planned = commute.use((c) => !!c.result);
  if (!network) return <Section title="Commute"><Empty>Bus data is not installed on the server. Run “npm run data” and restart it.</Empty></Section>;
  return (
    <>
      {stop && <StopArrivals id={stop} />}
      <Section title="Places · saved only on this device">
        <SpotRow spot="home" />
        <SpotRow spot="work" />
        <div className="mt-2 flex gap-2">
          {(['work', 'home'] as const).map((s) => (
            <Button key={s} disabled={!home || !work} active={planned && to === s} onClick={() => void plan(s)} className="flex-1 py-2">To {LABEL[s].toLowerCase()}</Button>
          ))}
        </div>
      </Section>
      <Results />
      <Section title="B6 and B82 buses">
        <label className="flex items-center gap-2 py-1 text-[13px]"><input type="checkbox" checked={show} onChange={(e) => setPrefs({ showBuses: e.target.checked })} />Show routes, stops and buses on the map</label>
        <div className="my-1.5 flex flex-wrap gap-1.5">{network.services.map((s) => <BusTag key={s.id} id={s.id} />)}</div>
        <p className="text-[12px] text-dim">{vehicles ? LIVE_TEXT[vehicles.live](vehicles.vehicles.length) : 'Bus status unknown.'} Tap a bus stop on the map for arrivals.</p>
      </Section>
    </>
  );
}
