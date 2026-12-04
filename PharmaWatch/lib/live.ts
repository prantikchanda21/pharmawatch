import { z } from 'zod';
import { HttpError } from './security';
const aggregate = z.object({
  results: z.array(
    z.object({ term: z.string(), count: z.number().int().nonnegative() }),
  ),
  meta: z.object({ last_updated: z.string().optional() }).optional(),
});
export async function liveFDA(name: string) {
  const generic = name.toLowerCase() === 'paracetamol' ? 'acetaminophen' : name;
  const clean = z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-zA-Z0-9 ,+()./-]+$/)
    .parse(generic);
  const url = new URL('https://api.fda.gov/drug/event.json');
  url.searchParams.set(
    'search',
    `patient.drug.openfda.generic_name.exact:"${clean.toUpperCase()}"`,
  );
  url.searchParams.set('count', 'patient.reaction.reactionmeddrapt.exact');
  url.searchParams.set('limit', '25');
  const source = url.toString();
  if (process.env.OPENFDA_API_KEY)
    url.searchParams.set('api_key', process.env.OPENFDA_API_KEY);
  for (let i = 0; i < 3; i++) {
    const res = await fetch(url, {
      next: { revalidate: 21600 },
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
    if (res?.status === 404) return { results: [], source, as_of: null };
    if (res?.ok) {
      const data = aggregate.safeParse(await res.json());
      if (data.success)
        return {
          results: data.data.results,
          source,
          as_of: data.data.meta?.last_updated ?? null,
        };
      throw new HttpError(
        502,
        'openFDA returned an unrecognised count response.',
      );
    }
    if (!res || res.status === 429 || res.status >= 500) {
      if (i < 2)
        await new Promise((resolve) => setTimeout(resolve, 300 * 2 ** i));
      continue;
    }
    throw new HttpError(502, 'openFDA rejected the query.');
  }
  throw new HttpError(
    503,
    'Live FAERS counts are temporarily unavailable. The saved reference remains available.',
  );
}
