CREATE TABLE IF NOT EXISTS seed_state(id integer PRIMARY KEY CHECK(id=1),digest text NOT NULL);
CREATE TABLE IF NOT EXISTS seed_report_ids(id text PRIMARY KEY REFERENCES reports ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS interaction_snapshot(drug_id text REFERENCES drugs,concomitant_id text REFERENCES drugs,symptom_id text REFERENCES symptoms,n_reports int NOT NULL,ror double precision,ror_ci_low double precision,ror_ci_high double precision,evidence_json jsonb,PRIMARY KEY(drug_id,concomitant_id,symptom_id));
