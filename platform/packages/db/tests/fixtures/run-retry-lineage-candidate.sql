-- Cross-run lineage-table candidate for #113 (not chosen: the 2026-12-10 decision is same-run retry).
-- NOT a migration: tests apply it to a disposable database only.
-- One row says "attempt (run_id, attempt_id) retries attempt (retry_of_run_id, retry_of_attempt_id)" across runs.
-- Composite foreign keys keep both attempts in the same organization and project; ids are the stored attempt ids.
CREATE TABLE domain_run_retries (
  organization_id uuid NOT NULL,
  project_id text NOT NULL,
  attempt_id text NOT NULL,
  retry_of_attempt_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, attempt_id),
  CONSTRAINT domain_run_retry_not_self CHECK (attempt_id <> retry_of_attempt_id),
  CONSTRAINT domain_run_retry_attempt FOREIGN KEY (organization_id, attempt_id)
    REFERENCES domain_run_attempts (organization_id, id),
  CONSTRAINT domain_run_retry_predecessor FOREIGN KEY (organization_id, retry_of_attempt_id)
    REFERENCES domain_run_attempts (organization_id, id)
);
--> statement-breakpoint
-- Same project, different run, predecessor strictly older, and append-only.
CREATE FUNCTION domain_run_retry_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE child domain_run_attempts; parent domain_run_attempts;
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'domain_run_retries is append-only' USING ERRCODE = '55000'; END IF;
  SELECT * INTO child FROM domain_run_attempts WHERE organization_id = NEW.organization_id AND id = NEW.attempt_id;
  SELECT * INTO parent FROM domain_run_attempts WHERE organization_id = NEW.organization_id AND id = NEW.retry_of_attempt_id;
  IF child.project_id <> NEW.project_id OR parent.project_id <> NEW.project_id THEN
    RAISE EXCEPTION 'retry_project_mismatch' USING ERRCODE = '23514'; END IF;
  IF child.run_id = parent.run_id THEN
    RAISE EXCEPTION 'retry_same_run_uses_parent_attempt_id' USING ERRCODE = '23514'; END IF;
  IF parent.created_at >= child.created_at THEN
    RAISE EXCEPTION 'retry_predecessor_not_older' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_run_retry_guard BEFORE INSERT OR UPDATE OR DELETE ON domain_run_retries
  FOR EACH ROW EXECUTE FUNCTION domain_run_retry_guard();
