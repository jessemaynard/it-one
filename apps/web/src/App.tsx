import { useEffect } from 'react';
import { app, connect } from './lib/app.ts';
import { connectBus } from './lib/commute.ts';
import { MapView } from './map/MapView.tsx';
import { Shell } from './ui/Shell.tsx';

export function App() {
  const theme = app.use((s) => s.prefs.theme);
  useEffect(connect, []);
  useEffect(connectBus, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'dark' ? '#0e0f13' : '#f2f2f7');
  }, [theme]);
  return (
    <main className="relative h-full w-full">
      <MapView />
      <Shell />
    </main>
  );
}
