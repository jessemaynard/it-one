/** SQLite persistence of position snapshots, observed run times and prediction accuracy. */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gzipSync, gunzipSync, strToU8, strFromU8 } from 'fflate';
import type { AccuracyBucket, HistoryFrame } from '@ntl/shared';

export const LEAD_BUCKETS: [string, number, number][] = [['0-2', 0, 120], ['2-5', 120, 300], ['5-10', 300, 600], ['10-20', 600, 1200]];

export class History {
  private db: DatabaseSync;
  private runCache = new Map<string, number | null>();
  private writes = 0;

  constructor(file: string, private hours: number) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS frames(t INTEGER PRIMARY KEY, data BLOB);
      CREATE TABLE IF NOT EXISTS runs(segment TEXT, t INTEGER, seconds INTEGER);
      CREATE INDEX IF NOT EXISTS runs_seg ON runs(segment, t);
      CREATE TABLE IF NOT EXISTS errors(t INTEGER, lead TEXT, error INTEGER);
      CREATE INDEX IF NOT EXISTS errors_lead ON errors(lead, t);`);
  }

  addFrame(frame: HistoryFrame) {
    this.db.prepare('INSERT OR REPLACE INTO frames VALUES(?, ?)').run(frame.t, gzipSync(strToU8(JSON.stringify(frame.trains))));
    if (this.writes++ % 100 === 0) {
      this.db.prepare('DELETE FROM frames WHERE t < ?').run(frame.t - this.hours * 3600);
      this.db.prepare('DELETE FROM runs WHERE t < ?').run(frame.t - 14 * 86400);
      this.db.prepare('DELETE FROM errors WHERE t < ?').run(frame.t - 14 * 86400);
    }
  }

  frames(since: number, maxFrames = 240): { frames: HistoryFrame[]; from: number | null; to: number | null } {
    const range = this.db.prepare('SELECT MIN(t) a, MAX(t) b FROM frames').get() as { a: number | null; b: number | null };
    const times = (this.db.prepare('SELECT t FROM frames WHERE t >= ? ORDER BY t').all(since) as { t: number }[]).map((r) => r.t);
    const step = Math.max(1, Math.ceil(times.length / maxFrames));
    const get = this.db.prepare('SELECT data FROM frames WHERE t = ?');
    const frames = times.filter((_, i) => i % step === 0)
      .map((t) => ({ t, trains: JSON.parse(strFromU8(gunzipSync((get.get(t) as { data: Uint8Array }).data))) }));
    return { frames, from: range.a, to: range.b };
  }

  addRun(segment: string, t: number, seconds: number) {
    this.db.prepare('INSERT INTO runs VALUES(?, ?, ?)').run(segment, t, seconds);
    this.runCache.delete(segment);
  }

  /** Median of recently observed running times; null until there are enough observations. */
  runTime(segment: string, minSamples = 8): number | null {
    let v = this.runCache.get(segment);
    if (v === undefined) {
      const rows = this.db.prepare('SELECT seconds FROM runs WHERE segment = ? ORDER BY t DESC LIMIT 50').all(segment) as { seconds: number }[];
      const s = rows.map((r) => r.seconds).sort((a, b) => a - b);
      this.runCache.set(segment, (v = s.length >= minSamples ? s[s.length >> 1] : null));
    }
    return v;
  }

  addError(t: number, lead: string, error: number) { this.db.prepare('INSERT INTO errors VALUES(?, ?, ?)').run(t, lead, error); }

  private accuracyCache: { at: number; value: { since: number | null; buckets: AccuracyBucket[] } } | null = null;

  /** Statistics over the most recent observations, recomputed at most once a minute. */
  accuracy(maxSamples = 20_000): { since: number | null; buckets: AccuracyBucket[] } {
    const now = Date.now();
    if (this.accuracyCache && now - this.accuracyCache.at < 60_000) return this.accuracyCache.value;
    const since = (this.db.prepare('SELECT MIN(t) a FROM errors').get() as { a: number | null }).a;
    const buckets = LEAD_BUCKETS.flatMap(([lead]) => {
      const errs = (this.db.prepare('SELECT error FROM errors WHERE lead = ? ORDER BY t DESC LIMIT ?').all(lead, maxSamples) as { error: number }[]).map((r) => r.error);
      if (!errs.length) return [];
      const abs = errs.map(Math.abs).sort((a, b) => a - b);
      return [{
        leadMinutes: lead, samples: errs.length, medianAbsErrorSeconds: abs[abs.length >> 1],
        p90AbsErrorSeconds: abs[Math.floor((abs.length - 1) * 0.9)], meanBiasSeconds: Math.round(errs.reduce((a, b) => a + b, 0) / errs.length),
      }];
    });
    const value = { since, buckets };
    if (buckets.length) this.accuracyCache = { at: now, value };
    return value;
  }

  close() { this.db.close(); }
}
