/** Interface contract between server, web and tools. Times are epoch SECONDS; distances are metres. */

export type LngLat = [number, number];
export type Direction = 'N' | 'S';
export type Borough = 'Manhattan' | 'Brooklyn' | 'Queens' | 'Bronx' | 'Staten Island';

export interface Route {
  id: string;
  shortName: string;
  longName: string;
  description: string;
  color: string; // "#RRGGBB", official GTFS route_color
  textColor: string;
  sortOrder: number;
}

export interface Station {
  id: string; // GTFS parent stop id, e.g. "127"
  name: string;
  lon: number;
  lat: number;
  routes: string[]; // routes with scheduled service here
  complexId: string; // stations sharing a complexId connect by free transfer
  borough: Borough | null;
  neighborhood: string | null;
  /** null = no accessibility data loaded. Never infer. */
  ada: 'full' | 'partial' | 'none' | null;
  adaNotes: string | null;
}

export interface Complex { id: string; name: string; stationIds: string[] }

/** Track geometry between two consecutive stops of some scheduled trip. Key: "<fromStationId>><toStationId>". */
export interface Segment { coords: LngLat[]; length: number; routes: string[] }

/** GET /api/network */
export interface Network {
  gtfsVersion: string;
  builtAt: number;
  routes: Route[];
  stations: Station[];
  complexes: Complex[];
  segments: Record<string, Segment>;
  /** Scheduled station order per route and direction (longest patterns), for line diagrams. */
  linePatterns: { routeId: string; direction: Direction; stationIds: string[]; tripCount: number }[];
}

/**
 * reported  : source gave coordinates for this vehicle
 * estimated : inferred from real-time status and/or arrival predictions
 * schedule  : no live evidence of a physical train (unassigned trip or timetable only)
 * stale     : evidence is old; position is frozen at the last supported point
 * unknown   : no defensible position (never drawn on the map)
 */
export type PositionClass = 'reported' | 'estimated' | 'schedule' | 'stale' | 'unknown';
export type VehicleStatus = 'STOPPED_AT' | 'INCOMING_AT' | 'IN_TRANSIT_TO';

/** Position along `Train.path` at time t. Client interpolates; never extrapolate past the last keyframe. */
export interface Keyframe { t: number; d: number }

export interface Train {
  id: string; // stable: feed trip id + start date
  tripId: string;
  routeId: string;
  direction: Direction;
  destinationId: string | null; // station id
  classification: PositionClass;
  assigned: boolean;
  /** Human-readable statement of the evidence behind the position. */
  basis: string;
  status: VehicleStatus | null; // only as reported by the feed
  statusStationId: string | null;
  lastStationId: string | null;
  nextStationId: string | null;
  nextArrival: number | null; // predicted
  /** Segment keys, in travel order; concatenated they form the path keyframe distances refer to. */
  path: string[];
  keyframes: Keyframe[]; // sorted by t; [] when not drawable
  reportedPosition: LngLat | null;
  feedId: string;
  feedTimestamp: number;
  vehicleTimestamp: number | null;
  /** true when the predicted stops differ from any scheduled pattern of this route */
  rerouted: boolean;
}

export interface StopPrediction {
  stationId: string;
  arrival: number | null;
  departure: number | null;
  scheduledTrack: string | null;
  actualTrack: string | null;
}

/** GET /api/trains/:id */
export interface TrainDetail extends Train { upcoming: StopPrediction[] }

export type FeedState = 'ok' | 'stale' | 'down' | 'pending';
export interface FeedStatus {
  id: string;
  label: string;
  routes: string[];
  kind: 'trips' | 'alerts' | 'equipment';
  state: FeedState;
  feedTimestamp: number | null; // timestamp published inside the feed
  lastSuccess: number | null;
  lastAttempt: number | null;
  error: string | null;
  entityCount: number;
}

/** SSE event "snapshot" on GET /api/stream, and GET /api/snapshot */
export interface Snapshot {
  generatedAt: number; // server clock; client uses it to correct clock skew
  /** 'live' = official MTA endpoints. 'test' = overridden feed source; UI must show a banner. */
  source: 'live' | 'test';
  feeds: FeedStatus[];
  trains: Train[];
}

export interface Arrival {
  trainId: string;
  routeId: string;
  direction: Direction;
  destinationId: string | null;
  arrival: number;
  assigned: boolean;
  classification: PositionClass;
  actualTrack: string | null;
  scheduledTrack: string | null;
}

/** GET /api/stations/:id/arrivals */
export interface StationArrivals { stationId: string; generatedAt: number; north: Arrival[]; south: Arrival[] }

export interface Alert {
  id: string;
  type: string; // MTA alert type label, e.g. "Delays"; "Service alert" if absent
  header: string;
  description: string | null;
  routeIds: string[];
  stationIds: string[];
  activePeriods: { start: number | null; end: number | null }[];
  activeNow: boolean;
  updatedAt: number | null;
  /** derived by this app from the MTA alert type, not an MTA severity */
  severity: 'major' | 'minor' | 'info';
}

/** GET /api/alerts */
export interface AlertsResponse { alerts: Alert[]; feed: FeedStatus }

export interface EquipmentOutage {
  equipmentId: string;
  kind: 'elevator' | 'escalator' | 'other';
  stationName: string; // as published
  stationIds: string[]; // matched to GTFS; may be empty
  routes: string[];
  serving: string | null;
  reason: string | null;
  ada: boolean | null;
  since: string | null;
  estimatedReturn: string | null;
}

/** GET /api/outages */
export interface OutagesResponse { outages: EquipmentOutage[]; feed: FeedStatus }

export interface LineCondition {
  routeId: string;
  /** Official MTA alerts (active now) */
  official: { alertTypes: string[]; alertCount: number; worst: 'major' | 'minor' | 'info' | null };
  /** Computed by this application from the trip feeds */
  computed: { trains: number; assigned: number; stale: number; northbound: number; southbound: number };
}

/** GET /api/overview */
export interface Overview {
  generatedAt: number;
  totals: { trains: number; assigned: number; estimated: number; reported: number; schedule: number; stale: number; unknown: number };
  lines: LineCondition[];
  stationsWithApproachingTrain: number; // predicted arrival within 2 minutes
  feeds: FeedStatus[];
  lastSuccessfulUpdate: number | null;
  oldestFeedAgeSeconds: number | null;
}

/** GET /api/basemap : which optional map files the server has */
export interface BasemapInfo { tiles: boolean; rail: boolean }

/** GET /api/history?minutes=60 -> frames of recorded positions (never mixed into live) */
export interface HistoryFrame { t: number; trains: { id: string; routeId: string; lon: number; lat: number; classification: PositionClass }[] }
export interface HistoryResponse { frames: HistoryFrame[]; availableFrom: number | null; availableTo: number | null }

/** GET /api/accuracy : predicted vs observed arrivals, observed at feed cadence */
export interface AccuracyBucket { leadMinutes: string; samples: number; medianAbsErrorSeconds: number; p90AbsErrorSeconds: number; meanBiasSeconds: number }
export interface AccuracyResponse { since: number | null; buckets: AccuracyBucket[]; note: string }

/** GET /api/plan?from=<stationId>&to=<stationId> : timetable based (supplemented GTFS) */
export interface PlanLeg { kind: 'ride' | 'transfer'; routeId: string | null; fromStationId: string; toStationId: string; depart: number; arrive: number; stops: number; headsignStationId: string | null }
export interface PlanResponse { itineraries: { depart: number; arrive: number; transfers: number; legs: PlanLeg[] }[]; basis: 'schedule'; note: string }

/** Bus module: B6, B6 Limited, B82 and B82 Select Bus Service (Brooklyn). */
export type BusServiceId = 'B6' | 'B6-LTD' | 'B82' | 'B82-SBS';
export interface BusStop { id: string; name: string; lon: number; lat: number; services: BusServiceId[] }
/** GET /api/bus/network */
export interface BusNetwork {
  version: string;
  services: { id: BusServiceId; label: string; color: string }[];
  stops: BusStop[];
  paths: { service: BusServiceId; headsign: string; coords: LngLat[] }[];
}
export interface BusVehicle { id: string; service: BusServiceId; lon: number; lat: number; bearing: number | null; timestamp: number; headsign: string | null }
/** GET /api/bus/vehicles. `no-key`: live positions are off, so none are shown. */
export interface BusVehicles { live: 'on' | 'no-key' | 'unavailable' | 'test'; updatedAt: number | null; vehicles: BusVehicle[] }
/** GET /api/bus/stops/:id/arrivals */
export interface BusArrival { service: BusServiceId; headsign: string; time: number; source: 'live' | 'timetable' }

export interface Place { name: string; lon: number; lat: number }
/** POST /api/commute { from: Place, to: Place } */
export interface CommuteLeg {
  kind: 'walk' | 'bus' | 'subway';
  /** bus service id or subway route id */
  route: string | null;
  from: Place;
  to: Place;
  depart: number;
  arrive: number;
  stops: number;
  headsign: string | null;
  source: 'live' | 'timetable' | 'estimate';
  coords: LngLat[];
  /** subway legs only: where to be on the train when it gets to `to` */
  door?: DoorAdvice;
}
export interface DoorAdvice {
  /** station, line, direction and exit: what a saved car and door is filed under */
  key: string;
  changeTo: string | null;
  /** estimate from the street exit's position; null when there is no basis for one */
  position: 'front' | 'middle' | 'back' | null;
  exit: { lon: number; lat: number; type: string; metres: number } | null;
}
export interface CommuteResponse { options: { depart: number; arrive: number; legs: CommuteLeg[] }[]; note: string }
