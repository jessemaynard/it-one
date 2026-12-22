const TZ = 'America/New_York';
const fmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function nyParts(epoch: number) {
  const p: Record<string, number> = {};
  for (const x of fmt.formatToParts(epoch * 1000)) if (x.type !== 'literal') p[x.type] = Number(x.value);
  return p as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

export const nyDate = (epoch: number): string => {
  const p = nyParts(epoch);
  return `${p.year}${String(p.month).padStart(2, '0')}${String(p.day).padStart(2, '0')}`;
};

/**
 * Epoch of the GTFS "service day start" for YYYYMMDD: local noon minus 12 h
 * (GTFS spec), which stays correct on daylight-saving transition days.
 */
export function serviceDayStart(yyyymmdd: string): number {
  const y = +yyyymmdd.slice(0, 4), m = +yyyymmdd.slice(4, 6), d = +yyyymmdd.slice(6, 8);
  const guess = Date.UTC(y, m - 1, d, 12) / 1000;
  const p = nyParts(guess);
  const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - guess;
  return guess - offset - 12 * 3600;
}

export function addDays(yyyymmdd: string, n: number): string {
  const t = Date.UTC(+yyyymmdd.slice(0, 4), +yyyymmdd.slice(4, 6) - 1, +yyyymmdd.slice(6, 8) + n);
  return new Date(t).toISOString().slice(0, 10).replaceAll('-', '');
}

export const weekday = (yyyymmdd: string): number =>
  new Date(Date.UTC(+yyyymmdd.slice(0, 4), +yyyymmdd.slice(4, 6) - 1, +yyyymmdd.slice(6, 8))).getUTCDay(); // 0 = Sunday

export const now = () => Math.floor(Date.now() / 1000);
