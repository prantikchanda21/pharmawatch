CREATE TABLE dashboard_revision(id integer PRIMARY KEY CHECK(id=1),database_id uuid NOT NULL DEFAULT gen_random_uuid(),revision bigint NOT NULL DEFAULT 0);
INSERT INTO dashboard_revision(id) VALUES (1);
CREATE FUNCTION advance_dashboard_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE dashboard_revision SET revision=revision+1 WHERE id=1;
 RETURN NULL;
END $$;
CREATE TRIGGER report_revision AFTER INSERT OR UPDATE OR DELETE ON reports FOR EACH STATEMENT EXECUTE FUNCTION advance_dashboard_revision();
CREATE TRIGGER signal_revision AFTER INSERT OR UPDATE OR DELETE ON signals FOR EACH STATEMENT EXECUTE FUNCTION advance_dashboard_revision();
CREATE TRIGGER mapping_revision AFTER INSERT OR UPDATE OR DELETE ON unmapped_brands FOR EACH STATEMENT EXECUTE FUNCTION advance_dashboard_revision();
