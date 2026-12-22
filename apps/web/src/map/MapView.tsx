import { lazy, Suspense } from 'react';
import { webgl2 } from '../lib/app.ts';

const GlMap = lazy(() => import('./GlMap.tsx'));
const CanvasMap = lazy(() => import('./CanvasMap.tsx'));

export function MapView() {
  return (
    <div className="absolute inset-0" role="region" aria-label="Subway map">
      <Suspense fallback={<div className="grid h-full place-items-center text-dim">Loading map…</div>}>
        {webgl2 ? <GlMap /> : <CanvasMap />}
      </Suspense>
    </div>
  );
}
