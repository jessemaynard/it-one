import type { FeedStatus, PositionClass, Snapshot, Train } from '@ntl/shared';

/** MTA data terms: say the information may not be real time once it lags by more than a minute. */
export const DELAYED_AFTER = 60;
export const STALE_AFTER = 90;
export const DROP_AFTER = 600;

/*
 * The server marks and drops old trains, but only while snapshots keep arriving. These apply the
 * same limits on the client, so a lost connection cannot leave old trains looking current.
 */
type Aged = Pick<Train, 'feedTimestamp' | 'classification'>;
export const classAt = (t: Aged, now: number): PositionClass =>
  t.feedTimestamp > 0 && now - t.feedTimestamp > STALE_AFTER && t.classification !== 'unknown' ? 'stale' : t.classification;
/** Latest time at which a train's motion plan may still be followed. */
export const evidenceTime = (t: Aged, now: number) => (t.feedTimestamp > 0 ? Math.min(now, t.feedTimestamp + STALE_AFTER) : now);
export const expired = (t: Aged, now: number) => t.feedTimestamp > 0 && now - t.feedTimestamp > DROP_AFTER;

/** Trip feeds serving any of these routes that are not currently delivering good data. */
export const troubledFeeds = (feeds: FeedStatus[], routes: string[]) =>
  feeds.filter((f) => f.kind === 'trips' && (f.state === 'down' || f.state === 'stale') && f.routes.some((r) => routes.includes(r)));

export type Connection = 'connecting' | 'open' | 'retrying';
export interface Health {
  level: 'live' | 'degraded' | 'stale' | 'none';
  label: string;
  age: number | null;
  banner: string | null;
}

/** The server clock minus ours. Network delay and cached snapshots only lower a sample, so take the max. */
export function clockOffset(samples: number[]): number {
  return samples.length ? Math.max(...samples) : 0;
}

export function health(snapshot: Snapshot | null, conn: Connection, now: number): Health {
  if (!snapshot) {
    return conn === 'retrying'
      ? { level: 'none', label: 'Disconnected', age: null, banner: 'Cannot reach the data server. No live trains to show. Retrying…' }
      : { level: 'none', label: 'Connecting', age: null, banner: null };
  }
  const trips: FeedStatus[] = snapshot.feeds.filter((f) => f.kind === 'trips');
  const newest = Math.max(0, ...trips.map((f) => f.feedTimestamp ?? f.lastSuccess ?? 0));
  const age = newest ? now - newest : null;
  if (conn !== 'open') {
    return { level: 'stale', label: 'Reconnecting', age, banner: 'Connection lost. Positions are from the last update received.' };
  }
  if (age === null) return { level: 'none', label: 'No data', age, banner: 'No train feed has delivered data yet.' };
  if (age > STALE_AFTER) return { level: 'stale', label: 'Stale', age, banner: 'Live data is out of date. Train positions may not reflect current service.' };
  const bad = trips.filter((f) => f.state === 'down' || f.state === 'stale');
  if (bad.length) {
    const routes = [...new Set(bad.flatMap((f) => f.routes))].join(', ');
    return { level: 'degraded', label: 'Partial', age, banner: `Feed problem: live data for ${routes || bad.map((f) => f.label).join(', ')} is unavailable or old.` };
  }
  if (age > DELAYED_AFTER) return { level: 'degraded', label: 'Delayed', age, banner: 'Data is more than a minute old and may not be real time.' };
  return { level: 'live', label: 'Live', age, banner: null };
}
