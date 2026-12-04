export type Count = { name: string; count: number };
export type Point = { date: string; count: number };
export type Signal = {
  strata?: number;
  stratum_ids?: string[];
  id: string;
  drug_id: string;
  generic_name: string;
  meddra_pt: string;
  scope_type: string;
  scope_value: string;
  novelty: string;
  status: string;
  n_reports: number;
  prr: number | null;
  prr_chi2: number | null;
  prr_lower: number | null;
  ror: number | null;
  ror_ci_low: number | null;
  ror_ci_high: number | null;
  ic: number | null;
  ic025: number | null;
  ebgm: number | null;
  eb05: number | null;
  anomaly_score: number | null;
  first_seen: string;
  last_updated: string;
  explanation: string;
  evidence_json?: Record<string, unknown>;
  is_simulated?: boolean;
};
export type DrugHit = {
  id: string;
  brand: string | null;
  brand_id: string | null;
  generics: string[];
  drug_ids: string[];
  strength: string;
  match_type: string;
  confidence: number;
  country: string;
};
export type Trends = {
  kpis: { reports: number; drugs: number; signals: number; states: number };
  series: Point[];
  age_groups: Count[];
  regions: Count[];
  drugs: Count[];
  symptoms: Count[];
  heatmap: {
    drug: string;
    symptom: string;
    count: number;
    prr: number | null;
  }[];
  quality: {
    missing_age_pct: number;
    missing_state_pct: number;
    unmapped_brands: number;
    low_confidence_pct: number;
  };
};
export type Geo = {
  states: { state: string; count: number; rate: number }[];
  cities: {
    state: string;
    city: string;
    lat: number;
    lng: number;
    count: number;
    rate: number;
  }[];
};
export type DiffRow = {
  meddra_pt: string;
  count: number;
  source: string | null;
  frequency_text: string | null;
};
export type Diff = {
  confirmed_known: DiffRow[];
  known_but_not_reported: DiffRow[];
  reported_but_unlisted: DiffRow[];
};
export type Known = {
  meddra_pt: string;
  source: string;
  frequency_text: string | null;
  frequency_low: number | null;
  frequency_high: number | null;
  label_section: string | null;
  url?: string;
};
export type Interaction = {
  drug_a?: string;
  drug_b?: string;
  generic_name?: string;
  partner?: string;
  drug1?: string;
  drug2?: string;
  n_reports?: number;
  count?: number;
  prr?: number;
  ror?: number;
  lift?: number;
};
export type Profile = {
  drug: {
    id: string;
    generic_name: string;
    rxcui?: string;
    atc_class?: string;
  };
  brands: {
    brand_name: string;
    strength: string;
    country: string;
    manufacturer: string;
  }[];
  known_effects: Known[];
  reported: { meddra_pt: string; count: number }[];
  signals: Signal[];
  interactions: Interaction[];
  report_count: number;
  label: {
    status: 'found' | 'not_found' | 'error';
    set_id: string | null;
    title: string | null;
    matched: number;
    fetched_at: string;
  } | null;
};
export type Detail = {
  signal: Signal;
  table: { a: number; b: number; c: number; d: number };
  series: Point[];
  demographics: { age_groups: Count[]; regions: Count[]; sex: Count[] };
  examples: Record<string, unknown>[];
  similar: Signal[];
  interactions: Interaction[];
  sources: (
    | string
    | {
        source: string;
        url: string;
        label?: string;
        frequency_text?: string;
        frequency_low?: number;
        frequency_high?: number;
      }
  )[];
  reviews: {
    status: string;
    analyst_note: string;
    assignee?: string;
    reviewed_at: string;
  }[];
};
export type Metric = {
  name: string;
  version: string;
  metrics_json: Record<string, unknown>;
  trained_at: string;
};
