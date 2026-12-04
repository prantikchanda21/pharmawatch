-- Live FDA label lookups (openFDA drug/label). One row per ingredient.
CREATE TABLE IF NOT EXISTS label_cache(
 drug_id text PRIMARY KEY REFERENCES drugs,
 status text NOT NULL CHECK(status IN ('found','not_found','error')),
 set_id text,
 title text,
 matched integer NOT NULL DEFAULT 0,
 fetched_at timestamptz NOT NULL DEFAULT now()
);
