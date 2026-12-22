/**
 * Browser smoke test against an already running server.
 *   E2E_URL=http://127.0.0.1:8787 npm run e2e
 * Uses the installed Playwright/Chromium. Set E2E_SHOTS=<dir> to keep screenshots.
 */
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const URL_BASE = process.env.E2E_URL;
if (!URL_BASE) {
  console.error('Set E2E_URL to a running server, e.g. E2E_URL=http://127.0.0.1:8787');
  process.exit(2);
}
const SHOTS = process.env.E2E_SHOTS;
const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};

async function run(browser, name, options) {
  const context = await browser.newContext({ ...options, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const shot = (label) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${name}-${label}.png`) });
  const step = (text) => console.log(`  ${name}: ${text}`);

  await page.goto(`${URL_BASE}/?debug&mode=2d`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const n = window.__ntl;
    return n && n.map.getLayer('stations') && n.perf.drawn > 0 && n.app.get().snapshot?.trains.length > 0;
  }, null, { timeout: 90_000 });
  const state = await page.evaluate(() => ({ source: window.__ntl.app.get().snapshot.source, trains: window.__ntl.perf.trains, drawn: window.__ntl.perf.drawn }));
  step(`page loaded, ${state.trains} trips in snapshot, ${state.drawn} drawn (source: ${state.source})`);
  if (state.source === 'test') assert.ok(await page.getByTestId('test-banner').isVisible(), 'test data banner is missing');
  await page.getByTestId('status').waitFor();
  await shot('1-map');

  const detail = page.getByTestId('detail');
  const centre = async (lon, lat) => {
    await page.evaluate(([x, y]) => window.__ntl.map.jumpTo({ center: [x, y], zoom: 15.5 }), [lon, lat]);
    await page.waitForTimeout(1500);
  };
  const clickMap = async (point) => {
    const box = await page.locator('.maplibregl-canvas').boundingBox();
    const at = { x: box.x + point.x, y: box.y + point.y };
    if (options.hasTouch) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
  };

  // a station with no train on top of it
  const station = await page.evaluate(() => {
    const a = window.__ntl.app.get();
    return a.network.stations.find((s) => s.routes.length && [...a.trains.values()].every((t) => t.nextStationId !== s.id && t.statusStationId !== s.id && t.lastStationId !== s.id));
  });
  assert.ok(station, 'no station without a nearby train');
  await centre(station.lon, station.lat);
  await clickMap(await page.evaluate((s) => window.__ntl.map.project([s.lon, s.lat]), station));
  await detail.getByRole('heading', { name: station.name }).first().waitFor({ timeout: 10_000 });
  step(`station selected from the map: ${station.name}`);
  await shot('2-station');
  await page.keyboard.press('Escape');
  await detail.waitFor({ state: 'detached' });

  const id = await page.evaluate(() => [...window.__ntl.app.get().trains.values()].find((t) => t.classification === 'estimated' && t.keyframes.length).id);
  // centre on the train, then click where it is now (it keeps moving)
  await page.evaluate((id) => {
    const p = window.__ntl.trainScreen(id);
    window.__ntl.map.jumpTo({ center: window.__ntl.map.unproject(p), zoom: 15.5 });
  }, id);
  await page.waitForTimeout(1500);
  await clickMap(await page.evaluate((id) => window.__ntl.trainScreen(id), id));
  await detail.getByText('Upcoming stops (predicted)').waitFor({ timeout: 10_000 });
  assert.ok(await detail.locator('[data-class]').isVisible(), 'position classification is not shown');
  step('train selected from the map');
  await shot('3-train');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `page scrolls horizontally by ${overflow}px`);
  assert.deepEqual(errors, [], 'browser errors');
  await context.close();
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    for (const [name, options] of Object.entries(VIEWPORTS)) await run(browser, name, options);
    console.log('smoke test passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
