export const TZ = 'America/New_York';

/** Today's calendar date in New York as YYYY-MM-DD. */
export function nyToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(date: string, n: number): string {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86_400_000);

export type Phase = 'current' | 'upcoming' | 'expired';
export function phase(o: { validFrom: string; validTo: string }, today = nyToday()): Phase {
  if (o.validTo < today) return 'expired';
  if (o.validFrom > today) return 'upcoming';
  return 'current';
}

export function fmtDate(date: string): string {
  return new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}
