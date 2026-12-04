/**
 * Live label coverage. For any ingredient, fetch the current US prescribing
 * information from openFDA (drug/label), find adverse-event terms in its
 * reaction and warning sections, and store them as `known_effects` (source
 * 'label') with a DailyMed link. Signals for those pairs stop being flagged as
 * "possible new". Results are cached per ingredient; every failure is soft.
 */
import { z } from 'zod';
import type { Sql } from 'postgres';
import { sql as defaultSql } from './db';
import synonyms from '@/data/symptom_synonyms.json';

const FRESH_DAYS = 30;
const RETRY_NOT_FOUND_DAYS = 7;
const RETRY_ERROR_MINUTES = 30;

// INN (India/UK) → USAN names used on US labels.
const US_NAME: Record<string, string> = {
  paracetamol: 'acetaminophen',
  salbutamol: 'albuterol',
  glibenclamide: 'glyburide',
  adrenaline: 'epinephrine',
  noradrenaline: 'norepinephrine',
  frusemide: 'furosemide',
  lignocaine: 'lidocaine',
  rifampicin: 'rifampin',
  levosalbutamol: 'levalbuterol',
  thyroxine: 'levothyroxine',
};
// Sections that describe effects of the medicine (not contraindications).
const SECTIONS = [
  'boxed_warning',
  'adverse_reactions',
  'warnings_and_cautions',
  'warnings',
  'precautions',
  'stop_use',
] as const;
const SECTION_LABEL: Record<string, string> = {
  boxed_warning: 'Boxed warning',
  adverse_reactions: 'Adverse reactions',
  warnings_and_cautions: 'Warnings and precautions',
  warnings: 'Warnings',
  precautions: 'Precautions',
  stop_use: 'Stop use and ask a doctor',
};
// Too general to count as a labelled effect on its own.
const SKIP_TERMS = new Set(['pain']);

const labelResult = z
  .object({
    set_id: z.string().optional(),
    openfda: z
      .object({
        generic_name: z.array(z.string()).optional(),
        brand_name: z.array(z.string()).optional(),
      })
      .partial()
      .optional(),
  })
  .passthrough();
const labelResponse = z.object({ results: z.array(labelResult) });
type Label = z.infer<typeof labelResult> & Record<string, unknown>;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** British → US spelling variants (diarrhoea → diarrhea, oedema → edema …). */
function spellings(term: string) {
  const out = new Set([term]);
  out.add(term.replace(/oe/g, 'e').replace(/ae/g, 'e'));
  return [...out];
}

function sectionText(label: Label, key: string): string {
  const value = label[key];
  return Array.isArray(value)
    ? value.join(' ')
    : typeof value === 'string'
      ? value
      : '';
}

/** Pick the most informative single-ingredient label for the ingredient. */
export function chooseLabel(
  results: Label[],
  ingredient: string,
): Label | undefined {
  const name = ingredient.toLowerCase();
  const scored = results
    .map((label) => {
      const generic = (label.openfda?.generic_name ?? [])
        .join(' ')
        .toLowerCase();
      const single = generic.includes(name) && !/ and |,|\//.test(generic);
      const length = SECTIONS.reduce(
        (n, k) => n + sectionText(label, k).length,
        0,
      );
      return {
        label,
        score: (single ? 1e7 : 0) + (generic.includes(name) ? 1e6 : 0) + length,
      };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored[0]?.label;
}

/** Terms (symptom id → section) mentioned in a label. */
export function matchLabel(
  label: Label,
  terms: { id: string; aliases: string[] }[],
): Map<string, string> {
  const found = new Map<string, string>();
  for (const section of SECTIONS) {
    const text = sectionText(label, section).toLowerCase();
    if (!text) continue;
    for (const term of terms) {
      if (found.has(term.id)) continue;
      const pattern = term.aliases.map(escape).join('|');
      if (new RegExp(`(?<![a-z])(?:${pattern})(?![a-z])`, 'i').test(text))
        found.set(term.id, section);
    }
  }
  return found;
}

async function termList(sql: Sql) {
  const rows = await sql<
    { id: string; meddra_pt: string }[]
  >`select id,meddra_pt from symptoms`;
  const byPt = new Map<string, Set<string>>();
  for (const r of rows) {
    if (SKIP_TERMS.has(r.id)) continue;
    byPt.set(r.id, new Set(spellings(r.meddra_pt.toLowerCase())));
  }
  // English lexicon aliases (Latin script, 4+ letters) widen recall: "hives", "nosebleed" …
  for (const [alias, pt] of Object.entries(
    synonyms as Record<string, string>,
  )) {
    const set = byPt.get(pt);
    if (set && /^[a-z][a-z' -]{3,}$/.test(alias))
      for (const s of spellings(alias)) set.add(s);
  }
  return [...byPt].map(([id, aliases]) => ({ id, aliases: [...aliases] }));
}

async function fetchLabels(ingredient: string): Promise<Label[] | null> {
  const url = new URL('https://api.fda.gov/drug/label.json');
  url.searchParams.set('search', `openfda.generic_name:"${ingredient}"`);
  url.searchParams.set('limit', '10');
  if (process.env.OPENFDA_API_KEY)
    url.searchParams.set('api_key', process.env.OPENFDA_API_KEY);
  const res = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(6000),
  });
  if (res.status === 404) return [];
  if (!res.ok) return null;
  const parsed = labelResponse.safeParse(await res.json());
  return parsed.success ? (parsed.data.results as Label[]) : null;
}

export type LabelStatus = {
  drug_id: string;
  status: string;
  matched: number;
  cached: boolean;
};

/** Make sure one ingredient's label has been checked recently. */
export async function ensureLabel(
  drugId: string,
  { force = false, sql = defaultSql }: { force?: boolean; sql?: Sql } = {},
): Promise<LabelStatus> {
  const [cache] =
    await sql`select status,matched,fetched_at from label_cache where drug_id=${drugId}`;
  if (cache && !force) {
    const age = (Date.now() - new Date(cache.fetched_at).getTime()) / 60000;
    const limit =
      cache.status === 'found'
        ? FRESH_DAYS * 1440
        : cache.status === 'not_found'
          ? RETRY_NOT_FOUND_DAYS * 1440
          : RETRY_ERROR_MINUTES;
    if (age < limit)
      return {
        drug_id: drugId,
        status: cache.status,
        matched: cache.matched,
        cached: true,
      };
  }
  const [drug] =
    await sql`select id,generic_name from drugs where id=${drugId}`;
  if (!drug)
    return { drug_id: drugId, status: 'not_found', matched: 0, cached: false };
  const ingredient =
    US_NAME[drug.generic_name.toLowerCase()] ?? drug.generic_name;
  let status: 'found' | 'not_found' | 'error' = 'error';
  let matched = 0;
  let setId: string | null = null;
  let title: string | null = null;
  try {
    const results = await fetchLabels(ingredient);
    const label = results ? chooseLabel(results, ingredient) : undefined;
    if (results && !label) status = 'not_found';
    if (label) {
      status = 'found';
      setId = label.set_id ?? null;
      title = label.openfda?.brand_name?.[0] ?? null;
      const url = setId
        ? `https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=${setId}`
        : `https://api.fda.gov/drug/label.json?search=openfda.generic_name:"${ingredient}"`;
      const hits = matchLabel(label, await termList(sql));
      matched = hits.size;
      if (hits.size) {
        const rows = [...hits].map(([symptom_id, section]) => ({
          drug_id: drug.id,
          symptom_id,
          source: 'label',
          label_section: SECTION_LABEL[section] ?? section,
          url,
        }));
        await sql.begin(async (tx) => {
          await tx`insert into known_effects ${tx(rows, 'drug_id', 'symptom_id', 'source', 'label_section', 'url')}
            on conflict (drug_id,symptom_id,source) do nothing`;
          await tx`update signals set novelty='known_on_label',last_updated=now()
            where drug_id=${drug.id} and novelty='unlabelled' and symptom_id in ${tx([...hits.keys()])}`;
          await tx`update report_symptoms rs set is_known_for_drug=true from reports r
            where rs.report_id=r.id and r.drug_id=${drug.id} and rs.symptom_id in ${tx([...hits.keys()])}
            and not rs.is_known_for_drug`;
        });
      }
    }
  } catch (error) {
    console.error(
      'Label lookup failed:',
      drug.id,
      error instanceof Error ? error.name : error,
    );
    status = 'error';
  }
  await sql`insert into label_cache(drug_id,status,set_id,title,matched,fetched_at)
    values(${drug.id},${status},${setId},${title},${matched},now())
    on conflict(drug_id) do update set status=excluded.status,set_id=excluded.set_id,
    title=excluded.title,matched=excluded.matched,fetched_at=now()`;
  return { drug_id: drug.id, status, matched, cached: false };
}

/** Check several ingredients, but never hold a request longer than `budgetMs`. */
export async function ensureLabels(drugIds: string[], budgetMs = 4500) {
  const work = Promise.allSettled(
    [...new Set(drugIds)].map((id) => ensureLabel(id)),
  );
  await Promise.race([work, new Promise((r) => setTimeout(r, budgetMs))]);
}
