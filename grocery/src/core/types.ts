export type Unit = 'lb' | 'oz' | 'floz' | 'gal' | 'qt' | 'l' | 'ml' | 'g' | 'kg' | 'ct' | 'dozen';

export interface Store {
  id: string;               // NYS license number
  name: string;
  chain: string | null;     // null = independent
  address: string;
  zip: string;
  lat: number;
  lon: number;
  sqft: number | null;
  /** Hours and website are only filled when verified. */
  hours?: string;
  website?: string;
  membershipRequired?: boolean;
}

export type PriceSpec =
  | { kind: 'each'; price: number }
  | { kind: 'per_lb'; price: number }
  | { kind: 'multi'; qty: number; total: number; mustBuyAll?: boolean /* undefined = the ad does not say */ }
  /** buy `buy`, get `get` at `percentOff` (100 = free); `price` is the single-item price */
  | { kind: 'bogo'; price: number; buy: number; get: number; percentOff: number };

export interface Offer {
  id: string;
  /** Store ids the source says the offer applies to. Never widened to a whole chain by assumption. */
  storeIds: string[];
  title: string;
  brand?: string;
  category: string;
  size?: { amount: number; unit: Unit };
  price: PriceSpec;
  regularPrice?: number;
  requires?: { coupon?: boolean; membership?: string; minSpend?: number; limit?: number; minQty?: number /* minimum pounds for per-lb deals */ };
  validFrom: string;        // YYYY-MM-DD, America/New_York, inclusive
  validTo: string;          // inclusive
  source: { kind: 'web' | 'api' | 'pdf' | 'image' | 'manual' | 'csv'; ref: string; retrievedAt: string; method: string };
  confidence: number;       // 0..1
  verification: 'verified' | 'unverified';
  /** true only for demonstration records; the UI labels them */
  sample?: boolean;
}

export interface SourceStatus {
  chain: string;
  url: string | null;
  format: string;
  status: 'ok' | 'failed' | 'blocked' | 'manual_only' | 'not_investigated';
  lastSuccess: string | null;
  lastAttempt: string | null;
  note: string;
  cycle?: { startDay: string; endDay: string; basis: 'confirmed' | 'observed' | 'reported' };
}

export interface Household {
  size: number;
  weeklyBudget: number | null;
  maxStops: 1 | 2 | 3;
  radiusMiles: 1 | 3 | 5 | 10;
  memberships: string[];
  useCoupons: boolean;
  costPerMile: number;
  avoid: string[];
  preferredBrands: string[];
  home: { lat: number; lon: number; label: string };
  /** Store ids the household shops at; when `onlyMyStores`, nothing else is shown. */
  myStores: string[];
  onlyMyStores: boolean;
}

export interface ListItem { id: string; query: string; quantity: number; done?: boolean }
