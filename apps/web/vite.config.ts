import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = process.env.NTL_API ?? 'http://localhost:8787';
const proxy = { '/api': api, '/basemap': api };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy },
  preview: { proxy },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1500 },
});
