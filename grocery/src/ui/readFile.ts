// Loaded only when the user asks to read a circular. Everything runs on the device.
import * as pdfjs from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { createWorker } from 'tesseract.js';

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker;

async function ocr(image: Blob | HTMLCanvasElement): Promise<string[]> {
  const base = new URL('./ocr', document.baseURI).href;
  const worker = await createWorker('eng', 1, { workerPath: `${base}/worker.min.js`, corePath: base, langPath: base });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: '11' as never }); // sparse text
    const { data } = await worker.recognize(image);
    return data.text.split('\n');
  } finally {
    await worker.terminate();
  }
}

/** Reads one page: a PDF's own text when it has any, otherwise character recognition. */
export async function readPage(file: Blob, type: string, page: number): Promise<{ lines: string[]; pages: number; method: 'PDF text' | 'OCR' }> {
  if (type !== 'application/pdf') return { lines: await ocr(file), pages: 1, method: 'OCR' };
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
  const doc = await task.promise;
  try {
    const p = await doc.getPage(page);
    const lines: string[] = [];
    let line = '';
    for (const item of (await p.getTextContent()).items) {
      if (!('str' in item)) continue;
      line += `${item.str} `;
      if (item.hasEOL) {
        lines.push(line);
        line = '';
      }
    }
    lines.push(line);
    if (lines.join('').replace(/\s/g, '').length > 80) return { lines, pages: doc.numPages, method: 'PDF text' };
    const viewport = p.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await p.render({ canvas, viewport }).promise;
    return { lines: await ocr(canvas), pages: doc.numPages, method: 'OCR' };
  } finally {
    await task.destroy();
  }
}
