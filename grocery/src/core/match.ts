import type { Offer } from './types';

/** Household staples. `not` keeps look-alikes (chicken broth, rice cakes) out. */
export const STAPLES: { key: string; label: string; category: string; all: RegExp; not?: RegExp }[] = [
  { key: 'chicken breast', label: 'Chicken breast', category: 'Meat', all: /chicken.*breast|breast.*chicken/, not: /nugget|strip|soup|deli|smoked|roasted|broth|breaded|patt/ },
  { key: 'ground beef', label: 'Ground beef', category: 'Meat', all: /ground (beef|chuck|round|sirloin)/, not: /patt|burger/ },
  { key: 'eggs', label: 'Eggs', category: 'Dairy & eggs', all: /\beggs\b/, not: /noodle|roll|plant|substitute|chocolate|candy|salad|liquid|better'?n|whites/ },
  { key: 'milk', label: 'Milk', category: 'Dairy & eggs', all: /\bmilk\b/, not: /chocolate|almond|oat|soy|coconut|evaporated|condensed|powder|shake|butter|bone|biscuit/ },
  { key: 'rice', label: 'Rice', category: 'Pantry', all: /\brice\b/, not: /cake|pudding|krisp|milk|vinegar|noodle|cereal|a-roni|\bmix\b/ },
  { key: 'bread', label: 'Bread', category: 'Bakery', all: /\bbread\b/, not: /crumb|stick|pudding|gingerbread|shortbread/ },
  { key: 'salmon', label: 'Salmon', category: 'Seafood', all: /\bsalmon\b/, not: /cat food|burger|dip|smoked|grilled|nova/ },
  { key: 'yogurt', label: 'Yogurt', category: 'Dairy & eggs', all: /\byogh?urt\b/, not: /pretzel|raisin|bars?\b/ },
  { key: 'bananas', label: 'Bananas', category: 'Produce', all: /\bbananas?\b/, not: /bread|chip|yogurt|pudding|cooking|plantain/ },
  { key: 'apples', label: 'Apples', category: 'Produce', all: /\bapples\b|\bapple\b(?=.*(gala|fuji|lb))/, not: /juice|sauce|pie|cider|pine/ },
  { key: 'oranges', label: 'Oranges', category: 'Produce', all: /\boranges\b/, not: /juice|soda/ },
  { key: 'butter', label: 'Butter', category: 'Dairy & eggs', all: /\bbutter\b/, not: /peanut|almond|cookie|cocoa|body|croissant|lettuce|salad/ },
  { key: 'cheese', label: 'Cheese', category: 'Dairy & eggs', all: /\bcheese\b/, not: /cake|mac|cracker|puff|dip/ },
  { key: 'pasta', label: 'Pasta', category: 'Pantry', all: /\b(pasta|spaghetti|penne|rigatoni|linguine)\b/, not: /sauce/ },
  { key: 'cereal', label: 'Cereal', category: 'Pantry', all: /\bcereal\b/, not: /bar\b/ },
  { key: 'snacks', label: 'Snacks', category: 'Snacks', all: /\b(snacks?|chips|crackers|cookies|pretzels|popcorn)\b/ },
  { key: 'juice', label: 'Juice', category: 'Beverages', all: /\bjuice\b/ },
  { key: 'potatoes', label: 'Potatoes', category: 'Produce', all: /\bpotato(es)?\b/, not: /chip|salad|frozen|fries|roll|instant|mashed|rings|yams/ },
  { key: 'onions', label: 'Onions', category: 'Produce', all: /\bonions?\b/, not: /ring|soup|powder/ },
  { key: 'tomatoes', label: 'Tomatoes', category: 'Produce', all: /\btomato(es)?\b/, not: /sauce|paste|soup|can|ketchup/ },
];

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9%\- ]+/g, ' ').replace(/\s+/g, ' ').trim();

export const stapleFor = (text: string) =>
  STAPLES.find((s) => { const t = norm(text); return s.all.test(t) && !s.not?.test(t); }) ?? null;

/** Does an offer satisfy a shopping-list line? */
export function matches(query: string, o: Offer): boolean {
  const q = norm(query);
  if (!q) return false;
  const staple = STAPLES.find((s) => s.key === q);
  const title = norm(`${o.brand ?? ''} ${o.title}`);
  if (staple) return staple.all.test(title) && !staple.not?.test(title);
  // free text: every word must appear (singular/plural tolerant)
  return q.split(' ').every((w) => new RegExp(`\\b${w.replace(/(es|s)$/, '')}(es|s)?\\b`).test(title));
}

export type MatchLevel = 'exact' | 'different size' | 'other brand' | 'comparable';

export function matchLevel(a: Offer, b: Offer): MatchLevel | null {
  const sa = stapleFor(a.title);
  const words = (o: Offer) => norm(o.title).split(' ').filter((w) => w !== norm(o.brand ?? '') && !/^\d/.test(w)).sort().join(' ');
  const sameWords = words(a) === words(b);
  if (!sameWords && (!sa || stapleFor(b.title)?.key !== sa.key)) return null;
  const sameBrand = !!a.brand && !!b.brand && norm(a.brand) === norm(b.brand);
  if (sameBrand && sameWords) {
    return a.size?.amount === b.size?.amount && a.size?.unit === b.size?.unit && a.size ? 'exact' : 'different size';
  }
  if (sameWords && a.brand && b.brand) return 'other brand';
  return 'comparable';
}
