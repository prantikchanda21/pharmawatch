CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE drugs (
 id text PRIMARY KEY, generic_name text NOT NULL UNIQUE, rxcui text, atc_class text, is_combination boolean NOT NULL DEFAULT false
);
CREATE TABLE brands (
 id text PRIMARY KEY, brand_name text NOT NULL, drug_ids text[] NOT NULL CHECK(cardinality(drug_ids)>0), manufacturer text, strength text, country text NOT NULL, source text NOT NULL
);
CREATE INDEX brand_trgm ON brands USING gin (lower(brand_name) gin_trgm_ops);
CREATE INDEX generic_trgm ON drugs USING gin (lower(generic_name) gin_trgm_ops);
CREATE INDEX brand_compact ON brands (regexp_replace(lower(brand_name),'[^a-z0-9]','','g'));
CREATE INDEX brand_ingredients ON brands USING gin(drug_ids);
CREATE TABLE symptoms (id text PRIMARY KEY, meddra_pt text NOT NULL UNIQUE, soc text, severity_hint text);
CREATE TABLE symptom_synonyms(term text PRIMARY KEY, symptom_id text NOT NULL REFERENCES symptoms, language text);
CREATE TABLE known_effects(
 drug_id text REFERENCES drugs, symptom_id text REFERENCES symptoms, source text CHECK(source IN ('label','sider')), frequency_text text, frequency_low double precision,frequency_high double precision,label_section text,url text,
 PRIMARY KEY(drug_id,symptom_id,source)
);
CREATE TABLE faers_background(
 drug_id text REFERENCES drugs,symptom_id text REFERENCES symptoms,a_count bigint NOT NULL, drug_total bigint NOT NULL,symptom_total bigint,grand_total bigint,snapshot_date date NOT NULL,
 PRIMARY KEY(drug_id,symptom_id),CHECK(a_count>=0 AND a_count<=drug_total AND a_count<=symptom_total AND grand_total>=drug_total+symptom_total-a_count)
);
CREATE TABLE rxnorm_cache(cache_key text PRIMARY KEY,response jsonb NOT NULL,fetched_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE reports(
 id text PRIMARY KEY,session_token text,created_at timestamptz NOT NULL DEFAULT now(),onset_date date NOT NULL,drug_id text REFERENCES drugs NOT NULL,brand_id text REFERENCES brands,
 dose_value numeric,dose_unit text,route text,frequency text,indication text,age int CHECK(age BETWEEN 0 AND 120),age_group text,sex text,state text,city text,lat numeric,lng numeric,
 severity text NOT NULL CHECK(severity IN ('mild','moderate','severe','life-threatening')),outcome text,dechallenge text,rechallenge text,concomitant_drug_ids text[] NOT NULL DEFAULT '{}',free_text text,is_simulated boolean NOT NULL DEFAULT false,
 fingerprint text,low_confidence boolean NOT NULL DEFAULT false,conditions text[] DEFAULT '{}',allergies text[] DEFAULT '{}',details jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX report_time ON reports(created_at);
CREATE INDEX report_dedupe ON reports(session_token,onset_date,created_at DESC);
CREATE INDEX reports_geo ON reports(state,city);
CREATE INDEX reports_drug_time ON reports(drug_id,created_at);
CREATE TABLE report_drugs(report_id text REFERENCES reports ON DELETE CASCADE,drug_id text REFERENCES drugs,PRIMARY KEY(report_id,drug_id));
CREATE INDEX report_drugs_reverse ON report_drugs(drug_id,report_id);
CREATE TABLE report_symptoms(report_id text REFERENCES reports ON DELETE CASCADE,symptom_id text REFERENCES symptoms,is_known_for_drug boolean NOT NULL,PRIMARY KEY(report_id,symptom_id));
CREATE INDEX symptoms_by_term ON report_symptoms(symptom_id,report_id);
CREATE TABLE signals(
 id text PRIMARY KEY,drug_id text REFERENCES drugs,symptom_id text REFERENCES symptoms,scope_type text NOT NULL CHECK(scope_type IN ('global','age_group','region','sex')),scope_value text NOT NULL DEFAULT 'all',cohort text NOT NULL DEFAULT 'include',
 n_reports integer NOT NULL,prr double precision,prr_chi2 double precision,prr_lower double precision,ror double precision,ror_ci_low double precision,ror_ci_high double precision,ic double precision,ic025 double precision,ebgm double precision,eb05 double precision,anomaly_score double precision,
 novelty text NOT NULL CHECK(novelty IN ('known_on_label','known_sider','unlabelled')),status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','under_review','confirmed','dismissed')),
 first_seen timestamptz,last_updated timestamptz DEFAULT now(),explanation text,evidence_json jsonb NOT NULL DEFAULT '{}',assignee text, UNIQUE(drug_id,symptom_id,scope_type,scope_value,cohort)
);
CREATE INDEX signal_feed ON signals(cohort,status,novelty,prr_lower DESC);
CREATE TABLE signal_reviews(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,signal_id text REFERENCES signals ON DELETE CASCADE,analyst_note text,status text,assignee text,reviewed_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ml_model_registry(name text,version text,metrics_json jsonb NOT NULL,trained_at timestamptz NOT NULL,PRIMARY KEY(name,version));
CREATE TABLE unmapped_brands(id text PRIMARY KEY,brand_name text NOT NULL,country text NOT NULL,created_at timestamptz DEFAULT now(),resolved_brand_id text REFERENCES brands);
CREATE TABLE source_lineage(id text PRIMARY KEY,detail jsonb NOT NULL);
