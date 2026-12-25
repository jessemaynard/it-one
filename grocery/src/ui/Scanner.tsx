import { useState } from 'react';
import { suggest, type Suggestion } from '../core/scan';
import type { Upload } from './state';

export interface Draft { title?: string; price?: number; qty?: number; source?: string; n: number }

/** Reads an uploaded circular page and offers its text as taps that fill the deal form. */
export function Scanner({ file, onPick }: { file: Upload; onPick: (d: Omit<Draft, 'n'>) => void }) {
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [found, setFound] = useState<Suggestion | null>(null);
  const [find, setFind] = useState('');

  const read = async (n: number) => {
    setBusy(true);
    setMsg('');
    setFound(null);
    try {
      const { readPage } = await import('./readFile');
      const r = await readPage(file.blob, file.type, n);
      setPage(n);
      setPages(r.pages);
      setFound(suggest(r.lines));
      setMsg(r.method === 'OCR'
        ? 'Read by character recognition, which often misreads prices. Check against the page.'
        : 'Read from the PDF’s own text. Check prices against the page.');
    } catch {
      setMsg('Could not read this file.');
    } finally {
      setBusy(false);
    }
  };
  const source = `${file.name}, page ${page}`;
  return (
    <div>
      <div className="row">
        <button onClick={() => read(page)} disabled={busy}>{busy ? 'Reading… this can take a minute' : 'Read text'}</button>
        {pages > 1 && (
          <label className="f">Page
            <select value={page} disabled={busy} onChange={(e) => read(Number(e.target.value))}>
              {Array.from({ length: pages }, (_, i) => <option key={i} value={i + 1}>{i + 1} of {pages}</option>)}
            </select>
          </label>
        )}
      </div>
      {msg && <p className="mute" role="status">{msg}</p>}
      {found && (
        <>
          {found.prices.length > 0 && (
            <div className="chips">{found.prices.map((p) => <button key={p.label} onClick={() => onPick({ price: p.price, qty: p.qty, source })}>{p.label}</button>)}</div>
          )}
          <input placeholder="Filter the text found" aria-label="Filter the text found" value={find} onChange={(e) => setFind(e.target.value)} />
          <div className="chips">
            {found.phrases.filter((p) => p.toLowerCase().includes(find.toLowerCase())).map((p) => <button key={p} onClick={() => onPick({ title: p, source })}>{p}</button>)}
          </div>
        </>
      )}
    </div>
  );
}
