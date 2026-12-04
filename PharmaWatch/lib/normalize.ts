import vocabulary from '../data/symptom_synonyms.json';
import trained from '../data/models/symptom.json';

export interface SymptomMatch {
  phrase: string;
  pt: string;
  confidence: number;
}

type Model = {
  terms: string[];
  idf: number[];
  aliases: string[];
  indices: number[];
  weights: number[];
  offsets: number[];
  threshold: number;
  ngram?: [number, number];
  sublinear_tf?: boolean;
  labels?: string[];
  rows?: number[];
};
const model = trained as unknown as Model;
const synonyms: Record<string, string> = vocabulary;
const aliasPattern = Object.keys(synonyms)
  .sort((a, b) => b.length - a.length)
  .map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');
const token = '[\\p{L}\\p{N}\\p{M}]';
const exact = new RegExp(`(?<!${token})(${aliasPattern})(?!${token})`, 'giu');
const terms = new Map(model.terms.map((s, i) => [s, i]));
const [minN, maxN] = model.ngram ?? [2, 4];
const labelOf = (row: number) =>
  model.labels && model.rows
    ? model.labels[model.rows[row]]
    : synonyms[model.aliases[row]];
const negate =
  /(?:^|\s)(?:no(?: signs? of)?|never had|without|denies|did not have|didn't have|had no|nahi hua|नहीं हुआ)(?:\s+any)?\s*$/iu;
// A negation applies to coordinated findings until an affirmative or contrast clause.
const coordinatedNegation =
  /(?:^|\s)(?:no(?: signs? of)?|without|denies|denied|never had|did not have|didn.t have|had no)\s+(?:[\p{L}\p{M}-]+\s+){1,5}(?:or|and|nor)\s*$/iu;
const negateAfter = /^\s*(?:nahi(?:n)?|नहीं|absent)\b/iu;
const normalize = (s: string) =>
  s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

// Terms too general to stand in for a more specific finding in the same clause.
const GENERIC = new Set(['pain']);
// Auxiliaries, intensifiers and time words that carry no symptom meaning (English + Hinglish).
const FILLER = new Set(
  (
    'i im me my mine am is are was were be been being have has had having get got getting ' +
    'feel feels feeling felt very really so too much badly bad terrible severe since today ' +
    'yesterday morning night evening all day lot alot a an the of in on at and some little ' +
    'ho hua hui hue hota hoti raha rahi rahe hai hain tha thi the gaya gayi gaye aa aaya aayi ' +
    'aaye aata aati lag laga lagi lagta lagti bahut bohot bahot zyada jyada thoda kuch mujhe ' +
    'mera meri mere se ko ka ki ke ne bhi abhi kal subah raat din'
  ).split(' '),
);

// Spelling correction learned from the lexicon's own vocabulary.
const lexiconWords = new Map<string, number>();
for (const alias of Object.keys(synonyms))
  for (const word of alias.split(' '))
    if (/^[a-z]{3,}$/.test(word))
      lexiconWords.set(word, (lexiconWords.get(word) ?? 0) + 1);
const byLength = new Map<number, string[]>();
for (const word of lexiconWords.keys()) {
  const list = byLength.get(word.length) ?? [];
  list.push(word);
  byLength.set(word.length, list);
}
/** Optimal string alignment distance, abandoned once it exceeds `limit`. */
function editDistance(a: string, b: string, limit: number) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let best = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        v = Math.min(v, d[i - 2][j - 2] + 1);
      d[i][j] = v;
      best = Math.min(best, v);
    }
    if (best > limit) return limit + 1;
  }
  return d[a.length][b.length];
}
function correctWord(word: string): string {
  if (word.length < 4 || !/^[a-z]+$/.test(word) || lexiconWords.has(word))
    return word;
  const limit = word.length >= 7 ? 2 : 1;
  let best = word,
    bestScore = Infinity;
  for (let len = word.length - limit; len <= word.length + limit; len++)
    for (const candidate of byLength.get(len) ?? []) {
      if (candidate[0] !== word[0] && limit === 1) continue;
      const dist = editDistance(word, candidate, limit);
      if (dist > limit) continue;
      // Prefer the closest, then the most common lexicon word.
      const score = dist - (lexiconWords.get(candidate) ?? 0) / 1000;
      if (score < bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
  return best;
}
const correct = (clause: string) =>
  clause.split(' ').map(correctWord).join(' ');

function vectorize(phrase: string) {
  const counts = new Map<number, number>();
  for (const word of phrase.split(' ')) {
    const padded = Array.from(` ${word} `);
    for (let size = minN; size <= maxN; size++) {
      const n = Math.min(size, padded.length);
      for (let i = 0; i <= padded.length - n; i++) {
        const index = terms.get(padded.slice(i, i + n).join(''));
        if (index !== undefined)
          counts.set(index, (counts.get(index) ?? 0) + 1);
      }
      if (padded.length <= size) break;
    }
  }
  const values = new Map<number, number>();
  for (const [index, count] of counts)
    values.set(
      index,
      (model.sublinear_tf ? 1 + Math.log(count) : count) * model.idf[index],
    );
  return values;
}

function candidate(phrase: string): SymptomMatch | undefined {
  const values = vectorize(phrase);
  const norm = Math.sqrt([...values.values()].reduce((a, b) => a + b * b, 0));
  if (!norm) return;
  let best = -1;
  let max = 0;
  for (let row = 0; row < model.aliases.length; row++) {
    let sum = 0;
    for (let col = model.offsets[row]; col < model.offsets[row + 1]; col++) {
      sum += (values.get(model.indices[col]) ?? 0) * model.weights[col];
    }
    if (sum > max) {
      best = row;
      max = sum;
    }
  }
  const similarity = max / norm;
  if (best < 0 || similarity < model.threshold) return;
  return {
    phrase,
    pt: labelOf(best),
    confidence: Math.min(0.97, Math.round(similarity * 100) / 100),
  };
}

function exactMatches(clause: string) {
  const found: { phrase: string; pt: string }[] = [];
  for (const match of clause.matchAll(exact)) {
    const before = clause.slice(0, match.index);
    const after = clause.slice((match.index ?? 0) + match[0].length);
    if (
      negate.test(before) ||
      coordinatedNegation.test(before) ||
      negateAfter.test(after) ||
      /^\s*नहीं/u.test(after)
    )
      continue;
    found.push({ phrase: match[0], pt: synonyms[match[0]] });
  }
  return found;
}

/** Scores are string similarities for reviewer confirmation, not probabilities. */
export function extract(text: string): SymptomMatch[] {
  const results = new Map<string, SymptomMatch>();
  const keep = (hit: SymptomMatch) => {
    if ((results.get(hit.pt)?.confidence ?? 0) < hit.confidence)
      results.set(hit.pt, hit);
  };
  // Bound inference for untrusted input and isolate coordinated clauses.
  const clauses = normalize(text.slice(0, 3000)).split(
    /[,;.!?\n]|\s+(?:but|however|lekin|लेकिन)\s+/u,
  );
  for (const clause of clauses.slice(0, 30)) {
    const matches = exactMatches(clause);
    const negated = /\b(?:not|never|no|without|denies|nahi|nahin)\b|नहीं/u.test(
      clause,
    );
    // Typo correction: re-run the dictionary on a spelling-corrected clause.
    if (!matches.length && !negated) {
      const fixed = correct(clause);
      if (fixed !== clause)
        for (const m of exactMatches(fixed))
          keep({ phrase: clause.trim(), pt: m.pt, confidence: 0.9 });
      if (
        results.size &&
        [...results.values()].some((r) => r.phrase === clause.trim())
      )
        continue;
    }
    const specific = matches.filter((m) => !GENERIC.has(m.pt));
    if (specific.length || (matches.length && negated)) {
      for (const m of matches) keep({ ...m, confidence: 1 });
      continue;
    }
    if (negated && !matches.length) continue;
    // Only generic terms (e.g. "dard") matched: look for a more specific finding first.
    const base = clause
      .trim()
      .replace(
        /^(?:(?:i|felt|was|have|had|experienced|noticed|very|a|an)\s+)+/u,
        '',
      )
      .replace(/\s+after\s+.*$/u, '');
    const content = base
      .split(' ')
      .filter((w) => !FILLER.has(w))
      .join(' ');
    let hit: SymptomMatch | undefined;
    for (const phrase of new Set([base, content, correct(content)])) {
      if (
        phrase.length < 3 ||
        phrase.length > 55 ||
        phrase.split(' ').length > 7
      )
        continue;
      const h = candidate(phrase);
      if (h && (!hit || h.confidence > hit.confidence))
        hit = { ...h, phrase: base };
    }
    if (hit && !GENERIC.has(hit.pt)) {
      keep(hit);
      continue;
    }
    for (const m of matches) keep({ ...m, confidence: 1 });
    if (!matches.length && hit) keep(hit);
  }
  return [...results.values()].slice(0, 12);
}
