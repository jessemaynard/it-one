import type { Alert, PositionClass, Route, Station } from '@ntl/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { app, serverNow, setPrefs, shareUrl } from '../lib/app.ts';
import { CLASS_INFO, clock } from '../lib/format.ts';
import { toggle } from '../lib/prefs.ts';

export function useNow(ms = 1000) {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export const useRoute = (id: string): Route | undefined => app.use((s) => s.network?.routes.find((r) => r.id === id));

export function Bullet({ id, size = 22 }: { id: string; size?: number }) {
  const r = useRoute(id);
  const label = r?.shortName ?? id;
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-full font-bold leading-none"
      style={{ minWidth: size, height: size, padding: label.length > 2 ? '0 5px' : 0, fontSize: size * 0.52, background: r?.color ?? '#666', color: r?.textColor ?? '#fff' }}
      title={r?.longName}
    >
      {label}
    </span>
  );
}
export const Bullets = ({ ids, size = 18 }: { ids: string[]; size?: number }) => (
  <span className="inline-flex flex-wrap items-center gap-1">{ids.map((id) => <Bullet key={id} id={id} size={size} />)}</span>
);

export function Button({ children, onClick, active, label, className = '', disabled, type = 'button' }: { children: ReactNode; onClick?: () => void; active?: boolean; label?: string; className?: string; disabled?: boolean; type?: 'button' | 'submit' }) {
  return (
    <button
      type={type} onClick={onClick} aria-pressed={active} aria-label={label} title={label} disabled={disabled}
      className={`rounded-lg border px-2.5 py-1.5 text-[13px] font-medium transition-colors disabled:opacity-40 ${active ? 'border-accent bg-accent/15 text-ink' : 'border-line text-ink hover:bg-hover'} ${className}`}
    >
      {children}
    </button>
  );
}

export const Section = ({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) => (
  <section className="border-t border-line px-4 py-3 first:border-t-0">
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-dim">{title}</h3>
      {aside}
    </div>
    {children}
  </section>
);

export const Empty = ({ children }: { children: ReactNode }) => <p className="text-[13px] text-dim">{children}</p>;

export function ClassBadge({ value }: { value: PositionClass }) {
  const style: Record<PositionClass, string> = {
    reported: 'border-2 border-ink', estimated: 'border border-accent', schedule: 'border border-dashed border-dim',
    stale: 'border border-line text-dim bg-hover', unknown: 'border border-line text-dim',
  };
  return <span data-class={value} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${style[value]}`}>{CLASS_INFO[value].label}</span>;
}

export function AlertCard({ alert }: { alert: Alert }) {
  const bar = alert.severity === 'major' ? '#ff5a5f' : alert.severity === 'minor' ? '#ffb020' : '#5b8def';
  const next = alert.activePeriods.find((p) => (p.start ?? 0) > serverNow())?.start ?? null;
  return (
    <article className="rounded-lg border border-line border-l-4 p-2.5" style={{ borderLeftColor: bar }}>
      <div className="mb-1 flex flex-wrap items-center gap-1.5">
        <Bullets ids={alert.routeIds} size={16} />
        <span className="text-[11px] font-semibold uppercase tracking-wide text-dim">{alert.type}{alert.activeNow ? '' : ' · not active now'}</span>
      </div>
      <p className="whitespace-pre-line text-[13px] leading-snug">{alert.header}</p>
      {alert.description && (
        <details className="mt-1 text-[12px] text-dim">
          <summary className="cursor-pointer">Details</summary>
          <p className="mt-1 whitespace-pre-line">{alert.description}</p>
        </details>
      )}
      <p className="mt-1 text-[11px] text-dim">
        MTA alert{alert.updatedAt ? ` · updated ${clock(alert.updatedAt)}` : ''}{!alert.activeNow && next ? ` · starts ${new Date(next * 1000).toLocaleString([], { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}
      </p>
    </article>
  );
}

export function ShareButton() {
  const [text, setText] = useState('Share');
  return (
    <Button
      onClick={async () => {
        try { await navigator.clipboard.writeText(shareUrl()); setText('Link copied'); }
        catch { setText('Copy the address bar'); }
        setTimeout(() => setText('Share'), 2000);
      }}
    >
      {text}
    </Button>
  );
}

export function FavStation({ station }: { station: Station }) {
  const on = app.use((s) => s.prefs.favStations.includes(station.id));
  return (
    <Button active={on} label={on ? 'Remove favorite station' : 'Add favorite station'} onClick={() => setPrefs({ favStations: toggle(app.get().prefs.favStations, station.id) })}>
      {on ? '★ Saved' : '☆ Save'}
    </Button>
  );
}
