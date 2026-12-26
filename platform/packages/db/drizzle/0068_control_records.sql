-- #1555: one append-only history per project of obligations, controls, evidence, tests, exceptions, remediation steps and
-- restricted readers. The triggers repeat the rules a direct writer could skip.
CREATE TABLE "domain_control_records" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"sequence" integer NOT NULL,
	"kind" text NOT NULL,
	"subject_id" text NOT NULL,
	"outcome" text,
	"actor_id" uuid NOT NULL REFERENCES "users"("id"),
	"record" jsonb,
	"record_digest" text NOT NULL,
	"previous_digest" text,
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_control_record_sequence" UNIQUE("organization_id","project_id","sequence"),
	CONSTRAINT "domain_control_record_idempotency" UNIQUE("organization_id","actor_id","idempotency_key"),
	CONSTRAINT "domain_control_record_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "domain_projects"("organization_id","id"),
	CONSTRAINT "domain_control_record_shape" CHECK (
		"sequence" > 0 AND "subject_id" ~ '^[A-Za-z0-9_-]{1,128}$' AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$'
		AND "record_digest" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$'
		AND ("previous_digest" IS NULL) = ("sequence" = 1) AND ("previous_digest" IS NULL OR "previous_digest" ~ '^[0-9a-f]{64}$')
		AND "kind" IN ('obligation','control','evidence','evidence_withdrawal','test','exception','case_step','grant')
		AND ("kind" IN ('evidence','evidence_withdrawal','exception')) = ("outcome" IS NULL)
		AND ("kind" <> 'obligation' OR "outcome" IN ('in_scope','excluded','unknown'))
		AND ("kind" <> 'control' OR "outcome" ~ '^[A-Za-z0-9_-]{1,128}$')
		AND ("kind" <> 'test' OR "outcome" IN ('passed','failed'))
		AND ("kind" <> 'case_step' OR "outcome" IN ('contain','remediate','retest','close'))
		AND ("kind" <> 'grant' OR "outcome" IN ('granted','revoked'))
		AND ("record" IS NULL OR jsonb_typeof("record") = 'object'))
);
--> statement-breakpoint
CREATE FUNCTION gefi_control_record_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous domain_control_records;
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
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_control_record_rules BEFORE INSERT ON domain_control_records
  FOR EACH ROW EXECUTE FUNCTION gefi_control_record_rules();
--> statement-breakpoint
CREATE TRIGGER domain_control_record_owner BEFORE INSERT ON domain_control_records
  FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
-- #1257: retention deletes content and keeps digests and audit facts. The only permitted change is the operator role
-- clearing "record"; whether that is due is decided outside the database.
CREATE FUNCTION gefi_control_record_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_user = 'gefi_operator' AND OLD.record IS NOT NULL AND NEW.record IS NULL
    AND to_jsonb(NEW) - 'record' = to_jsonb(OLD) - 'record' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'control history is append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_control_record_history BEFORE UPDATE OR DELETE ON domain_control_records
  FOR EACH ROW EXECUTE FUNCTION gefi_control_record_history();
--> statement-breakpoint
ALTER TABLE domain_control_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_control_records FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_control_records
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
