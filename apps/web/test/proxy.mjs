/**
 * Test-only proxy in front of the real backend, used by browser checks to inject failures.
 * GET /__fault?mode=none|stale|partial|down|classes. Never part of the app.
 */
import http from 'node:http';

const target = new URL(process.env.NTL_UPSTREAM ?? 'http://127.0.0.1:8787');
let mode = 'none';
const streams = new Set();

function mutate(snapshot) {
  if (mode === 'stale') {
    for (const f of snapshot.feeds) { f.feedTimestamp -= 600; f.lastSuccess -= 600; f.state = f.kind === 'trips' ? 'stale' : f.state; }
  }
  if (mode === 'partial') {
    const f = snapshot.feeds.find((x) => x.id === 'ace');
    f.state = 'down';
    f.error = 'injected by test proxy';
    snapshot.trains = snapshot.trains.filter((t) => t.feedId !== 'ace');
  }
  if (mode === 'classes') {
    snapshot.trains.forEach((t, i) => {
      if (i % 4 === 1) t.classification = 'stale';
      if (i % 4 === 2) t.classification = 'schedule';
      if (i % 4 === 3) t.classification = 'reported';
    });
  }
  return snapshot;
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/__fault') {
    mode = url.searchParams.get('mode') ?? 'none';
    for (const s of streams) s.end();
    res.end(mode);
    return;
  }
  if (mode === 'down' && url.pathname.startsWith('/api/')) { res.writeHead(503); res.end(); return; }
  const headers = { ...req.headers, 'accept-encoding': 'identity' };
  const up = http.request({ host: target.hostname, port: target.port, path: req.url, method: req.method, headers }, (r) => {
    res.writeHead(r.statusCode, r.headers);
    if (url.pathname !== '/api/stream') { r.pipe(res); return; }
    streams.add(res);
    let buffer = '';
    r.setEncoding('utf8');
    r.on('data', (chunk) => {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        res.write(`${block.replace(/^data: (.*)$/m, (_m, json) => `data: ${JSON.stringify(mutate(JSON.parse(json)))}`)}\n\n`);
      }
    });
    res.on('close', () => { streams.delete(res); up.destroy(); });
  });
  up.on('error', () => { res.writeHead(502); res.end(); });
  req.pipe(up);
}).listen(Number(process.env.PORT ?? 8791), '127.0.0.1');
