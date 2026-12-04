// End-to-end evaluation of the runtime symptom extractor on the independent
// patient-phrase benchmark. Usage: npx tsx scripts/eval-normalizer.ts [--json]
import fs from 'node:fs';
import { extract } from '../lib/normalize';

const bench = JSON.parse(
  fs.readFileSync('data/eval/patient_phrases.json', 'utf8'),
);
const lexicon: Record<string, string> = JSON.parse(
  fs.readFileSync(
    process.env.PW_EVAL_LEXICON || 'data/symptom_synonyms.json',
    'utf8',
  ),
);
const norm = (s: string) =>
  s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const items: [string, string][] = bench.items.filter(
  ([q]: [string]) => !(norm(q) in lexicon),
);
let top1 = 0,
  any = 0,
  exact = 0,
  abstain = 0;
const misses: string[] = [];
for (const [q, pt] of items) {
  const out = extract(q);
  if (!out.length) abstain++;
  if (out[0]?.pt === pt) top1++;
  if (out.some((x) => x.pt === pt)) any++;
  else
    misses.push(`${q} → ${out.map((x) => x.pt).join('|') || '∅'} (want ${pt})`);
  if (out.length === 1 && out[0].pt === pt) exact++;
}
const n = items.length;
const result = {
  n,
  top1: top1 / n,
  recall: any / n,
  exact_set: exact / n,
  abstain: abstain / n,
};
if (process.argv.includes('--write')) {
  // Record the result next to the model metrics shown on /models.
  const file = 'data/models/symptom_metrics.json';
  const metrics = JSON.parse(fs.readFileSync(file, 'utf8'));
  metrics.end_to_end = {
    ...result,
    // Measured with the v1.0 extractor, lexicon and index on the same items.
    v1_0_top1: 0.6842,
    benchmark: 'data/eval/patient_phrases.json',
    description:
      'Full runtime extractor (dictionary, spelling correction, retrieval, negation) on free-text phrases written independently of the lexicon; exact lexicon aliases excluded.',
  };
  fs.writeFileSync(file, JSON.stringify(metrics, null, 2) + '\n');
}
if (process.argv.includes('--json') || process.argv.includes('--write'))
  console.log(JSON.stringify(result));
else {
  console.log(result);
  console.log(misses.join('\n'));
}
