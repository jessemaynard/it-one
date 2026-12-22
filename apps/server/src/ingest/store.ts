/** Latest valid data per feed, derived trains, and observation bookkeeping. */
import { makePath, pointAlong, pathFromSegments, distanceAt, type Alert, type EquipmentOutage, type FeedState, type FeedStatus, type HistoryFrame, type Snapshot, type Train } from '@ntl/shared';
import type { StaticContext } from '../engine/context.ts';
import { estimate, LIMITS, updateMemory, type Memory, type Priors } from '../engine/estimate.ts';
import { segKey } from '../static/network.ts';
import type { FeedDef } from '../providers/mta-subway.ts';
import { decodeFeed, type RtFeed, type RtTrip } from './decode.ts';
import { isActive, parseAlerts, parseEquipment } from './notices.ts';
import { History, LEAD_BUCKETS } from './history.ts';

export interface TripState {
  feedId: string;
  feedTime: number;
  trip: RtTrip;
  memory: Memory;
  predictions: Map<string, Map<string, number>>; // station -> lead bucket -> predicted arrival
  seenStopped: Set<string>;
}

const MAX_CLOCK_SKEW = 300;

export class Store {
  readonly status = new Map<string, FeedStatus>();
  readonly trips = new Map<string, TripState>();
  alerts: Alert[] = [];
  outages: EquipmentOutage[] = [];
  private lastFrame = 0;

  constructor(private ctx: StaticContext, private feeds: FeedDef[], readonly history: History, private source: 'live' | 'test', private clock: () => number) {
    for (const f of feeds) {
      this.status.set(f.id, { id: f.id, label: f.label, routes: f.routes, kind: f.kind, state: 'pending', feedTimestamp: null, lastSuccess: null, lastAttempt: null, error: null, entityCount: 0 });
    }
  }

  setContext(ctx: StaticContext) { this.ctx = ctx; }
  get context() { return this.ctx; }

  /** Apply one downloaded feed body. Throws (and keeps previous data) if it is invalid or older than what we hold. */
  apply(feed: FeedDef, body: Uint8Array): void {
    const now = this.clock();
    const st = this.status.get(feed.id)!;
    if (feed.kind === 'trips') {
      const data = decodeFeed(body);
      this.validateTimestamp(st, data.timestamp, now);
      this.applyTrips(feed.id, data);
      st.feedTimestamp = data.timestamp;
      st.entityCount = data.trips.length;
    } else {
      const json = JSON.parse(new TextDecoder().decode(body));
      if (feed.kind === 'alerts') {
        const r = parseAlerts(json, now);
        this.validateTimestamp(st, r.timestamp, now);
        this.alerts = r.alerts;
        st.feedTimestamp = r.timestamp;
        st.entityCount = r.alerts.length;
      } else {
        this.outages = parseEquipment(json, this.ctx.network);
        st.feedTimestamp = now; // the equipment feed publishes no timestamp of its own
        st.entityCount = this.outages.length;
      }
    }
    st.lastSuccess = now;
    st.error = null;
  }

  private validateTimestamp(st: FeedStatus, ts: number, now: number) {
    if (ts > now + MAX_CLOCK_SKEW) throw new Error('feed timestamp is in the future');
    if (st.feedTimestamp !== null && ts < st.feedTimestamp) throw new Error('feed is older than the one already held');
  }

  fail(feedId: string, error: string) { this.status.get(feedId)!.error = error; }
  attempt(feedId: string) { this.status.get(feedId)!.lastAttempt = this.clock(); }

  private applyTrips(feedId: string, data: RtFeed) {
    const T = data.timestamp;
    const seen = new Set<string>();
    for (const trip of data.trips) {
      // predictions include internal timing points that are not passenger stations
      trip.stops = trip.stops.filter((s) => this.ctx.hasStation(s.stationId));
      if (trip.vehicle?.stationId && !this.ctx.hasStation(trip.vehicle.stationId)) trip.vehicle = { ...trip.vehicle, stationId: null, status: null };
      const id = `${trip.tripId}|${trip.startDate}`;
      seen.add(id);
      const prior = this.trips.get(id);
      const memory = updateMemory(prior?.memory, trip, T);
      const state: TripState = { feedId, feedTime: T, trip, memory, predictions: prior?.predictions ?? new Map(), seenStopped: prior?.seenStopped ?? new Set() };
      if (prior) this.observe(state, prior);
      this.trips.set(id, state);
      this.recordPredictions(state);
    }
    for (const [id, s] of this.trips) if (s.feedId === feedId && !seen.has(id)) this.trips.delete(id);
  }

  /** Learn from transitions: running times between stations and arrival-prediction errors. */
  private observe(state: TripState, prior: TripState) {
    const T = state.feedTime;
    const { memory, trip } = state;
    const gap = T - prior.feedTime;
    // only trust transitions observed across consecutive polls
    if (memory.leftAt === T && prior.memory.leftAt && memory.lastStationId && prior.memory.lastStationId && gap <= 90) {
      const key = segKey(prior.memory.lastStationId, memory.lastStationId);
      const seconds = T - prior.memory.leftAt;
      if (this.ctx.segments[key] && seconds >= 20 && seconds <= 900 && trip.assigned) this.history.addRun(key, T, seconds);
    }
    const v = trip.vehicle;
    if (v?.status === 'STOPPED_AT' && v.stationId && !state.seenStopped.has(v.stationId)) {
      state.seenStopped.add(v.stationId);
      const was = prior.trip.vehicle;
      const transitioned = !(was?.status === 'STOPPED_AT' && was.stationId === v.stationId);
      const arrived = v.timestamp ?? T;
      if (transitioned && gap <= 90 && trip.assigned && Math.abs(T - arrived) <= 90) {
        for (const [lead, predicted] of state.predictions.get(v.stationId) ?? []) this.history.addError(arrived, lead, arrived - predicted);
      }
    }
  }

  private recordPredictions(state: TripState) {
    if (!state.trip.assigned) return;
    for (const s of state.trip.stops) {
      if (s.arrival === null) continue;
      const lead = s.arrival - state.feedTime;
      const bucket = LEAD_BUCKETS.find(([, a, b]) => lead >= a && lead < b)?.[0];
      if (!bucket) continue;
      let m = state.predictions.get(s.stationId);
      if (!m) state.predictions.set(s.stationId, (m = new Map()));
      if (!m.has(bucket)) m.set(bucket, s.arrival);
    }
  }

  private priors(): Priors {
    return { runTime: (a, b) => this.history.runTime(segKey(a, b)) };
  }

  train(id: string): Train | null {
    const s = this.trips.get(id);
    return s ? estimate(s.trip, s.feedTime, this.clock(), s.feedId, this.ctx, s.memory, this.priors()) : null;
  }

  trains(): Train[] {
    const now = this.clock(), priors = this.priors();
    const out: Train[] = [];
    for (const s of this.trips.values()) {
      const t = estimate(s.trip, s.feedTime, now, s.feedId, this.ctx, s.memory, priors);
      if (t) out.push(t);
    }
    return out;
  }

  feedStatuses(): FeedStatus[] {
    const now = this.clock();
    return [...this.status.values()].map((s) => {
      const limit = s.kind === 'trips' ? LIMITS.feedStale : s.kind === 'alerts' ? 600 : 1800;
      let state: FeedState;
      if (s.lastSuccess === null) state = s.error ? 'down' : 'pending';
      else {
        // alerts are only republished on change, so judge them by when we last fetched successfully
        const age = now - (s.kind === 'alerts' ? s.lastSuccess : s.feedTimestamp!);
        state = age > (s.kind === 'trips' ? LIMITS.feedDrop : 3600) ? 'down' : age > limit ? 'stale' : 'ok';
      }
      return { ...s, state };
    });
  }

  /** Alerts with activity evaluated now, not when the feed was last downloaded. */
  currentAlerts(): Alert[] {
    const now = this.clock();
    return this.alerts
      .filter((a) => !a.activePeriods.length || a.activePeriods.some((p) => p.end === null || p.end >= now))
      .map((a) => ({ ...a, activeNow: isActive(a.activePeriods, now) }));
  }

  snapshot(): Snapshot {
    return { generatedAt: this.clock(), source: this.source, feeds: this.feedStatuses(), trains: this.trains() };
  }

  /** Persist drawable positions, at most once per 25 s. */
  record(snapshot: Snapshot) {
    if (snapshot.generatedAt - this.lastFrame < 25) return;
    const trains: HistoryFrame['trains'] = [];
    for (const t of snapshot.trains) {
      if (t.classification === 'unknown' || t.classification === 'stale' || t.classification === 'schedule') continue;
      let p = t.reportedPosition;
      if (!p) {
        const d = distanceAt(t.keyframes, snapshot.generatedAt);
        const path = t.path.length ? pathFromSegments(t.path, this.ctx.segments) : makePath([]);
        p = d === null ? null : pointAlong(path, d)?.position ?? null;
      }
      if (p) trains.push({ id: t.id, routeId: t.routeId, lon: +p[0].toFixed(5), lat: +p[1].toFixed(5), classification: t.classification });
    }
    if (!trains.length) return;
    this.lastFrame = snapshot.generatedAt;
    this.history.addFrame({ t: snapshot.generatedAt, trains });
  }
}
