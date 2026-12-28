-- #1555: requests for evidence in the control register. A request names a control, the evidence, a person and a due day.
-- Whether it is answered, late or open again is worked out from the same history, and stored nowhere.
ALTER TABLE "domain_control_records" DROP CONSTRAINT "domain_control_record_shape";
--> statement-breakpoint
ALTER TABLE "domain_control_records" ADD CONSTRAINT "domain_control_record_shape" CHECK (
		"sequence" > 0 AND "subject_id" ~ '^[A-Za-z0-9_-]{1,128}$' AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$'
		AND "record_digest" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$'
		AND ("previous_digest" IS NULL) = ("sequence" = 1) AND ("previous_digest" IS NULL OR "previous_digest" ~ '^[0-9a-f]{64}$')
		AND "kind" IN ('obligation','control','evidence','evidence_withdrawal','test','exception','case_step','grant','request')
		AND ("kind" IN ('evidence','evidence_withdrawal','exception')) = ("outcome" IS NULL)
		AND ("kind" <> 'obligation' OR "outcome" IN ('in_scope','excluded','unknown'))
		AND ("kind" <> 'control' OR "outcome" ~ '^[A-Za-z0-9_-]{1,128}$')
		AND ("kind" <> 'test' OR "outcome" IN ('passed','failed'))
		AND ("kind" <> 'case_step' OR "outcome" IN ('contain','remediate','retest','close'))
		AND ("kind" <> 'grant' OR "outcome" IN ('granted','revoked'))
		AND ("kind" <> 'request' OR "outcome" IN ('asked','withdrawn'))
		AND ("record" IS NULL OR jsonb_typeof("record") = 'object'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION gefi_control_record_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous domain_control_records;
  definition jsonb;
BEGIN
  IF NEW.record IS NULL THEN RAISE EXCEPTION 'a control record starts with its content' USING ERRCODE = '23514'; END IF;
  SELECT * INTO previous FROM domain_control_records
    WHERE organization_id = NEW.organization_id AND project_id = NEW.project_id ORDER BY sequence DESC LIMIT 1;
  IF NEW.sequence <> coalesce(previous.sequence, 0) + 1 OR NEW.previous_digest IS DISTINCT FROM previous.record_digest THEN
    RAISE EXCEPTION 'control history is sequential' USING ERRCODE = '23505';
  END IF;
  IF NEW.kind NOT IN ('obligation','control','grant') AND NOT EXISTS (SELECT 1 FROM domain_control_records defined
      WHERE defined.organization_id = NEW.organization_id AND defined.project_id = NEW.project_id AND defined.kind = 'control' AND defined.subject_id = NEW.subject_id) THEN
    RAISE EXCEPTION 'a control record names a defined control' USING ERRCODE = '23514';
  END IF;
  -- "outcome" of a control row is its owner. Nobody who ever owned a control tests, excepts, retests or closes it.
  IF (NEW.kind IN ('test','exception') OR (NEW.kind = 'case_step' AND NEW.outcome IN ('retest','close'))) AND EXISTS (SELECT 1 FROM domain_control_records owned
      WHERE owned.organization_id = NEW.organization_id AND owned.project_id = NEW.project_id AND owned.kind = 'control' AND owned.subject_id = NEW.subject_id AND owned.outcome = NEW.actor_id::text) THEN
    RAISE EXCEPTION 'a control needs a person who never owned it' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'grant' AND NEW.subject_id = NEW.actor_id::text THEN
    RAISE EXCEPTION 'nobody grants access to themselves' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'request' AND NEW.outcome = 'asked' THEN
    -- The control needs this evidence now, and the person asked can put it on file.
    SELECT record->'definition' INTO definition FROM domain_control_records defined WHERE defined.organization_id = NEW.organization_id
      AND defined.project_id = NEW.project_id AND defined.kind = 'control' AND defined.subject_id = NEW.subject_id ORDER BY defined.sequence DESC LIMIT 1;
    IF NOT coalesce(definition->'requiredEvidence' ? (NEW.record->>'evidenceId'), false) THEN
      RAISE EXCEPTION 'a request names evidence that the control needs' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.organization_id = NEW.organization_id
        AND m.user_id::text = NEW.record->>'assigneeId' AND m.removed_at IS NULL AND u.disabled_at IS NULL) THEN
      RAISE EXCEPTION 'a request names a current member' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.kind = 'request' AND NEW.outcome = 'withdrawn' AND NOT EXISTS (SELECT 1 FROM domain_control_records asked
      WHERE asked.organization_id = NEW.organization_id AND asked.project_id = NEW.project_id AND asked.kind = 'request' AND asked.outcome = 'asked'
      AND asked.subject_id = NEW.subject_id AND 'request-' || asked.sequence = NEW.record->>'requestId') THEN
    RAISE EXCEPTION 'only a recorded request is withdrawn' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- #1518: after an organization's cutoff (migration 0079), a record that starts work, shares something or gives access is refused.
DROP TRIGGER gefi_refuse_new_work ON "domain_control_records";
--> statement-breakpoint
CREATE TRIGGER gefi_refuse_new_work AFTER INSERT ON "domain_control_records" FOR EACH ROW
  WHEN ((NEW.kind = 'grant' AND NEW.outcome = 'granted') OR (NEW.kind = 'request' AND NEW.outcome = 'asked')) EXECUTE FUNCTION gefi_refuse_new_work();
