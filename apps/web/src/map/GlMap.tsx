import { useEffect, useRef } from 'react';
import { createEngine } from './engine.ts';

export default function GlMap() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => createEngine(ref.current!).dispose, []);
  return <div ref={ref} style={{ position: 'absolute', inset: 0 }} />;
}
