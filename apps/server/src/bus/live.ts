/** Optional MTA Bus Time GTFS-Realtime polling. Needs a free API key; without one nothing is shown as live. */
import type { BusVehicle, BusVehicles } from '@ntl/shared';
import { FeedMessage } from '../ingest/decode.ts';
import { BUS_ROUTES, serviceOf, type BusData } from './data.ts';

/** A feed or a vehicle older than this is not shown. */
const MAX_AGE = 150;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(String(v)) || 0);

export class BusLive {
  private vehicles: BusVehicle[] = [];
  private predictions = new Map<string, Map<string, number>>(); // trip -> stop -> time
  private vehiclesAt = 0;
  private updatesAt = 0;
  private failed = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(private data: () => BusData | null, private opts: { key: string; baseUrl: string; test: boolean; now: () => number; log: (m: string) => void }) {}

  start(seconds: number) {
    if (!this.opts.key) return;
    const run = async () => { await this.poll(); this.timer = setTimeout(run, seconds * 1000); };
    void run();
  }
  stop() { if (this.timer) clearTimeout(this.timer); }

  private async fetchFeed(name: string): Promise<any> {
    // the key is part of the URL: never put the URL or a fetch error that might quote it in a log
    let res: Response;
    try { res = await fetch(`${this.opts.baseUrl}/${name}?key=${encodeURIComponent(this.opts.key)}`, { signal: AbortSignal.timeout(15_000) }); }
    catch { throw new Error(`${name}: could not connect`); }
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}${res.status === 403 || res.status === 401 ? ' (is the API key right?)' : ''}`);
    try { return FeedMessage.decode(new Uint8Array(await res.arrayBuffer())); }
    catch { throw new Error(`${name}: not a GTFS-Realtime message`); }
  }

  async poll() {
    try {
      const [positions, updates] = await Promise.all([this.fetchFeed('vehiclePositions'), this.fetchFeed('tripUpdates')]);
      this.ingest(positions, updates);
      if (this.failed) this.opts.log('bus feeds recovered');
      this.failed = false;
    } catch (e) {
      if (!this.failed) this.opts.log(`bus ${(e as Error).message}`);
      this.failed = true;
    }
  }

  ingest(positions: any, updates: any) {
    const trips = new Map(this.data()?.trips.map((t) => [t.id, t]) ?? []);
    const ours = (d: any) => d && BUS_ROUTES.includes(d.routeId);
    const now = this.opts.now();
    this.vehiclesAt = num(positions.header?.timestamp);
    this.vehicles = [];
    for (const { vehicle: v } of positions.entity) {
      if (!v?.position || !ours(v.trip)) continue;
      const timestamp = num(v.timestamp) || this.vehiclesAt;
      if (now - timestamp > MAX_AGE) continue;
      const trip = trips.get(v.trip.tripId);
      this.vehicles.push({
        id: String(v.vehicle?.id ?? v.trip.tripId), service: trip?.service ?? serviceOf(v.trip.routeId),
        lon: v.position.longitude, lat: v.position.latitude, bearing: v.position.bearing ?? null, timestamp, headsign: trip?.headsign ?? null,
      });
    }
    this.updatesAt = num(updates.header?.timestamp);
    this.predictions = new Map();
    for (const { tripUpdate: u } of updates.entity) {
      if (!u || !ours(u.trip)) continue;
      const stops = new Map<string, number>();
      for (const s of u.stopTimeUpdate ?? []) {
        const time = num(s.departure?.time) || num(s.arrival?.time);
        if (s.stopId && time) stops.set(s.stopId, time);
      }
      if (stops.size) this.predictions.set(u.trip.tripId, stops);
    }
  }

  private fresh(at: number) { return this.opts.now() - at <= MAX_AGE; }

  state(): BusVehicles {
    if (!this.opts.key) return { live: 'no-key', updatedAt: null, vehicles: [] };
    if (!this.fresh(this.vehiclesAt)) return { live: 'unavailable', updatedAt: this.vehiclesAt || null, vehicles: [] };
    return { live: this.opts.test ? 'test' : 'on', updatedAt: this.vehiclesAt, vehicles: this.vehicles };
  }

  /** Predicted times for a trip, while the feed is current. */
  predicted(tripId: string): Map<string, number> | null {
    return this.fresh(this.updatesAt) ? this.predictions.get(tripId) ?? null : null;
  }
}
