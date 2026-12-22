/* Caches the app shell and basemap only. /api is never cached: stale trains must not look live. */
const SHELL = 'ntl-shell-v1';
const MAP = 'ntl-basemap-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      const res = await fetch('/index.html', { cache: 'no-store' });
      const html = await res.clone().text();
      await cache.put('/index.html', res);
      const assets = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
      await Promise.allSettled([...new Set(assets)].map((a) => cache.add(a)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== SHELL && key !== MAP) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

/* Network first. Cache Storage cannot hold 206 responses, so ranges are stored as 200s keyed by range. */
async function basemap(request) {
  const range = request.headers.get('range');
  const key = new URL(request.url);
  if (range) key.searchParams.set('r', range);
  const cache = await caches.open(MAP);
  try {
    const res = await fetch(request);
    if (res.status === 200 || res.status === 206) {
      const headers = new Headers(res.headers);
      headers.set('x-status', String(res.status));
      await cache.put(key.href, new Response(await res.clone().arrayBuffer(), { status: 200, headers }));
      const keys = await cache.keys();
      for (const old of keys.slice(0, Math.max(0, keys.length - 600))) await cache.delete(old);
    }
    return res;
  } catch (err) {
    const hit = await cache.match(key.href);
    if (!hit) throw err;
    return new Response(await hit.arrayBuffer(), { status: Number(hit.headers.get('x-status') ?? 200), headers: hit.headers });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/basemap/')) return event.respondWith(basemap(request));
  if (request.mode === 'navigate') {
    return event.respondWith(fetch(request).catch(() => caches.match('/index.html')));
  }
  event.respondWith(
    (async () => {
      const hit = await caches.match(request);
      if (hit) return hit;
      const res = await fetch(request);
      if (res.ok && url.pathname.startsWith('/assets/')) (await caches.open(SHELL)).put(request, res.clone());
      return res;
    })(),
  );
});
