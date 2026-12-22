/** Read models derived from the store. */
import type { Arrival, LineCondition, Network, Overview, Snapshot, StationArrivals, TrainDetail } from '@ntl/shared';
import type { Store } from '../ingest/store.ts';

export function trainDetail(store: Store, id: string): TrainDetail | null {
  const train = store.train(id);
  const state = store.trips.get(id);
  return train && state ? { ...train, upcoming: state.trip.stops } : null;
}

export function arrivals(store: Store, stationId: string, now: number): StationArrivals {
  const trains = new Map(store.trains().map((t) => [t.id, t]));
  const out: Arrival[] = [];
  for (const [id, s] of store.trips) {
    const stop = s.trip.stops.find((x) => x.stationId === stationId);
    if (!stop) continue;
    const time = stop.arrival ?? stop.departure!;
    if (time < now - 30 || time > now + 3600 || now - s.feedTime > 180) continue;
    const train = trains.get(id);
    out.push({
      trainId: id, routeId: s.trip.routeId, direction: s.trip.direction,
      destinationId: s.trip.stops.at(-1)!.stationId, arrival: time, assigned: s.trip.assigned,
      classification: train?.classification ?? (s.trip.assigned ? 'unknown' : 'schedule'),
      actualTrack: stop.actualTrack, scheduledTrack: stop.scheduledTrack,
    });
  }
  out.sort((a, b) => a.arrival - b.arrival);
  return { stationId, generatedAt: now, north: out.filter((a) => a.direction === 'N').slice(0, 12), south: out.filter((a) => a.direction === 'S').slice(0, 12) };
}

export function overview(store: Store, network: Network, snapshot: Snapshot): Overview {
  const totals = { trains: 0, assigned: 0, estimated: 0, reported: 0, schedule: 0, stale: 0, unknown: 0 };
  const approaching = new Set<string>();
  const lines = new Map<string, LineCondition>(network.routes.map((r) => [r.id, {
    routeId: r.id, official: { alertTypes: [], alertCount: 0, worst: null },
    computed: { trains: 0, assigned: 0, stale: 0, northbound: 0, southbound: 0 },
  }]));
  for (const t of snapshot.trains) {
    totals.trains++;
    totals[t.classification]++;
    if (t.assigned) totals.assigned++;
    const c = lines.get(t.routeId)?.computed;
    if (c) {
      c.trains++;
      if (t.assigned) c.assigned++;
      if (t.classification === 'stale') c.stale++;
      t.direction === 'N' ? c.northbound++ : c.southbound++;
    }
    const eta = t.nextArrival === null ? null : t.nextArrival - snapshot.generatedAt;
    if (t.assigned && t.classification !== 'stale' && t.nextStationId && eta !== null && eta >= -30 && eta <= 120) approaching.add(t.nextStationId);
  }
  const rank = { major: 3, minor: 2, info: 1 };
  for (const a of store.currentAlerts()) {
    if (!a.activeNow) continue;
    for (const r of a.routeIds) {
      const o = lines.get(r)?.official;
      if (!o) continue;
      o.alertCount++;
      if (!o.alertTypes.includes(a.type)) o.alertTypes.push(a.type);
      if (!o.worst || rank[a.severity] > rank[o.worst]) o.worst = a.severity;
    }
  }
  const tripFeeds = snapshot.feeds.filter((f) => f.kind === 'trips');
  const successes = tripFeeds.flatMap((f) => (f.lastSuccess ? [f.lastSuccess] : []));
  const stamps = tripFeeds.flatMap((f) => (f.feedTimestamp ? [f.feedTimestamp] : []));
  return {
    generatedAt: snapshot.generatedAt, totals, lines: [...lines.values()], stationsWithApproachingTrain: approaching.size, feeds: snapshot.feeds,
    lastSuccessfulUpdate: successes.length ? Math.max(...successes) : null,
    oldestFeedAgeSeconds: stamps.length ? snapshot.generatedAt - Math.min(...stamps) : null,
  };
}
