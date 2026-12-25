import type { SourceStatus } from './types';

/**
 * Source registry. Checked 2026-12-24; details in docs/SOURCES.md. "reported" cycles
 * come from web-search summaries only.
 */
/** `noAutomation`: terms forbid it or the site refused automated requests, so it is never requested. */
export const SOURCES: (Omit<SourceStatus, 'lastSuccess' | 'lastAttempt' | 'status'> & { noAutomation?: boolean })[] = [
  { chain: 'Food Way', url: 'https://www.foodwayshop.com/circular', format: 'PDF circular', note: 'Georgetowne (2149 Ralph Ave) posts a readable PDF.', cycle: { startDay: 'Friday', endDay: 'Thursday', basis: 'confirmed' } },
  { chain: 'Key Food', noAutomation: true, url: 'https://www.keyfood.com/stores/1368', format: 'Per-store page images', note: 'Terms forbid robots and extraction tools. View it yourself and enter deals.', cycle: { startDay: 'Friday', endDay: 'Thursday', basis: 'confirmed' } },
  { chain: 'Food Bazaar', noAutomation: true, url: 'https://circulars.appcard.com/food-bazaar', format: 'Per-store web viewer', note: 'Terms forbid copying content without consent. View and enter deals yourself.', cycle: { startDay: 'Thursday', endDay: 'Wednesday', basis: 'reported' } },
  { chain: 'Foodtown', noAutomation: true, url: 'https://www.myfoodtown.com/', format: 'Web flyer', note: 'Refused automated requests.', cycle: { startDay: 'Friday', endDay: 'Thursday', basis: 'reported' } },
  { chain: 'ShopRite', noAutomation: true, url: 'https://www.shoprite.com/', format: 'Per-store web flyer', note: 'Refused automated requests (bot challenge).', cycle: { startDay: 'Sunday', endDay: 'Saturday', basis: 'reported' } },
  { chain: "BJ's", noAutomation: true, url: 'https://www.bjs.com/deals/', format: 'Web deals', note: 'Refused automated requests. Membership required.' },
  { chain: 'CTown', url: 'https://www.ctownsupermarkets.com/Weekly-Ad', format: 'Per-store flyer', note: 'Ad is shown through Flipp; automated use not confirmed as permitted. View it and enter deals.' },
  { chain: "America's Food Basket", url: 'https://circulars.appcard.com/americas-food-basket', format: 'Weekly-ad viewer (automatic)', note: '1380 Rockaway Pkwy is read automatically.' },
  { chain: 'Ideal Food Basket', url: 'https://circulars.appcard.com/ideal-food-basket', format: 'Weekly-ad viewer (automatic)', note: '1871 Rockaway Pkwy is read automatically.' },
  { chain: 'Stop & Shop', url: 'https://circular.stopandshop.com/', format: 'Web flyer', note: 'Not checked.', cycle: { startDay: 'Friday', endDay: 'Thursday', basis: 'reported' } },
  { chain: 'Western Beef', url: 'https://www.westernbeef.com/', format: 'Web circular', note: 'Not checked. Some stores reported sold in Oct 2026.' },
  { chain: 'Bravo', noAutomation: true, url: 'https://www.bravosupermarkets.com/weekly-circular', format: 'Per-store web page', note: 'robots.txt bars automated access.', cycle: { startDay: 'Friday', endDay: 'Thursday', basis: 'reported' } },
  { chain: 'Fine Fare', url: null, format: 'Unknown', note: 'No official circular address verified.' },
  { chain: 'Associated', url: null, format: 'Unknown', note: 'No official circular address verified.' },
];
