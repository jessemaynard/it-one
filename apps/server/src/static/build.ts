/** `npm run data`: download GTFS and station metadata into data/static. */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.ts';

export const STATIC_FILES = ['gtfs_subway.zip', 'gtfs_supplemented.zip'] as const;

export async function download(url: string, dest: string): Promise<void> {
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  const body = Buffer.from(await res.arrayBuffer());
  // a 200 error page must not replace a good timetable
  if (dest.endsWith('.zip') && body.subarray(0, 2).toString() !== 'PK') throw new Error(`not a zip file: ${url}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(`${dest}.tmp`, body);
  fs.renameSync(`${dest}.tmp`, dest);
}

async function main() {
  const dir = path.join(config.dataDir, 'static');
  for (const f of STATIC_FILES) {
    await download(`${config.gtfsBaseUrl}/${f}`, path.join(dir, f));
    console.log('downloaded', f);
  }
  try {
    const { buildBusData } = await import('../bus/index.ts');
    const bus = await buildBusData(dir, config.gtfsBaseUrl);
    console.log(`bus timetable: ${bus.trips.length} B6 and B82 trips, ${bus.network.stops.length} stops`);
  } catch (e) {
    console.warn(`bus timetable unavailable (the commute planner will be off): ${(e as Error).message}`);
  }
  try {
    const { loadEntrances } = await import('../doors/index.ts');
    fs.rmSync(path.join(dir, 'entrances.json'), { force: true });
    console.log(`station exits: ${(await loadEntrances(config.dataDir, config.entrancesUrl)).size} stations`);
  } catch (e) {
    console.warn(`station exits unavailable (no door estimates): ${(e as Error).message}`);
  }
  try {
    await download(config.stationsUrl, path.join(dir, 'stations-mta.json'));
    console.log('downloaded station metadata');
  } catch (e) {
    console.warn(`station metadata unavailable (accessibility will show as unknown): ${(e as Error).message}`);
  }
}

// not awaited at the top level: the bus module imports this file back, which would deadlock
if (process.argv[1]?.endsWith('build.ts')) main().catch((e) => { console.error(e); process.exit(1); });
