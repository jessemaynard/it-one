// Copies the on-device OCR engine and English data into public/ so the app needs no third-party server.
import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('public/ocr', { recursive: true });
const files = [
  'tesseract.js/dist/worker.min.js',
  ...['lstm', 'simd-lstm', 'relaxedsimd-lstm'].map((v) => `tesseract.js-core/tesseract-core-${v}.wasm.js`),
  '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
];
for (const f of files) copyFileSync(`node_modules/${f}`, `public/ocr/${f.split('/').at(-1)}`);
