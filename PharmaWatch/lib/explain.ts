import { unstable_cache } from 'next/cache';
import { z } from 'zod';
import { completeJSON, llmProvider } from '@/lib/llm';
type Facts = {
  name: string;
  pt: string;
  a: number;
  b: number;
  c: number;
  d: number;
  novelty: string;
  prr: number;
};
/**
 * The model can choose phrasing and order only by ID. All factual text and
 * numbers are rendered locally from frozen evidence. No patient data is sent.
 */
export const explainSignal = unstable_cache(
  async (f: Facts, fallback: string) => {
    if (!llmProvider()) return fallback;
    const sentences = [
      [
        `${f.a} of ${f.a + f.b} local reports for ${f.name} mention ${f.pt}.`,
        `Among ${f.a + f.b} local reports for ${f.name}, ${f.a} describe ${f.pt}.`,
      ],
      [
        `The same drug's FAERS reference has ${f.c} mentions in ${f.c + f.d} reports.`,
        `In the reference, ${f.c} out of ${f.c + f.d} reports for this drug include the symptom.`,
      ],
      [
        f.novelty === 'unlabelled'
          ? 'The source records loaded here contain no matching label or SIDER term.'
          : 'The source records loaded here list this symptom.',
        f.novelty === 'unlabelled'
          ? 'A reviewer can check labels beyond the current reference snapshot.'
          : 'A reviewer can inspect the matching source record below.',
      ],
    ];
    const result = await completeJSON({
      system:
        'Choose the clearest patient-facing wording from each pair of verified sentences. ' +
        'Reply with JSON {"choices": [i, j, k]} where each index is 0 or 1, one per pair.',
      user: JSON.stringify(sentences),
      maxTokens: 80,
      timeoutMs: 6000,
    });
    const bit = z.union([z.literal(0), z.literal(1)]);
    const parsed = z
      .union([
        z.object({ choices: z.tuple([bit, bit, bit]) }),
        z.tuple([bit, bit, bit]).transform((choices) => ({ choices })),
      ])
      .safeParse(result);
    if (!parsed.success) return fallback;
    return (
      parsed.data.choices.map((j, i) => sentences[i][j]).join(' ') +
      ' Reporting differences can arise from case mix or reporting bias and require clinical review.'
    );
  },
  ['safe-explanation-v2'],
  { revalidate: 86400 },
);
