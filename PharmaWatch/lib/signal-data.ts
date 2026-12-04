import { z } from 'zod';
import { sql } from './db';
import {
  cohortSchema,
  filtersSchema,
  flagged,
  interactions,
  reportFilter,
} from './analytics';

const short = z.string().trim().min(1).max(180).optional();
export const statusSchema = z.enum([
  'new',
  'under_review',
  'confirmed',
  'dismissed',
]);
export const signalQuery = z.object({
  drug: short,
  symptom: short,
  scope: z.enum(['global', 'age_group', 'region', 'sex']).optional(),
  scope_type: z.enum(['global', 'age_group', 'region', 'sex']).optional(),
  scope_value: short,
  novelty: z.enum(['known_on_label', 'known_sider', 'unlabelled']).optional(),
  status: statusSchema.optional(),
  min_score: z.coerce.number().min(0).max(1e9).optional(),
  sort: z
    .enum(['emerging', 'prr', 'ror', 'n_reports', 'ic025', 'last_updated'])
    .default('emerging'),
  limit: z.coerce.number().int().min(1).max(200).default(40),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  simulated: cohortSchema,
  state: short,
  sex: short,
  age_group: short,
  atc_class: short,
  soc: short,
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  flagged: z.enum(['true', 'false', 'all']).default('true'),
  // pair: one row per drug–symptom pair (overall view preferred), with its strata.
  group: z.enum(['pair', 'none']).default('none'),
});
export type SignalQuery = z.infer<typeof signalQuery>;
export async function signalList(f: SignalQuery, exporting = false) {
  const scope = f.scope_type ?? f.scope;
  const filter = sql`coalesce((s.evidence_json->>'archived')::boolean,false)=false and s.cohort=${f.simulated}
   ${f.flagged === 'all' ? sql`` : f.flagged === 'true' ? sql`and ${flagged}` : sql`and not ${flagged}`}
   ${f.drug ? sql`and (d.id=${f.drug} or lower(d.generic_name)=lower(${f.drug}))` : sql``}
   ${f.symptom ? sql`and lower(y.meddra_pt)=lower(${f.symptom})` : sql``}
   ${scope ? sql`and s.scope_type=${scope}` : sql``} ${f.scope_value ? sql`and s.scope_value=${f.scope_value}` : sql``}
   ${f.min_score !== undefined ? sql`and s.prr>=${f.min_score}` : sql``}
   ${f.novelty ? sql`and s.novelty=${f.novelty}` : sql``}
   ${f.status ? sql`and s.status=${f.status}` : sql`and s.status<>'dismissed'`}
   ${f.state ? sql`and s.scope_type='region' and s.scope_value=${f.state}` : sql``}
   ${f.age_group ? sql`and s.scope_type='age_group' and s.scope_value=${f.age_group}` : sql``}
   ${f.sex ? sql`and s.scope_type='sex' and lower(s.scope_value)=lower(${f.sex})` : sql``}
   ${f.atc_class ? sql`and d.atc_class=${f.atc_class}` : sql``} ${f.soc ? sql`and y.soc=${f.soc}` : sql``}
   ${f.from ? sql`and s.last_updated >= ${f.from}::date` : sql``} ${f.to ? sql`and s.first_seen<${f.to}::date+interval '1 day'` : sql``}`;
  const order =
    f.sort === 'emerging'
      ? sql`coalesce((s.evidence_json->>'emerging')::boolean,false) desc,
    s.anomaly_score desc nulls last,s.prr_lower desc nulls last`
      : sql`${sql('s.' + f.sort)} desc nulls last`;
  const limit = exporting ? 5000 : f.limit,
    offset = exporting ? 0 : (f.page - 1) * f.limit;
  const [items, [n]] =
    f.group === 'pair' && !exporting
      ? await Promise.all([
          sql`with base as (
            select s.*,d.generic_name,y.meddra_pt from signals s join drugs d on d.id=s.drug_id join symptoms y on y.id=s.symptom_id where ${filter}
          ), ranked as (
            select base.*,count(*) over w::int strata,array_agg(base.id) over w stratum_ids,
              row_number() over (partition by base.drug_id,base.symptom_id
                order by (base.scope_type='global') desc,base.prr_lower desc nulls last,base.id) rn
            from base window w as (partition by base.drug_id,base.symptom_id
              rows between unbounded preceding and unbounded following)
          ) select * from ranked s where rn=1 order by ${order},s.id limit ${limit} offset ${offset}`,
          sql`select count(*)::int total from (select distinct s.drug_id,s.symptom_id from signals s
            join drugs d on d.id=s.drug_id join symptoms y on y.id=s.symptom_id where ${filter}) pairs`,
        ])
      : await Promise.all([
          sql`select s.*,d.generic_name,y.meddra_pt from signals s join drugs d on d.id=s.drug_id join symptoms y on y.id=s.symptom_id
            where ${filter} order by ${order},s.id limit ${limit} offset ${offset}`,
          sql`select count(*)::int total from signals s join drugs d on d.id=s.drug_id join symptoms y on y.id=s.symptom_id where ${filter}`,
        ]);
  for (const item of items) delete item.rn;
  for (const item of items) delete item.assignee;
  return {
    items,
    total: n.total,
    page: f.page,
    limit: exporting ? 5000 : f.limit,
  };
}

export async function signalDetail(
  id: string,
  admin = false,
  requestedCohort?: z.infer<typeof cohortSchema>,
) {
  const [s] =
    await sql`select s.*,d.generic_name,y.meddra_pt from signals s join drugs d on d.id=s.drug_id
    join symptoms y on y.id=s.symptom_id join signals original on original.id=${id} and (s.drug_id,s.symptom_id,s.scope_type,s.scope_value)=(original.drug_id,original.symptom_id,original.scope_type,original.scope_value)
    and s.cohort=coalesce(${requestedCohort ?? null},original.cohort)`;
  if (!s) return null;
  const field = (
    { age_group: 'age_group', region: 'state', sex: 'sex' } as Record<
      string,
      string
    >
  )[s.scope_type];
  const filter = reportFilter(
    filtersSchema.parse({
      drug: s.drug_id,
      simulated: s.cohort,
      ...(field ? { [field]: s.scope_value } : {}),
    }),
  );
  const base = sql`from reports r where ${filter} and exists(select 1 from report_symptoms x where x.report_id=r.id and x.symptom_id=${s.symptom_id})`;
  const [series, dims, examples, similar, hints, known, reviews] =
    await Promise.all([
      sql`select to_char(date_trunc('week',r.created_at at time zone 'UTC'),'YYYY-MM-DD') date,count(*)::int total,
      count(*) filter(where exists(select 1 from report_symptoms x where x.report_id=r.id and x.symptom_id=${s.symptom_id}))::int count
      from reports r where ${filter} group by 1 order by 1`,
      sql`with obs as (select r.age_group,r.state,r.sex ${base}) select k.name,k.dim,count(*)::int count from obs
      cross join lateral(values(coalesce(age_group,'Unknown'),'age_groups'),(coalesce(state,'Unknown'),'regions'),(coalesce(sex,'Unknown'),'sex')) k(name,dim)
      group by k.dim,k.name order by count desc`,
      sql`select r.created_at,r.severity,r.age_group,r.outcome,r.is_simulated from reports r where ${filter} and exists(
      select 1 from report_symptoms x where x.report_id=r.id and x.symptom_id=${s.symptom_id}) and r.is_simulated
      order by r.created_at desc limit 5`,
      sql`select s.id,s.scope_type,s.drug_id,d.generic_name,y.meddra_pt,s.scope_value,s.prr,s.n_reports from signals s join drugs d on d.id=s.drug_id
      join symptoms y on y.id=s.symptom_id where s.id<>${id} and s.cohort=${s.cohort} and s.status<>'dismissed'
      and (s.drug_id=${s.drug_id} or s.symptom_id=${s.symptom_id}) order by s.first_seen asc nulls last limit 6`,
      interactions(s.drug_id, s.cohort),
      sql`select source,frequency_text,frequency_low,frequency_high,url from known_effects where drug_id=${s.drug_id} and symptom_id=${s.symptom_id}`,
      admin
        ? sql`select analyst_note,status,assignee,reviewed_at from signal_reviews where signal_id=${s.id} order by reviewed_at desc limit 50`
        : Promise.resolve([]),
    ]);
  const e = s.evidence_json;
  const dimensions = (dim: string) =>
    dims
      .filter((r) => r.dim === dim)
      .map(({ name, count }) => ({ name, count }));
  const sources: {
    name: string;
    url: string;
    frequency_text?: string;
    frequency_low?: number;
    frequency_high?: number;
  }[] = [
    { name: 'FAERS reference', url: 'https://open.fda.gov/apis/drug/event/' },
  ];
  for (const k of known)
    if (k.url && /^https?:\/\//i.test(k.url))
      sources.push({
        name: String(k.source),
        url: k.url,
        frequency_text: k.frequency_text,
        frequency_low: k.frequency_low,
        frequency_high: k.frequency_high,
      });
  if (!admin) delete s.assignee;
  return {
    signal: s,
    table: { a: e.a, b: e.b, c: e.c, d: e.d },
    series,
    known_effects: known,
    demographics: {
      age_groups: dimensions('age_groups'),
      regions: dimensions('regions'),
      sex: dimensions('sex'),
    },
    examples,
    similar,
    interactions: hints,
    sources,
    reviews,
  };
}

export async function drugProfile(
  id: string,
  cohort: z.infer<typeof cohortSchema>,
) {
  const [drug] =
    await sql`select * from drugs where id=${id} or lower(generic_name)=lower(${id}) limit 1`;
  if (!drug) return null;
  const filter = reportFilter(filtersSchema.parse({ simulated: cohort }));
  const [
    brands,
    known_effects,
    reported,
    { items: signals },
    hints,
    [n],
    [label],
  ] = await Promise.all([
    sql`select * from brands where drug_ids @> array[${drug.id}]::text[] order by country,brand_name`,
    sql`select k.*,s.meddra_pt from known_effects k join symptoms s on s.id=k.symptom_id where k.drug_id=${drug.id} order by s.meddra_pt,k.source`,
    sql`select s.meddra_pt,count(*)::int count from report_drugs x join reports r on r.id=x.report_id join report_symptoms y on y.report_id=r.id
      join symptoms s on s.id=y.symptom_id where x.drug_id=${drug.id} and ${filter} group by s.meddra_pt order by count desc`,
    signalList(
      signalQuery.parse({
        drug: drug.id,
        simulated: cohort,
        limit: 20,
        group: 'pair',
      }),
    ),
    interactions(drug.id, cohort),
    sql`select count(*)::int count from report_drugs x join reports r on r.id=x.report_id where x.drug_id=${drug.id} and ${filter}`,
    sql`select status,set_id,title,matched,fetched_at from label_cache where drug_id=${drug.id}`,
  ]);
  return {
    drug,
    brands,
    known_effects,
    reported,
    signals,
    interactions: hints,
    report_count: n.count,
    label: label ?? null,
  };
}
