import { extract } from '@/lib/normalize';
import synonyms from '@/data/symptom_synonyms.json';
import { z } from 'zod';
import { completeJSON, llmProvider } from '@/lib/llm';
export function scrub(value: string) {
  return value
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, ' ')
    .replace(/(?:\+?\d[\s().-]*){7,}/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(
      /\b(?:my name is|i am named|my address is|i live at)\s+[^.!?\n]*/gi,
      ' ',
    )
    .trim();
}
export async function hybridExtract(input: string) {
  const safe = scrub(input);
  const items = extract(safe);
  if (
    items.length ||
    !llmProvider() ||
    !safe ||
    /\b(no|not|never|without|denies|nahi|nahin)\b|नहीं/i.test(safe)
  )
    return items;
  // Only send vocabulary-like tokens; drop proper nouns, numbers, and arbitrary unknown words.
  const allowed = new Set(
    Object.keys(synonyms).flatMap((v) => v.toLowerCase().split(/\s+/)),
  );
  const words = safe
    .toLowerCase()
    .split(/[^\p{L}\p{M}]+/u)
    .filter((v) => allowed.has(v));
  if (!words.length) return [];
  const pts = [...new Set(Object.values(synonyms))];
  const result = await completeJSON({
    system:
      'You map patient-reported words to adverse-event terms. Select only symptoms explicitly mentioned. ' +
      'Reply with JSON {"terms": [...]} using exact allowed terms only; use an empty array if uncertain. Allowed terms: ' +
      pts.join(', '),
    user: JSON.stringify(words),
    maxTokens: 200,
    timeoutMs: 8000,
  });
  const parsed = z
    .union([
      z.object({ terms: z.array(z.string()).max(8) }),
      z
        .array(z.string())
        .max(8)
        .transform((terms) => ({ terms })),
    ])
    .safeParse(result);
  if (!parsed.success) return [];
  return [...new Set(parsed.data.terms.map((x) => x.trim().toLowerCase()))]
    .filter((x) => pts.includes(x))
    .map((pt) => ({ pt, phrase: pt, confidence: 0.55 }));
}
