import { randomUUID } from 'node:crypto';
import type { TransactionSql } from 'postgres';
import { sql } from './db';
import { stats, novelty, ebStats } from './stats';

type Tx = TransactionSql<Record<string, never>>;
type Cell = {
  drug_id: string;
  symptom_id: string;
  scope_type: string;
  scope_value: string;
  cohort: string;
  a: number;
  b: number;
  c: number;
  d: number;
  sources: string[];
  first_seen: Date;
  ref: string;
  recent_n: number;
  recent_a: number;
  prior_a: number;
  prior_n: number;
};
const dimensions = [
  'drug_id',
  'symptom_id',
  'scope_type',
  'scope_value',
  'cohort',
];
/**
 * Serialize updates in ingredient order. Every pair for an affected ingredient
 * gets a new denominator, even when this particular report lacks its symptom.
 */
export async function recomputeAffected(
  tx: Tx,
  drugIds: string[],
  symptomIds: string[],
) {
  if (!drugIds.length) return 0;
  void symptomIds;
  const ids = Array.from(new Set(drugIds)).sort();
  for (const id of ids)
    await tx`select pg_advisory_xact_lock(hashtext('pw:signals'),hashtext(${id}))`;
  const cells = await tx<Cell[]>`with selected as materialized (
    select rd.drug_id,r.id,r.created_at,dim.scope_type,dim.scope_value,cohort
    from report_drugs rd join reports r on r.id=rd.report_id cross join lateral
      (values ('global','all'),('age_group',r.age_group),('sex',lower(r.sex)),('region',r.state)) dim(scope_type,scope_value)
    cross join lateral unnest(array['include',case when r.is_simulated then 'only' else 'exclude' end]) cohort
    where rd.drug_id in ${tx(ids)} and nullif(dim.scope_value,'') is not null and lower(dim.scope_value)<>'unknown'
  ), totals as (
    select drug_id,scope_type,scope_value,cohort,count(*)::int n,
      count(*) filter(where created_at >= now()-interval '42 days')::int recent_n
    from selected group by 1,2,3,4
  ), pairs as (
    select x.drug_id,rs.symptom_id,x.scope_type,x.scope_value,x.cohort,count(*)::int a,min(x.created_at) first_seen,
      count(*) filter(where created_at>=now()-interval '42 days')::int recent_a
    from selected x join report_symptoms rs on rs.report_id=x.id group by 1,2,3,4,5 having count(*)>=3
  ) select p.*,t.n-p.a b,f.a_count::int c,(f.drug_total-f.a_count)::int d,f.snapshot_date::text ref,
    t.recent_n,t.n-t.recent_n prior_n,p.a-p.recent_a prior_a,
    array(select k.source from known_effects k where k.drug_id=p.drug_id and k.symptom_id=p.symptom_id) sources
    from pairs p join totals t using(drug_id,scope_type,scope_value,cohort)
    join faers_background f using(drug_id,symptom_id) where f.drug_total>0`;
  const [registry] =
    await tx`select metrics_json from ml_model_registry where name='gps-prior' order by trained_at desc limit 1`;
  const prior = registry?.metrics_json;
  const records = cells.map((cell) => {
    const { a, b, c, d } = cell;
    const s = stats(a, b, c, d);
    const expected = ((a + b) * (c + 0.5)) / (c + d + 1);
    const posterior =
      prior?.alpha > 0 && prior?.beta > 0
        ? ebStats(a, expected, prior.alpha, prior.beta)
        : null;
    const fraction = (x: number, n: number) =>
      n === 0 ? 'unavailable' : ((100 * x) / n).toFixed(1) + '%';
    return {
      id: randomUUID(),
      drug_id: cell.drug_id,
      symptom_id: cell.symptom_id,
      scope_type: cell.scope_type,
      scope_value: cell.scope_value,
      cohort: cell.cohort,
      n_reports: a,
      prr: s.prr,
      prr_lower: s.prr_lower,
      prr_chi2: s.prr_chi2,
      ror: s.ror,
      ror_ci_low: s.ror_ci_low,
      ror_ci_high: s.ror_ci_high,
      ic: s.ic,
      ic025: s.ic025,
      ebgm: posterior?.ebgm ?? null,
      eb05: posterior?.eb05 ?? null,
      novelty: novelty(cell.sources),
      first_seen: new Date(cell.first_seen).toISOString(),
      explanation: `${a} of ${a + b} reports in this group mentioned ${cell.symptom_id} (${fraction(a, a + b)}). The same-drug FAERS reference contained ${c} of ${c + d} reports (${fraction(c, c + d)}). Both percentages describe reporting patterns. Differences can arise from reporting bias or case mix.`,
      evidence_json: {
        ...s,
        expected,
        prior: prior ? { alpha: prior.alpha, beta: prior.beta } : null,
        eb_flag: (posterior?.eb05 ?? 0) >= 2,
        flagged: s.flagged || (posterior?.eb05 ?? 0) >= 2,
        a,
        b,
        c,
        d,
        reference_date: cell.ref,
        reference_mode: 'same drug FAERS',
        simulated: cell.cohort !== 'exclude',
        recent: { pairs: cell.recent_a, total: cell.recent_n },
        baseline: { pairs: cell.prior_a, total: cell.prior_n },
        computation: 'incremental',
        advanced_metrics:
          'The offline pipeline refreshes Isolation Forest and multiple-testing-adjusted temporal estimates.',
      },
    };
  });
  for (let start = 0; start < records.length; start += 500) {
    const batch = JSON.stringify(records.slice(start, start + 500));
    await tx`insert into signals (id,drug_id,symptom_id,scope_type,scope_value,cohort,n_reports,prr,prr_chi2,prr_lower,ror,ror_ci_low,ror_ci_high,ic,ic025,ebgm,eb05,novelty,first_seen,explanation,evidence_json)
      select id,drug_id,symptom_id,scope_type,scope_value,cohort,n_reports,prr,prr_chi2,prr_lower,ror,ror_ci_low,ror_ci_high,ic,ic025,ebgm,eb05,novelty,first_seen,explanation,evidence_json
      from jsonb_to_recordset(${batch}::jsonb) as x(id text,drug_id text,symptom_id text,scope_type text,scope_value text,cohort text,n_reports int,
      prr float8,prr_chi2 float8,prr_lower float8,ror float8,ror_ci_low float8,ror_ci_high float8,ic float8,ic025 float8,ebgm float8,eb05 float8,novelty text,first_seen timestamptz,explanation text,evidence_json jsonb)
      on conflict (drug_id,symptom_id,scope_type,scope_value,cohort) do update set n_reports=excluded.n_reports,
      prr=excluded.prr,prr_chi2=excluded.prr_chi2,prr_lower=excluded.prr_lower,ror=excluded.ror,ror_ci_low=excluded.ror_ci_low,ror_ci_high=excluded.ror_ci_high,
      ic=excluded.ic,ic025=excluded.ic025,novelty=excluded.novelty,last_updated=now(),explanation=excluded.explanation,
      evidence_json=excluded.evidence_json,ebgm=excluded.ebgm,eb05=excluded.eb05,anomaly_score=null
      where coalesce((signals.evidence_json->>'archived')::boolean,false) or (signals.evidence_json->>'a',signals.evidence_json->>'b',signals.evidence_json->>'c',signals.evidence_json->>'d',signals.novelty)
      is distinct from (excluded.evidence_json->>'a',excluded.evidence_json->>'b',excluded.evidence_json->>'c',excluded.evidence_json->>'d',excluded.novelty)`;
  }
  return records.length;
}
export async function recomputeAll() {
  const ids =
    await sql`select distinct drug_id from report_drugs order by drug_id`;
  let count = 0;
  for (let start = 0; start < ids.length; start += 20) {
    count += await sql.begin((tx) =>
      recomputeAffected(
        tx,
        ids.slice(start, start + 20).map((d) => d.drug_id),
        [],
      ),
    );
  }
  return {
    examined: count,
    dimensions,
    refreshed_at: new Date().toISOString(),
  };
}
