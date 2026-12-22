import fs from 'node:fs';
import path from 'node:path';
import { StaticContext } from './engine/context.ts';
import { parseGtfs } from './static/gtfs.ts';
import { buildNetwork } from './static/network.ts';
import { enrichStations } from './static/geo-meta.ts';
import { download, STATIC_FILES } from './static/build.ts';

export async function loadStatic(dataDir: string, gtfsBaseUrl: string, builtAt: number, log: (m: string) => void) {
  const dir = path.join(dataDir, 'static');
  for (const f of STATIC_FILES) {
    if (!fs.existsSync(path.join(dir, f))) { log(`downloading ${f}`); await download(`${gtfsBaseUrl}/${f}`, path.join(dir, f)); }
  }
  const [regular, supp] = STATIC_FILES.map((f) => parseGtfs(fs.readFileSync(path.join(dir, f))));
  const { network, straight } = buildNetwork(regular, supp, builtAt);
  enrichStations(network, dataDir);
  if (straight.length) log(`${straight.length} station pairs have no shape geometry and are drawn as straight lines`);
  // the engine matches trips against the supplemented timetable
  return { network, ctx: new StaticContext(supp, network), straight };
}
