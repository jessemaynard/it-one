/** Turns recognised text into suggestions a person confirms. It never creates a deal by itself. */
export interface Suggestion { phrases: string[]; prices: { label: string; price: number; qty: number }[] }

export function suggest(lines: string[]): Suggestion {
  const phrases = new Map<string, string>();
  const prices = new Map<string, Suggestion['prices'][number]>();
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim();
    // only complete prices; OCR often drops digits from large stylised ones
    for (const m of line.matchAll(/(?:(\d{1,2})\s*\/\s*\$\s?(\d{1,3}(?:\.\d{2})?))|\$\s?(\d{1,3}\.\d{2})/g)) {
      const qty = m[1] ? Number(m[1]) : 1;
      const price = Number(m[2] ?? m[3]);
      const label = qty > 1 ? `${qty}/$${price}` : `$${price.toFixed(2)}`;
      if (price > 0) prices.set(label, { label, price, qty });
    }
    const words = line.replace(/[^A-Za-z0-9'’&%. -]/g, ' ').replace(/\s+/g, ' ').trim();
    if (/[A-Za-z]{3}/.test(words) && words.length >= 4 && words.length <= 60) phrases.set(words.toLowerCase(), words);
  }
  return { phrases: [...phrases.values()], prices: [...prices.values()] };
}
