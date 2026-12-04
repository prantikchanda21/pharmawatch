import { unstable_cache } from 'next/cache';
import { z } from 'zod';
import { sql } from './db';

export const cohortSchema = z
  .enum(['include', 'exclude', 'only'])
  .default('include');
const short = z.string().trim().max(150).optional();
const date = z.string().date().optional();
export const filtersSchema = z
  .object({
    drug: short,
    symptom: short,
    age_group: short,
    state: short,
    sex: short,
    atc_class: short,
    soc: short,
    from: date,
    to: date,
    granularity: z.enum(['day', 'week', 'month']).default('week'),
    simulated: cohortSchema,
  })
  .refine((f) => !f.from || !f.to || f.from <= f.to, {
    message: 'Start date must precede end date.',
  });
export type Filters = z.infer<typeof filtersSchema>;
export function reportFilter(f: Filters) {
  return sql`true
    ${f.simulated === 'include' ? sql`` : sql`and r.is_simulated = ${f.simulated === 'only'}`}
    ${f.from ? sql`and r.created_at >= ${f.from}::date` : sql``}
    ${f.to ? sql`and r.created_at < ${f.to}::date + interval '1 day'` : sql``}
    ${f.age_group ? sql`and r.age_group = ${f.age_group}` : sql``}
    ${f.sex ? sql`and lower(r.sex)=lower(${f.sex})` : sql``}
    ${f.state ? sql`and r.state=${f.state}` : sql``}
    ${
      f.drug || f.atc_class
        ? sql`and exists (select 1 from report_drugs x join drugs g on g.id=x.drug_id
      where x.report_id=r.id ${f.drug ? sql`and (g.id=${f.drug} or lower(g.generic_name)=lower(${f.drug}))` : sql``}
      ${f.atc_class ? sql`and g.atc_class=${f.atc_class}` : sql``})`
        : sql``
    }
    ${
      f.symptom || f.soc
        ? sql`and exists (select 1 from report_symptoms x join symptoms y on y.id=x.symptom_id
      where x.report_id=r.id ${f.symptom ? sql`and lower(y.meddra_pt)=lower(${f.symptom})` : sql``}
      ${f.soc ? sql`and y.soc=${f.soc}` : sql``})`
        : sql``
    }`;
}
export const flagged = sql`coalesce((s.evidence_json->>'archived')::boolean,false)=false and (s.prr>=2 and s.prr_chi2>=4 and s.n_reports>=3 or s.ror_ci_low>1 or s.ic025>0 or s.eb05>=2 or coalesce((s.evidence_json->>'emerging')::boolean,false))`;
const cachedTrends = unstable_cache(
  async (f: Filters, revision: string) => {
    void revision;
    const filter = reportFilter(f);
    const [summary, series, breakdowns, heatmap, signalCount, unmapped] =
      await Promise.all([
        sql`select count(*)::int reports,count(distinct r.state) filter (where lower(r.state) not in ('','unknown'))::int states,
      coalesce(round(100.0*count(*) filter(where r.age is null)/nullif(count(*),0),1),0)::float missing_age_pct,
      coalesce(round(100.0*count(*) filter(where nullif(r.state,'') is null or lower(r.state)='unknown')/nullif(count(*),0),1),0)::float missing_state_pct,
      coalesce(round(100.0*count(*) filter(where r.low_confidence)/nullif(count(*),0),1),0)::float low_confidence_pct
      from reports r where ${filter}`,
        !f.drug && !f.symptom && !f.soc && !f.atc_class
          ? sql`select to_char(date_trunc(${f.granularity},day::timestamp),'YYYY-MM-DD') date,sum(n)::int count
      from report_daily_summary where n>0
      ${f.simulated === 'include' ? sql`` : sql`and is_simulated=${f.simulated === 'only'}`}
      ${f.from ? sql`and day>=${f.from}::date` : sql``} ${f.to ? sql`and day<=${f.to}::date` : sql``}
      ${f.age_group ? sql`and age_group=${f.age_group}` : sql``} ${f.state ? sql`and state=${f.state}` : sql``}
      ${f.sex ? sql`and lower(sex)=lower(${f.sex})` : sql``} group by 1 order by 1`
          : sql`select to_char(date_trunc(${f.granularity},r.created_at at time zone 'UTC'),'YYYY-MM-DD') date,count(*)::int count
      from reports r where ${filter} group by 1 order by 1`,
        sql`with filtered as materialized (select r.id,r.age_group,r.state from reports r where ${filter}),
      dimensions as (
        select 'age_groups' dim,coalesce(age_group,'Unknown') name from filtered
        union all select 'regions',coalesce(state,'Unknown') from filtered
        union all select 'drugs',d.generic_name from filtered f join report_drugs x on x.report_id=f.id join drugs d on d.id=x.drug_id
        union all select 'symptoms',s.meddra_pt from filtered f join report_symptoms x on x.report_id=f.id join symptoms s on s.id=x.symptom_id)
      select dim,name,count(*)::int count from dimensions group by dim,name order by count desc,name`,
        sql`select d.generic_name drug,y.meddra_pt symptom,count(*)::int count,max(s.prr)::float prr
      from reports r join report_drugs x on x.report_id=r.id join drugs d on d.id=x.drug_id
      join report_symptoms rs on rs.report_id=r.id join symptoms y on y.id=rs.symptom_id
      left join signals s on s.drug_id=d.id and s.symptom_id=y.id and s.scope_type='global' and s.cohort=${f.simulated}
      where ${filter} group by d.generic_name,y.meddra_pt order by count desc limit 80`,
        sql`select count(distinct (s.drug_id,s.symptom_id))::int n from signals s where s.cohort=${f.simulated} and ${flagged} and s.status<>'dismissed'
      ${f.drug ? sql`and s.drug_id=${f.drug}` : sql``} ${f.symptom ? sql`and s.symptom_id=${f.symptom.toLowerCase()}` : sql``}
      ${f.state ? sql`and s.scope_type='region' and s.scope_value=${f.state}` : sql``}
      ${f.age_group ? sql`and s.scope_type='age_group' and s.scope_value=${f.age_group}` : sql``}
      ${f.sex ? sql`and s.scope_type='sex' and lower(s.scope_value)=lower(${f.sex})` : sql``}`,
        sql`select count(*)::int n from unmapped_brands where resolved_brand_id is null`,
      ]);
    const rows = (key: string) =>
      breakdowns
        .filter((r) => r.dim === key)
        .map(({ name, count }) => ({ name, count }));
    const { reports, states, ...quality } = summary[0];
    return {
      kpis: {
        reports,
        states,
        drugs: rows('drugs').length,
        signals: signalCount[0].n,
      },
      series,
      age_groups: rows('age_groups'),
      regions: rows('regions'),
      drugs: rows('drugs'),
      symptoms: rows('symptoms'),
      heatmap,
      quality: { ...quality, unmapped_brands: unmapped[0].n },
    };
  },
  ['trend-v3'],
  { revalidate: 60, tags: ['pharma-analytics'] },
);

const cachedGeo = unstable_cache(
  async (f: Filters, revision: string) => {
    void revision;
    const filter = reportFilter(f);
    const [states, cities] = await Promise.all([
      sql`select state,count(*)::int count,round(100.0*count(*)/sum(count(*)) over(),2)::float rate from reports r
      where ${filter} and nullif(state,'') is not null and lower(state)<>'unknown' group by state order by count desc`,
      sql`select state,city,round(avg(lat)::numeric,1)::float lat,round(avg(lng)::numeric,1)::float lng,
      count(*)::int count,round(100.0*count(*)/sum(count(*)) over(),2)::float rate from reports r
      where ${filter} and city is not null and lat is not null and lng is not null
      group by state,city having count(*)>=3 order by count desc`,
    ]);
    return {
      states,
      cities,
      rate_unit:
        'Percent of reports with location in this cohort; city cells below three are suppressed.',
    };
  },
  ['geo-v2'],
  { revalidate: 60, tags: ['pharma-analytics'] },
);

export async function searchDrugs(q: string, country: string) {
  const term = q.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!term) return [];
  return sql`with matches as (
    select b.drug_ids[1] id,b.id::text brand_id,b.brand_name brand,b.drug_ids, array(select d.generic_name
      from unnest(b.drug_ids) with ordinality i(id,n) join drugs d on d.id=i.id order by i.n) generics,
      b.strength,b.country,'brand' match_type,
      greatest(similarity(b.brand_name,${q}),case
        when regexp_replace(lower(b.brand_name),'[^a-z0-9]','','g')=${term} then 1.0
        when lower(b.brand_name) like ${q.toLowerCase() + '%'} then 0.92 else 0 end)::float confidence
      from brands b where b.country=${country} and (lower(b.brand_name) % lower(${q}) or lower(b.brand_name) like ${q.toLowerCase() + '%'}
        or regexp_replace(lower(b.brand_name),'[^a-z0-9]','','g')=${term})
    union all select d.id,null,d.generic_name,array[d.id],array[d.generic_name],null,null,'generic',
      greatest(similarity(d.generic_name,${q}),case when lower(d.generic_name)=lower(${q}) then 1.0
      when lower(d.generic_name) like ${q.toLowerCase() + '%'} then 0.92 else 0 end)::float from drugs d
      where lower(d.generic_name) % lower(${q}) or lower(d.generic_name) like ${q.toLowerCase() + '%'}
  ) select * from matches order by confidence desc,length(brand),brand,brand_id limit 18`;
}

export async function comparison(
  id: string,
  cohort: z.infer<typeof cohortSchema>,
) {
  const filter = reportFilter(filtersSchema.parse({ simulated: cohort }));
  const diff =
    await sql`with known as (select symptom_id,string_agg(distinct case when source='label' then 'FDA label'||coalesce(' · '||upper(left(label_section,1))||lower(replace(substr(label_section,2),'_',' ')),'') else 'SIDER' end, ', ') source,
    string_agg(distinct nullif(frequency_text,''), ', ') frequency_text from known_effects where drug_id=${id} group by symptom_id),
    observed as (select x.symptom_id,count(*)::int count from report_drugs d join reports r on d.report_id=r.id
    join report_symptoms x on x.report_id=r.id where d.drug_id=${id} and ${filter} group by x.symptom_id)
    select y.meddra_pt,k.source,k.frequency_text,coalesce(o.count,0) count from known k full join observed o using(symptom_id)
    join symptoms y on y.id=coalesce(k.symptom_id,o.symptom_id) order by count desc,y.meddra_pt`;
  return {
    confirmed_known: diff.filter((x) => x.source && x.count),
    known_but_not_reported: diff.filter((x) => !x.count),
    reported_but_unlisted: diff.filter((x) => !x.source && x.count),
  };
}

export async function interactions(
  id: string,
  cohort: z.infer<typeof cohortSchema>,
) {
  const filter = reportFilter(filtersSchema.parse({ simulated: cohort }));
  return sql`with selected as materialized (
    select r.id,r.concomitant_drug_ids from reports r join report_drugs x on x.report_id=r.id
    where x.drug_id=${id} and ${filter}
  ), totals as (select count(*)::int n from selected), partners as (
    select p.drug_id,count(*)::int n from selected r cross join lateral
      (select distinct unnest(r.concomitant_drug_ids) drug_id) p where p.drug_id<>${id} group by p.drug_id having count(*)>=3
  ), events as (
    select x.symptom_id,count(*)::int n from selected r join report_symptoms x on x.report_id=r.id group by x.symptom_id
  ), cells as (
    select p.drug_id,x.symptom_id,count(*)::int a,p.n-count(*)::int b,e.n-count(*)::int c,
      t.n-(p.n+e.n-count(*)::int) d
    from selected r join report_symptoms x on x.report_id=r.id join events e on e.symptom_id=x.symptom_id
    join partners p on p.drug_id=any(r.concomitant_drug_ids) cross join totals t
    group by p.drug_id,x.symptom_id,p.n,e.n,t.n having count(*)>=3
  ), estimate as (
    select *,case when least(a,b,c,d)=0 then 0.5::float else 0::float end k from cells where c+d>0
  ), ratios as (
    select *, (a+k)*(d+k)/((b+k)*(c+k)) ror,sqrt(1/(a+k)+1/(b+k)+1/(c+k)+1/(d+k)) se from estimate
  ) select m.generic_name,g.generic_name concomitant_generic,s.meddra_pt,r.a n_reports,r.ror,
       r.ror*exp(-1.96*r.se) ror_ci_low,r.ror*exp(1.96*r.se) ror_ci_high
    from ratios r join drugs g on g.id=r.drug_id join drugs m on m.id=${id} join symptoms s on s.id=r.symptom_id
    where r.ror*exp(-1.96*r.se)>1 order by ror_ci_low desc,r.a desc limit 15`;
}

async function revisionKey(): Promise<string> {
  const [row] =
    await sql`select database_id::text || '/' || revision::text as version from dashboard_revision where id=1`;
  return row.version;
}
export async function trends(filters: Filters) {
  return cachedTrends(filters, await revisionKey());
}
export async function geo(filters: Filters) {
  return cachedGeo(filters, await revisionKey());
}
