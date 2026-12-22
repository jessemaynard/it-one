import type { Arrival, Direction, PositionClass, Station, VehicleStatus } from '@ntl/shared';

export function age(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return 'unknown';
  const s = Math.max(0, Math.round(seconds));
  if (s < 90) return `${s}s`;
  if (s < 5400) return `${Math.round(s / 60)} min`;
  return `${Math.round(s / 3600)} h`;
}

export function countdown(arrival: number, now: number): string {
  const s = Math.round(arrival - now);
  if (s < -30) return 'passed';
  if (s < 30) return 'due';
  const m = Math.floor(s / 60);
  return m < 1 ? `${s}s` : `${m} min`;
}

export const clock = (t: number | null) =>
  t === null ? '—' : new Date(t * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

export const CLASS_INFO: Record<PositionClass, { label: string; explain: string }> = {
  reported: { label: 'Reported', explain: 'The feed supplied coordinates for this train.' },
  estimated: { label: 'Estimated', explain: 'Placed from real-time status and arrival predictions. This is not a GPS fix.' },
  schedule: { label: 'Schedule only', explain: 'Timetable entry with no live evidence that a train is physically there.' },
  stale: { label: 'Stale', explain: 'The evidence is old. The position is frozen at the last supported point.' },
  unknown: { label: 'Unknown', explain: 'There is no defensible position, so this train is not drawn.' },
};

export const statusText = (s: VehicleStatus | null, station: string | null) =>
  s === null ? 'No status reported'
  : `${s === 'STOPPED_AT' ? 'Stopped at' : s === 'INCOMING_AT' ? 'Arriving at' : 'In transit to'} ${station ?? 'an unlisted stop'}`;

/** "Toward X, Y" from the destinations actually present in a list of arrivals. */
export function directionLabel(dir: Direction, list: Arrival[], stations: Map<string, Station>): string {
  const names = new Map<string, number>();
  for (const a of list) {
    const n = a.destinationId ? stations.get(a.destinationId)?.name : undefined;
    if (n) names.set(n, (names.get(n) ?? 0) + 1);
  }
  const top = [...names].sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]);
  return top.length ? `Toward ${top.join(' · ')}` : dir === 'N' ? 'Northbound' : 'Southbound';
}
