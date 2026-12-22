import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
/** Relative directories are taken from the project root, whatever the working directory is. */
export const resolveDir = (value: string | undefined, fallback: string) => path.resolve(ROOT, value || fallback);
const env = process.env;
const DEFAULT_MTA = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds';

export const config = {
  port: Number(env.PORT ?? 8787),
  host: env.HOST ?? '127.0.0.1',
  dataDir: resolveDir(env.DATA_DIR, 'data'),
  webDir: resolveDir(env.WEB_DIR, 'apps/web/dist'),
  mtaBaseUrl: (env.MTA_BASE_URL ?? DEFAULT_MTA).replace(/\/$/, ''),
  /** anything other than the official MTA endpoint is reported to clients as test data */
  source: (env.MTA_BASE_URL && env.MTA_BASE_URL.replace(/\/$/, '') !== DEFAULT_MTA ? 'test' : 'live') as 'live' | 'test',
  gtfsBaseUrl: env.GTFS_BASE_URL ?? 'https://rrgtfsfeeds.s3.amazonaws.com',
  stationsUrl: env.STATIONS_URL ?? 'https://data.ny.gov/resource/39hk-dx4f.json?$limit=2000',
  pollSeconds: Math.max(15, Number(env.POLL_SECONDS ?? 30)),
  alertsPollSeconds: Math.max(30, Number(env.ALERTS_POLL_SECONDS ?? 60)),
  historyHours: Number(env.HISTORY_HOURS ?? 24),
};
