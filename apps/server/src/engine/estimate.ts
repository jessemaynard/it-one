/**
 * Position engine. Turns one trip's real-time evidence into a motion plan along the track.
 *
 * Invariants:
 *  - a train is never placed beyond the first station it has not been confirmed to have left;
 *    the single exception is a train reported STOPPED_AT, which may move to the next station
 *    after its predicted departure;
 *  - keyframes are never extrapolated by clients;
 *  - no coordinates, speeds or confidence numbers are invented.
 */
import { distanceAt, type Keyframe, type PositionClass, type Train } from '@ntl/shared';
import type { RtStop, RtTrip } from '../ingest/decode.ts';
import type { StaticContext } from './context.ts';

export const LIMITS = {
  feedStale: 90,       // feed older than this: positions are stale
  feedDrop: 600,       // feed older than this: trains are removed
  overdueStale: 90,    // next predicted time passed this long ago: stale
  overdueDrop: 600,
  vehicleStale: 300,   // vehicle last reported movement this long ago: stale
};

/** Observations accumulated across polls for one trip. */
export interface Memory {
  nextStationId: string | null;
  lastStationId: string | null;  // confirmed left (dropped from predictions / reported beyond)
  leftAt: number | null;         // feed time when we first saw it gone
  nextAt?: number | null;        // predicted arrival at nextStationId when last seen
}

export interface Priors { runTime(from: string, to: string): number | null }

const at = (s: RtStop) => s.arrival ?? s.departure!;
const leave = (s: RtStop) => s.departure ?? s.arrival!;

/** A stop that vanishes while still predicted further ahead than this was skipped or rerouted around, not passed. */
const PASSED_TOLERANCE = 90;

export function updateMemory(mem: Memory | undefined, trip: RtTrip, feedTime: number): Memory {
  const first = trip.stops[0];
  const next = first?.stationId ?? null;
  const nextAt = first ? at(first) : null;
  if (!mem) return { nextStationId: next, lastStationId: null, leftAt: null, nextAt };
  if (!next) return mem;
  if (mem.nextStationId && next !== mem.nextStationId) {
    const stillAhead = trip.stops.some((s) => s.stationId === mem.nextStationId);
    const due = mem.nextAt == null || mem.nextAt <= feedTime + PASSED_TOLERANCE;
    if (!stillAhead && due) return { nextStationId: next, lastStationId: mem.nextStationId, leftAt: feedTime, nextAt };
  }
  return { ...mem, nextStationId: next, nextAt };
}

export function estimate(
  trip: RtTrip, feedTime: number, now: number, feedId: string,
  ctx: StaticContext, mem: Memory, priors?: Priors,
): Train | null {
  if (now - feedTime > LIMITS.feedDrop) return null;
  const stops = trip.stops;
  const v = trip.vehicle;
  const sched = ctx.matchTrip(trip.tripId, trip.startDate);
  const run = (a: string, b: string) => priors?.runTime(a, b) ?? ctx.scheduledRun(a, b);

  // "Stopped at X" when X has already left the predictions means the train has since moved on:
  // the predictions are the newer evidence and X becomes the station it is coming from.
  const movedOnFrom = v?.status === 'STOPPED_AT' && v.stationId && stops.length && !stops.some((s) => s.stationId === v.stationId)
    ? v.stationId : null;
  const status = movedOnFrom ? null : v?.status ?? null;

  // Station the train is at or heading to.
  const statusStation = status && v?.stationId ? v.stationId : null;
  const statusIdx = statusStation ? stops.findIndex((s) => s.stationId === statusStation) : -1;
  const idx = statusIdx >= 0 ? statusIdx : 0;
  const target = stops[idx] ?? null;
  const targetId = statusStation ?? target?.stationId ?? null;
  if (!targetId) return null;
  const following = statusStation && statusIdx < 0 ? stops[0] ?? null : stops[idx + 1] ?? null;
  const destinationId = stops.at(-1)?.stationId ?? sched?.stops.at(-1) ?? null;

  // Station it came from: observed > own timetable > usual pattern of the route.
  let previous: string | null = mem.lastStationId !== targetId ? mem.lastStationId : null;
  // the report wins unless we watched a later station drop out after it was made
  if (movedOnFrom && !(previous && mem.leftAt !== null && mem.leftAt > (v?.timestamp ?? 0))) previous = movedOnFrom;
  const observedPrevious = previous !== null;
  const originId = sched?.stops[0] ?? null;
  if (!previous && sched) {
    const i = sched.stops.indexOf(targetId);
    previous = i > 0 ? sched.stops[i - 1] : null;
  }
  let assumedPrevious = false;
  if (!previous && targetId !== originId) {
    previous = ctx.usualPrevious(trip.routeId, trip.direction, targetId);
    assumedPrevious = previous !== null;
  }

  // Upcoming departure from the origin, train not there yet according to any evidence: not on the line.
  const atStation = status === 'STOPPED_AT' && statusStation;
  if (!atStation && !observedPrevious && target && targetId === originId && leave(target) > now) return null;

  const lastPrediction = stops.length ? leave(stops[stops.length - 1]) : v?.timestamp ?? feedTime;
  if (now - lastPrediction > LIMITS.overdueDrop) return null;
  if (!trip.assigned && !statusStation && target && leave(target) > now && !observedPrevious && idx === 0) {
    // unassigned trip whose first predicted stop lies ahead: nothing says a train is moving
    if (targetId === originId || !sched) return null;
  }

  const inbound = previous ? ctx.pathBetween(previous, targetId) : null;
  const outbound = following ? ctx.pathBetween(targetId, following.stationId) : null;
  let path = [...(inbound ?? []), ...(outbound ?? [])];
  const length = (keys: string[] | null) => (keys ?? []).reduce((n, k) => n + ctx.segments[k].length, 0);
  let dTarget = length(inbound);
  const dFollowing = dTarget + length(outbound);
  if (!path.length) {
    const near = ctx.anySegmentAt(targetId);
    if (near) { path = [near.key]; dTarget = near.atEnd ? ctx.segments[near.key].length : 0; }
  }

  let keyframes: Keyframe[] = [];
  let basis = '';
  const inLength = length(inbound);
  // the vehicle may still name a station that predictions have already dropped: its arrival time is then unknown
  const targetListed = !statusStation || statusIdx >= 0;
  const arrival = target && targetListed ? at(target) : null;
  const departFromPrevious = (arr: number) =>
    previous === mem.lastStationId && mem.leftAt !== null && mem.leftAt < arr
      ? mem.leftAt
      : arr - run(previous!, targetId);

  if (path.length) {
    const moveOn = (from: number) => {
      if (following && outbound?.length) {
        const a = at(following);
        if (a > from) keyframes.push({ t: from, d: dTarget }, { t: a, d: dFollowing });
      }
    };
    if (status === 'STOPPED_AT' && statusStation) {
      const dep = target && statusIdx >= 0 ? leave(target) : null;
      basis = 'Reported stopped at station';
      keyframes.push({ t: feedTime, d: dTarget });
      if (dep !== null && dep > feedTime) { moveOn(dep); basis += '; departure from arrival predictions'; }
    } else if (inbound?.length && arrival !== null) {
      const dPrev = 0;
      const start = departFromPrevious(arrival);
      if (status === 'INCOMING_AT') {
        basis = 'Reported approaching station';
        keyframes.push({ t: feedTime, d: inLength * 0.85 }, { t: Math.max(arrival, feedTime + 10), d: dTarget });
      } else {
        basis = status === 'IN_TRANSIT_TO'
          ? 'Reported in transit; position interpolated from predicted arrival'
          : 'Interpolated from predicted arrival (no vehicle status)';
        if (arrival > feedTime) {
          keyframes.push({ t: Math.min(start, arrival - 1), d: dPrev }, { t: arrival, d: dTarget });
          const dwellEnd = target ? leave(target) : arrival;
          if (dwellEnd > arrival) keyframes.push({ t: dwellEnd, d: dTarget });
        } else if (status === 'IN_TRANSIT_TO') {
          keyframes.push({ t: feedTime, d: inLength * 0.95 }); // still en route per feed: hold short
        } else {
          keyframes.push({ t: feedTime, d: dTarget });
        }
      }
    } else if (inbound?.length && status && status !== 'STOPPED_AT') {
      // en route with no usable arrival time: hold short of the station
      basis = 'Reported approaching a station with no predicted arrival';
      keyframes.push({ t: feedTime, d: inLength * (status === 'INCOMING_AT' ? 0.85 : 0.5) });
    } else {
      basis = 'Placed at next predicted station (previous station unknown)';
      keyframes.push({ t: feedTime, d: dTarget });
    }
  }

  if (movedOnFrom) basis += '; last vehicle report superseded by predictions';

  if (assumedPrevious && inbound?.length && status !== 'STOPPED_AT') basis += '; previous station assumed from the usual pattern';

  // coordinates from the source take the place of any inferred motion plan
  if (v?.position) { path = []; keyframes = []; basis = 'Coordinates reported by the source'; }

  const feedAge = now - feedTime;
  const overdue = target ? now - leave(target) : 0;
  const silent = v?.timestamp ? now - v.timestamp : 0;
  let classification: PositionClass;
  if (!path.length && !v?.position) classification = 'unknown';
  else if (feedAge > LIMITS.feedStale || overdue > LIMITS.overdueStale || silent > LIMITS.vehicleStale) {
    classification = 'stale';
    basis += feedAge > LIMITS.feedStale ? '; feed is out of date' : overdue > LIMITS.overdueStale ? '; prediction overdue' : '; no movement reported recently';
    // freeze at what was supported when the evidence was published
    const t0 = Math.min(now, feedTime);
    const d = distanceAt(keyframes, t0); // same curve the client animates
    keyframes = d === null ? [] : [{ t: t0, d }];
  } else if (v?.position) classification = 'reported';
  else if (!trip.assigned) { classification = 'schedule'; basis = `No train assigned yet; ${basis.charAt(0).toLowerCase()}${basis.slice(1)}`; }
  else classification = 'estimated';

  const nextStationId = status === 'STOPPED_AT' ? following?.stationId ?? null : targetId;
  // compare the predicted stops; an inferred previous station can be several stops back after a missed poll
  const ahead = [statusStation && statusIdx < 0 ? statusStation : null, ...stops.slice(idx).map((s) => s.stationId)]
    .filter((s): s is string => s !== null && ctx.hasStation(s));
  if (observedPrevious && previous && ahead.length === 1 && previous !== ahead[0]) ahead.unshift(previous);
  const rerouted = ahead.some((b, i) => i > 0 && ahead[i - 1] !== b && !ctx.isScheduledPair(trip.routeId, ahead[i - 1], b));

  return {
    id: `${trip.tripId}|${trip.startDate}`,
    tripId: trip.tripId,
    routeId: trip.routeId,
    direction: trip.direction,
    destinationId,
    classification,
    assigned: trip.assigned,
    basis,
    status, // a superseded report is not shown as current
    statusStationId: statusStation,
    lastStationId: status === 'STOPPED_AT' ? statusStation : previous,
    nextStationId,
    nextArrival: status === 'STOPPED_AT' ? (following ? at(following) : null) : arrival,
    path,
    keyframes,
    reportedPosition: v?.position ?? null,
    feedId,
    feedTimestamp: feedTime,
    vehicleTimestamp: v?.timestamp ?? null,
    rerouted,
  };
}
