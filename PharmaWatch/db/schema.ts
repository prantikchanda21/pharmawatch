import {
  pgTable,
  text,
  boolean,
  integer,
  bigint,
  doublePrecision,
  numeric,
  timestamp,
  date,
  jsonb,
  primaryKey,
} from 'drizzle-orm/pg-core';

export const drugs = pgTable('drugs', {
  id: text('id').primaryKey(),
  generic_name: text('generic_name').notNull(),
  rxcui: text('rxcui'),
  atc_class: text('atc_class'),
  is_combination: boolean('is_combination').notNull(),
});

export const brands = pgTable('brands', {
  id: text('id').primaryKey(),
  brand_name: text('brand_name').notNull(),
  drug_ids: text('drug_ids').array().notNull(),
  manufacturer: text('manufacturer'),
  strength: text('strength'),
  country: text('country').notNull(),
  source: text('source').notNull(),
});

export const symptoms = pgTable('symptoms', {
  id: text('id').primaryKey(),
  meddra_pt: text('meddra_pt').notNull(),
  soc: text('soc'),
  severity_hint: text('severity_hint'),
});

export const symptom_synonyms = pgTable('symptom_synonyms', {
  term: text('term').primaryKey(),
  symptom_id: text('symptom_id').notNull(),
  language: text('language'),
});

export const known_effects = pgTable(
  'known_effects',
  {
    drug_id: text('drug_id'),
    symptom_id: text('symptom_id'),
    source: text('source'),
    frequency_text: text('frequency_text'),
    frequency_low: doublePrecision('frequency_low'),
    frequency_high: doublePrecision('frequency_high'),
    label_section: text('label_section'),
    url: text('url'),
  },
  (t) => [primaryKey({ columns: [t.drug_id, t.symptom_id, t.source] })],
);

export const faers_background = pgTable(
  'faers_background',
  {
    drug_id: text('drug_id'),
    symptom_id: text('symptom_id'),
    a_count: bigint('a_count', { mode: 'number' }).notNull(),
    drug_total: bigint('drug_total', { mode: 'number' }).notNull(),
    symptom_total: bigint('symptom_total', { mode: 'number' }),
    grand_total: bigint('grand_total', { mode: 'number' }),
    snapshot_date: date('snapshot_date').notNull(),
  },
  (t) => [primaryKey({ columns: [t.drug_id, t.symptom_id] })],
);

export const rxnorm_cache = pgTable('rxnorm_cache', {
  cache_key: text('cache_key').primaryKey(),
  response: jsonb('response').notNull(),
  fetched_at: timestamp('fetched_at', { withTimezone: true }).notNull(),
});

export const reports = pgTable('reports', {
  id: text('id').primaryKey(),
  session_token: text('session_token'),
  created_at: timestamp('created_at', { withTimezone: true }).notNull(),
  onset_date: date('onset_date').notNull(),
  drug_id: text('drug_id').notNull(),
  brand_id: text('brand_id'),
  dose_value: numeric('dose_value'),
  dose_unit: text('dose_unit'),
  route: text('route'),
  frequency: text('frequency'),
  indication: text('indication'),
  age: integer('age'),
  age_group: text('age_group'),
  sex: text('sex'),
  state: text('state'),
  city: text('city'),
  lat: numeric('lat'),
  lng: numeric('lng'),
  severity: text('severity').notNull(),
  outcome: text('outcome'),
  dechallenge: text('dechallenge'),
  rechallenge: text('rechallenge'),
  concomitant_drug_ids: text('concomitant_drug_ids').array().notNull(),
  free_text: text('free_text'),
  is_simulated: boolean('is_simulated').notNull(),
  fingerprint: text('fingerprint'),
  low_confidence: boolean('low_confidence').notNull(),
  conditions: text('conditions').array(),
  allergies: text('allergies').array(),
  details: jsonb('details').notNull(),
});

export const report_drugs = pgTable(
  'report_drugs',
  {
    report_id: text('report_id'),
    drug_id: text('drug_id'),
  },
  (t) => [primaryKey({ columns: [t.report_id, t.drug_id] })],
);

export const report_symptoms = pgTable(
  'report_symptoms',
  {
    report_id: text('report_id'),
    symptom_id: text('symptom_id'),
    is_known_for_drug: boolean('is_known_for_drug').notNull(),
  },
  (t) => [primaryKey({ columns: [t.report_id, t.symptom_id] })],
);

export const signals = pgTable('signals', {
  id: text('id').primaryKey(),
  drug_id: text('drug_id'),
  symptom_id: text('symptom_id'),
  scope_type: text('scope_type').notNull(),
  scope_value: text('scope_value').notNull(),
  cohort: text('cohort').notNull(),
  n_reports: integer('n_reports').notNull(),
  prr: doublePrecision('prr'),
  prr_chi2: doublePrecision('prr_chi2'),
  prr_lower: doublePrecision('prr_lower'),
  ror: doublePrecision('ror'),
  ror_ci_low: doublePrecision('ror_ci_low'),
  ror_ci_high: doublePrecision('ror_ci_high'),
  ic: doublePrecision('ic'),
  ic025: doublePrecision('ic025'),
  ebgm: doublePrecision('ebgm'),
  eb05: doublePrecision('eb05'),
  anomaly_score: doublePrecision('anomaly_score'),
  novelty: text('novelty').notNull(),
  status: text('status').notNull(),
  first_seen: timestamp('first_seen', { withTimezone: true }),
  last_updated: timestamp('last_updated', { withTimezone: true }),
  explanation: text('explanation'),
  evidence_json: jsonb('evidence_json').notNull(),
  assignee: text('assignee'),
});

export const signal_reviews = pgTable('signal_reviews', {
  id: bigint('id', { mode: 'number' }).primaryKey(),
  signal_id: text('signal_id'),
  analyst_note: text('analyst_note'),
  status: text('status'),
  assignee: text('assignee'),
  reviewed_at: timestamp('reviewed_at', { withTimezone: true }).notNull(),
});

export const ml_model_registry = pgTable(
  'ml_model_registry',
  {
    name: text('name'),
    version: text('version'),
    metrics_json: jsonb('metrics_json').notNull(),
    trained_at: timestamp('trained_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.name, t.version] })],
);

export const unmapped_brands = pgTable('unmapped_brands', {
  id: text('id').primaryKey(),
  brand_name: text('brand_name').notNull(),
  country: text('country').notNull(),
  created_at: timestamp('created_at', { withTimezone: true }),
  resolved_brand_id: text('resolved_brand_id'),
});

export const source_lineage = pgTable('source_lineage', {
  id: text('id').primaryKey(),
  detail: jsonb('detail').notNull(),
});
