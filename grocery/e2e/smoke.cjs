// Browser test on a phone-sized screen. Needs `npm run build && npm run preview` running.
// The deals typed in here are test data that exist only inside this browser session.
const { chromium, devices } = require('playwright');
const assert = require('node:assert');
const URL_ = process.env.E2E_URL || 'http://127.0.0.1:4173/';
const SHOTS = process.env.SHOTS;

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block',...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1' } } : {}) });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const tab = (n) => page.locator('nav button', { hasText: n }).click();
  const shot = async (n) => SHOTS && page.screenshot({ path: `${SHOTS}/${n}.png` });

  // start from an empty feed so the checks do not depend on this week's ads
  await page.route('**/data/offers.json', (r) => r.fulfill({ json: { offers: [] } }));
  await page.goto(URL_);
  await page.getByText('No current deals are loaded.').waitFor();
  await shot('home-empty');

  await tab('Stores');
  await page.getByTestId('store').first().waitFor();
  await page.waitForTimeout(5000);
  await shot('stores');

  const stores = await page.evaluate(() => fetch('./data/stores.json').then((r) => r.json()));
  assert.equal(await page.getByTestId('store').count(), 11, 'only my stores by default');
  // America's Food Basket and Key Food, both on the default list
  const [a, b] = ['756028', '619455'].map((id) => stores.stores.find((s) => s.id === id));
  const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(Date.now() + n * 864e5);
  const row = (s, title, price, unit = '', size = '') => `${s},${title},,${size},${unit},${price},,,,,,,${day(-1)},${day(5)},TEST`;
  await tab('You');
  await page.getByLabel('Paste CSV').fill(['store_id,title,brand,size,unit,price,qty,must_buy_all,regular_price,coupon,membership,limit,valid_from,valid_to,source',
    row(a.id, 'Chicken Breast', 2.49, 'per_lb'), row(b.id, 'Chicken Breast', 1.99, 'per_lb'), row(a.id, 'Large Eggs', 2.99, 'ct', 12)].join('\n'));
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Import' }).click();
  await page.getByLabel('Describe how you shop').fill('chicken breast and eggs, at most two stores');
  await page.getByRole('button', { name: 'Read it' }).click();
  await page.getByRole('button', { name: 'Apply' }).click();

  await tab('List');
  await page.getByText('Cheapest single store').waitFor();
  await shot('list');
  await tab('Deals');
  assert.equal(await page.getByTestId('offer').count(), 3);
  await page.getByTestId('offer').filter({ hasText: '$1.99' }).click();
  await page.getByText('Best eligible unit price').waitFor();
  await shot('compare');
  await tab('Home');
  await page.getByText('Best deals this week').waitFor();
  await shot('home');

  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll');
  assert.deepEqual(errors, []);
  console.log('e2e ok');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
