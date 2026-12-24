import type { Household } from './types';
import { STAPLES } from './match';

export interface Parsed { items: string[]; household: Partial<Household> }

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const num = (s: string) => WORDS[s] ?? Number(s);

/** Rule-based reading of a plain-English description. No text leaves the device. */
export function parsePreferences(text: string): Parsed {
  const t = text.toLowerCase();
  const household: Partial<Household> = {};
  const avoid: string[] = [];
  const rest = t.replace(/(?:allerg(?:ic|y) to|\bno(?!\s+more\b)|avoid|don't (?:buy|eat|like))\s+([a-z ]+?)(?=[.,;]|$| and )/g, (_, x) => { avoid.push(x.trim()); return ' '; });
  if (avoid.length) household.avoid = avoid;

  const stops = t.match(/(?:no more than|at most|max(?:imum)? of|up to)\s+(\w+)\s+(?:stores?|stops?)/);
  if (stops) { const n = num(stops[1]); if (n >= 1) household.maxStops = Math.min(3, n) as 1 | 2 | 3; }
  const size = t.match(/(?:family|household) of (\w+)/);
  if (size && num(size[1])) household.size = num(size[1]);
  const budget = t.match(/budget[^$\d]{0,30}\$?(\d+)|\$(\d+)\s*(?:a|per)\s*week/);
  if (budget) household.weeklyBudget = Number(budget[1] ?? budget[2]);

  const items = STAPLES.filter((s) => {
    const stem = s.key.replace(/s$/, '').replace(/e$/, 'e?');
    return new RegExp(`\\b${stem}(e?s)?\\b`).test(rest);
  }).map((s) => s.key);
  if (/\bfruit\b/.test(rest)) for (const f of ['bananas', 'apples', 'oranges']) if (!items.includes(f)) items.push(f);
  return { items, household };
}
