import type { FeedStatus, Snapshot } from '@ntl/shared';

export const STALE_AFTER = 90;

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
  return { level: 'live', label: 'Live', age, banner: null };
}
