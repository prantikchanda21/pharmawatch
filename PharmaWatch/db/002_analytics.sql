-- One report contributes to exactly one daily cell even for combination products.
CREATE TABLE IF NOT EXISTS report_daily_summary (
  day date NOT NULL, age_group text NOT NULL, state text NOT NULL, sex text NOT NULL,
  is_simulated boolean NOT NULL, n bigint NOT NULL,
  PRIMARY KEY(day,age_group,state,sex,is_simulated)
);
INSERT INTO report_daily_summary(day,age_group,state,sex,is_simulated,n)
SELECT (created_at AT TIME ZONE 'UTC')::date,coalesce(age_group,'Unknown'),coalesce(state,'Unknown'),coalesce(sex,'Unknown'),is_simulated,count(*)
FROM reports GROUP BY 1,2,3,4,5
ON CONFLICT(day,age_group,state,sex,is_simulated) DO UPDATE SET n=excluded.n;
CREATE OR REPLACE FUNCTION update_report_daily_summary() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN
    UPDATE report_daily_summary SET n=n-1 WHERE
      day=(old.created_at AT TIME ZONE 'UTC')::date AND age_group=coalesce(old.age_group,'Unknown')
      AND state=coalesce(old.state,'Unknown') AND sex=coalesce(old.sex,'Unknown') AND is_simulated=old.is_simulated;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    INSERT INTO report_daily_summary(day,age_group,state,sex,is_simulated,n) VALUES
      ((new.created_at AT TIME ZONE 'UTC')::date,coalesce(new.age_group,'Unknown'),coalesce(new.state,'Unknown'),coalesce(new.sex,'Unknown'),new.is_simulated,1)
    ON CONFLICT(day,age_group,state,sex,is_simulated) DO UPDATE SET n=report_daily_summary.n+1;
  END IF;
  RETURN NULL;
END
$fn$;
DROP TRIGGER IF EXISTS report_daily_changes ON reports;
CREATE TRIGGER report_daily_changes AFTER INSERT OR DELETE OR UPDATE OF created_at,age_group,state,sex,is_simulated ON reports
FOR EACH ROW EXECUTE FUNCTION update_report_daily_summary();
CREATE INDEX IF NOT EXISTS idx_signals_feed ON signals (cohort,status,prr DESC);
CREATE INDEX IF NOT EXISTS idx_report_drugs_by_ingredient ON report_drugs(drug_id,report_id);
CREATE INDEX IF NOT EXISTS idx_report_symptoms_by_term ON report_symptoms(symptom_id,report_id);
