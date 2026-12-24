import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so the build also works under a sub-path (e.g. GitHub Pages).
export default defineConfig({ base: './', plugins: [react()], test: { include: ['test/**/*.test.ts'] } } as any);
