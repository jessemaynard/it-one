/** `npm run data`: download GTFS and station metadata into data/static. */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.ts';

export const STATIC_FILES = ['gtfs_subway.zip', 'gtfs_supplemented.zip'] as const;

export async function download(url: string, dest: string): Promise<void> {
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(`${dest}.tmp`, Buffer.from(await res.arrayBuffer()));
  fs.renameSync(`${dest}.tmp`, dest);
}

async function main() {
  const dir = path.join(config.dataDir, 'static');
  for (const f of STATIC_FILES) {
    await download(`${config.gtfsBaseUrl}/${f}`, path.join(dir, f));
    console.log('downloaded', f);
  }
  try {
    await download(config.stationsUrl, path.join(dir, 'stations-mta.json'));
    console.log('downloaded station metadata');
  } catch (e) {
    console.warn(`station metadata unavailable (accessibility will show as unknown): ${(e as Error).message}`);
  }
}

if (process.argv[1]?.endsWith('build.ts')) await main();
