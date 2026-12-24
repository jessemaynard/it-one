import type { SourceStatus } from './types';

/**
 * Source registry. URLs and cycles came from web-search summaries on 2026-12-24;
 * no retailer page has been read yet, so cycles are "reported", not confirmed.
 */
/** `noAutomation`: the site's terms appear to forbid it, so it is never requested. */
export const SOURCES: (Omit<SourceStatus, 'lastSuccess' | 'lastAttempt' | 'status'> & { noAutomation?: boolean })[] = [
  { chain: 'Key Food', noAutomation: true, url: 'https://www.keyfood.com/stores/1368', format: 'Per-store web page', note: 'Terms summary says no scraping. Enter deals by hand unless permission is given.', cycle: { startDay: 'Friday', endDay: 'Thursday', basis: 'reported' } },
  { chain: 'Food Way', url: 'https://www.foodwayshop.com/circular', format: 'Web page', note: 'Food Way of Georgetowne, 2149 Ralph Ave.' },
  { chain: 'Foodtown', noAutomation: true, url: 'https://www.foodtown.com/', format: 'Web flyer', note: 'Terms summary bans robots. Manual entry only.', cycle: { startDay: 'Friday', endDay: 'Thursday', basis: 'reported' } },
  { chain: 'Food Bazaar', url: 'https://shop.foodbazaar.com/store/food-bazaar/flyers/weekly', format: 'Web flyer', note: 'Terms not yet read in full.', cycle: { startDay: 'Thursday', endDay: 'Wednesday', basis: 'reported' } },
  { chain: 'CTown', url: 'https://www.ctownsupermarkets.com/', format: 'Per-store flyer', note: 'Flyer is addressed by store code; local codes not yet known.' },
  { chain: "America's Food Basket", url: 'https://www.afbasket.com/weekly-ad/', format: 'Per-store web ad', note: '', cycle: { startDay: 'Friday', endDay: 'Thursday', basis: 'reported' } },
  { chain: 'ShopRite', url: 'https://www.shoprite.com/', format: 'Per-store web flyer', note: 'Gateway Center store.', cycle: { startDay: 'Sunday', endDay: 'Saturday', basis: 'reported' } },
  { chain: "BJ's", url: 'https://www.bjs.com/deals/', format: 'Web deals', note: 'Membership required; promotions run several weeks.' },
  { chain: 'Stop & Shop', url: 'https://circular.stopandshop.com/', format: 'Web flyer', note: '', cycle: { startDay: 'Friday', endDay: 'Thursday', basis: 'reported' } },
  { chain: 'Western Beef', url: 'https://www.westernbeef.com/', format: 'Web circular', note: 'Some stores reported sold in Oct 2026; confirm before visiting.' },
  { chain: 'Bravo', url: 'https://www.bravosupermarkets.com/weekly-circular', format: 'Per-store web page', note: '', cycle: { startDay: 'Friday', endDay: 'Thursday', basis: 'reported' } },
  { chain: 'Fine Fare', url: null, format: 'Unknown', note: 'No official circular address verified.' },
  { chain: 'Associated', url: null, format: 'Unknown', note: 'No official circular address verified.' },
];
