import { useEffect } from 'react';
import { app, connect } from './lib/app.ts';
import { MapView } from './map/MapView.tsx';
import { Shell } from './ui/Shell.tsx';

export function App() {
  const theme = app.use((s) => s.prefs.theme);
  useEffect(connect, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'dark' ? '#0b0f17' : '#e9edf3');
  }, [theme]);
  return (
    <main className="relative h-full w-full">
      <MapView />
      <Shell />
    </main>
  );
}
