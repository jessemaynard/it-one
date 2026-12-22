import type { FeedDef } from '../providers/mta-subway.ts';
import type { Store } from './store.ts';

const MAX_BYTES = 30 * 1024 * 1024;

export function backoffSeconds(base: number, failures: number): number {
  return Math.min(300, base * 2 ** Math.min(failures, 5));
}

export async function fetchFeed(url: string): Promise<Uint8Array> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'nyc-transit-live-3d' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_BYTES) throw new Error(`unexpected body size ${bytes.length}`);
  return bytes;
}

/** One independent loop per feed with exponential backoff. */
export function startPolling(feeds: FeedDef[], store: Store, baseUrl: string, seconds: (f: FeedDef) => number, onUpdate: () => void, log: (m: string) => void) {
  const timers = new Map<string, NodeJS.Timeout>();
  let stopped = false;
  const run = async (feed: FeedDef, failures: number) => {
    store.attempt(feed.id);
    try {
      store.apply(feed, await fetchFeed(`${baseUrl}/${feed.path}`));
      if (failures) log(`${feed.id}: recovered`);
      failures = 0;
    } catch (e) {
      failures++;
      const cause = (e as Error & { cause?: Error }).cause?.message;
      const message = `${(e as Error).message}${cause ? ` (${cause})` : ''}`;
      store.fail(feed.id, message);
      log(`${feed.id}: ${message} (attempt ${failures})`);
    }
    if (stopped) return;
    onUpdate();
    timers.set(feed.id, setTimeout(() => run(feed, failures), (failures ? backoffSeconds(seconds(feed), failures - 1) : seconds(feed)) * 1000));
  };
  feeds.forEach((f, i) => timers.set(f.id, setTimeout(() => run(f, 0), i * 300)));
  return () => { stopped = true; for (const t of timers.values()) clearTimeout(t); };
}
