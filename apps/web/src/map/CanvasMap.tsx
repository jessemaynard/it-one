/** Top-down fallback for devices without WebGL2: routes, stations and trains on a 2D canvas. */
import { useEffect, useRef } from 'react';
import { app, selectStation, selectTrain, serverNow } from '../lib/app.ts';
import { classAt } from '../lib/freshness.ts';
import { historyAt } from '../lib/history.ts';
import { MotionController } from '../lib/motionController.ts';
import { routeVisible, trainVisible } from '../lib/search.ts';

export default function CanvasMap() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const g = canvas.getContext('2d')!;
    const motion = new MotionController();
    const view = { lon: -73.95, lat: 40.73, scale: 3200 };
    const k = Math.cos((40.73 * Math.PI) / 180);
    let seen: unknown = null;
    let focus: unknown = null;
    let drag: { x: number; y: number; moved: boolean } | null = null;
    let hits: { x: number; y: number; id: string; train: boolean }[] = [];

    const draw = () => {
      const s = app.get();
      if (s.focus && s.focus !== focus) { focus = s.focus; view.lon = s.focus.lon; view.lat = s.focus.lat; view.scale = 14000; }
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      g.clearRect(0, 0, w, h);
      if (!s.network) return;
      const px = (lon: number, lat: number): [number, number] => [w / 2 + (lon - view.lon) * k * view.scale, h / 2 - (lat - view.lat) * view.scale];
      const ctx = { stations: s.stations, disruptedRoutes: new Set((s.alerts?.alerts ?? []).filter((a) => a.activeNow && a.severity !== 'info').flatMap((a) => a.routeIds)) };
      const colors = new Map(s.network.routes.map((r) => [r.id, r.color]));
      g.lineWidth = 2.5;
      for (const seg of Object.values(s.network.segments)) {
        const route = seg.routes.find((r) => routeVisible(r, s.filters, ctx));
        if (!route) continue;
        g.strokeStyle = colors.get(route) ?? '#888';
        g.beginPath();
        seg.coords.forEach((c, i) => (i ? g.lineTo(...px(c[0], c[1])) : g.moveTo(...px(c[0], c[1]))));
        g.stroke();
      }
      hits = [];
      g.fillStyle = '#dfe6f2';
      for (const st of s.network.stations) {
        const [x, y] = px(st.lon, st.lat);
        hits.push({ x, y, id: st.id, train: false });
        g.beginPath();
        g.arc(x, y, st.id === s.station ? 7 : 2, 0, 7);
        g.fill();
      }
      if (s.snapshot && s.snapshot !== seen) { seen = s.snapshot; motion.update(s.snapshot.trains, s.network.segments, serverNow()); }
      // history playback replaces the live trains entirely
      if (s.history) {
        for (const h of historyAt(s.history.data.frames, s.history.t)) {
          if (!routeVisible(h.routeId, s.filters, ctx)) continue;
          g.beginPath();
          g.arc(...px(h.lon, h.lat), 4, 0, 7);
          g.fillStyle = colors.get(h.routeId) ?? '#888';
          g.strokeStyle = '#ffbe3c';
          g.lineWidth = 1.5;
          g.fill();
          g.stroke();
        }
        return;
      }
      const now = serverNow();
      for (const t of motion.frame(now)) {
        const c = classAt(t.train, now);
        if ((c === 'schedule' && !s.prefs.showSchedule) || (c === 'stale' && !s.prefs.showStale) || !trainVisible(t.train, s.filters, ctx)) continue;
        const [x, y] = px(...t.position);
        hits.push({ x, y, id: t.train.id, train: true });
        g.beginPath();
        g.arc(x, y, t.train.id === s.train ? 9 : 5, 0, 7);
        g.fillStyle = c === 'stale' ? '#808896' : (colors.get(t.train.routeId) ?? '#888');
        g.strokeStyle = c === 'schedule' ? g.fillStyle : c === 'stale' ? '#ffb020' : '#fff';
        g.lineWidth = c === 'reported' || c === 'schedule' || c === 'stale' ? 2 : 0.6;
        if (c !== 'schedule') g.fill();
        g.stroke();
      }
    };
    const timer = setInterval(draw, 200);
    const zoom = (f: number) => { view.scale = Math.max(1200, Math.min(200000, view.scale * f)); draw(); };
    const wheel = (e: WheelEvent) => zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2);
    const down = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      view.lon -= dx / (k * view.scale);
      view.lat += dy / view.scale;
      drag = { x: e.clientX, y: e.clientY, moved: true };
      draw();
    };
    const up = (e: PointerEvent) => {
      if (drag && !drag.moved) {
        const r = canvas.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        const near = hits.filter((h) => Math.hypot(h.x - x, h.y - y) < 12);
        const hit = near.find((h) => h.train) ?? near[0];
        if (hit) (hit.train ? selectTrain : selectStation)(hit.id);
      }
      drag = null;
    };
    const key = (e: KeyboardEvent) => {
      const step = 60 / view.scale;
      if (e.key === '+' || e.key === '=') zoom(1.3);
      else if (e.key === '-') zoom(1 / 1.3);
      else if (e.key === 'ArrowLeft') view.lon -= step;
      else if (e.key === 'ArrowRight') view.lon += step;
      else if (e.key === 'ArrowUp') view.lat += step;
      else if (e.key === 'ArrowDown') view.lat -= step;
      else return;
      e.preventDefault();
      draw();
    };
    canvas.addEventListener('wheel', wheel, { passive: true });
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('keydown', key);
    return () => { clearInterval(timer); canvas.removeEventListener('wheel', wheel); };
  }, []);
  return <canvas ref={ref} tabIndex={0} aria-label="2D subway map. Arrow keys pan, plus and minus zoom." className="h-full w-full touch-none" />;
}
