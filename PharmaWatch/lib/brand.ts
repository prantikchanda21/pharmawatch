export type BrandEntry = {
  brand: string;
  generics: string[];
  country: string;
  strength?: string;
};
export const brandKey = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

function trigrams(value: string): Set<string> {
  const text = `  ${brandKey(value)} `;
  return new Set(
    Array.from({ length: Math.max(0, text.length - 2) }, (_, i) =>
      text.slice(i, i + 3),
    ),
  );
}

/** Country must be chosen before a formulation can be selected. */
export function rankBrands(query: string, country: string, rows: BrandEntry[]) {
  const key = brandKey(query);
  if (!key) return [];
  const tokens = trigrams(key);
  return rows
    .filter((row) => row.country.toUpperCase() === country.toUpperCase())
    .map((row) => {
      const target = brandKey(row.brand);
      const grams = trigrams(target);
      const overlap = [...tokens].filter((t) => grams.has(t)).length;
      const base = target.split(/[0-9]/, 1)[0];
      const whole = (2 * overlap) / (grams.size + tokens.size);
      const rootGrams = trigrams(base);
      const rootOverlap = [...tokens].filter((t) => rootGrams.has(t)).length;
      const root = (2 * rootOverlap) / (tokens.size + rootGrams.size);
      const confidence =
        target === key
          ? 1
          : target.startsWith(key)
            ? 0.94
            : Math.max(whole, root * 0.95);
      return {
        ...row,
        confidence,
        match_type:
          confidence === 1 ? 'exact' : confidence === 0.94 ? 'prefix' : 'fuzzy',
      };
    })
    .filter((row) => row.confidence >= 0.25)
    .sort(
      (a, b) => b.confidence - a.confidence || a.brand.localeCompare(b.brand),
    )
    .slice(0, 12);
}
