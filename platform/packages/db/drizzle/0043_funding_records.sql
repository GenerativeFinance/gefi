-- #1569-#1573: one append-only history per grant application: package, notice check, review, export, submission,
-- obligation. Nothing here submits, pays or changes cash. The triggers repeat the rules a direct writer could skip.
CREATE TABLE "domain_funding_records" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"application_id" text NOT NULL,
	"sequence" integer NOT NULL,
	"kind" text NOT NULL,
	"actor_id" uuid NOT NULL REFERENCES "users"("id"),
	"record" jsonb,
	"record_digest" text NOT NULL,
	"previous_digest" text,
	"package_digest" text,
	"decision" text,
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_funding_record_sequence" UNIQUE("organization_id","application_id","sequence"),
	CONSTRAINT "domain_funding_record_idempotency" UNIQUE("organization_id","actor_id","idempotency_key"),
	CONSTRAINT "domain_funding_record_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "domain_projects"("organization_id","id"),
	CONSTRAINT "domain_funding_record_shape" CHECK (
		"sequence" > 0 AND "application_id" ~ '^[A-Za-z0-9_-]{1,128}$' AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$'
		AND "record_digest" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$'
		AND ("previous_digest" IS NULL) = ("sequence" = 1) AND ("previous_digest" IS NULL OR "previous_digest" ~ '^[0-9a-f]{64}$')
		AND ("package_digest" IS NULL OR "package_digest" ~ '^[0-9a-f]{64}$')
		AND "kind" IN ('package','notice','review','export','withdrawal','submission','obligations','obligation')
		AND ("kind" IN ('package','review','export')) = ("package_digest" IS NOT NULL)
		AND ("kind" = 'review') = ("decision" IS NOT NULL) AND ("decision" IS NULL OR "decision" IN ('approve','reject'))
		AND ("record" IS NULL OR jsonb_typeof("record") = 'object'))
);
--> statement-breakpoint
CREATE FUNCTION gefi_funding_record_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous domain_funding_records;
  package domain_funding_records;
  review domain_funding_records;
BEGIN
  IF NEW.record IS NULL THEN RAISE EXCEPTION 'a funding record starts with its content' USING ERRCODE = '23514'; END IF;
  SELECT * INTO previous FROM domain_funding_records
    WHERE organization_id = NEW.organization_id AND application_id = NEW.application_id ORDER BY sequence DESC LIMIT 1;
  IF NEW.sequence <> coalesce(previous.sequence, 0) + 1 OR NEW.previous_digest IS DISTINCT FROM previous.record_digest THEN
    RAISE EXCEPTION 'funding history is sequential' USING ERRCODE = '23505';
  END IF;
  IF previous.id IS NULL AND NEW.kind <> 'package' THEN
    RAISE EXCEPTION 'funding history starts with a package' USING ERRCODE = '23514';
  END IF;
  IF previous.id IS NOT NULL AND previous.project_id <> NEW.project_id THEN
    RAISE EXCEPTION 'a funding application stays in its project' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind IN ('review','export') THEN
    SELECT * INTO package FROM domain_funding_records WHERE organization_id = NEW.organization_id
      AND application_id = NEW.application_id AND kind = 'package' ORDER BY sequence DESC LIMIT 1;
    IF NEW.package_digest IS DISTINCT FROM package.package_digest THEN
      RAISE EXCEPTION 'funding record names another package' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.kind = 'review' AND EXISTS (SELECT 1 FROM domain_funding_records author WHERE author.organization_id = NEW.organization_id
      AND author.application_id = NEW.application_id AND author.kind = 'package' AND author.actor_id = NEW.actor_id) THEN
    RAISE EXCEPTION 'a funding review needs a person who did not prepare the package' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'export' THEN
    SELECT * INTO review FROM domain_funding_records WHERE organization_id = NEW.organization_id
      AND application_id = NEW.application_id AND kind = 'review' AND sequence > package.sequence ORDER BY sequence DESC LIMIT 1;
    IF review.decision IS DISTINCT FROM 'approve' THEN
      RAISE EXCEPTION 'a funding export needs an approved package' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_funding_record_rules BEFORE INSERT ON domain_funding_records
  FOR EACH ROW EXECUTE FUNCTION gefi_funding_record_rules();
--> statement-breakpoint
CREATE TRIGGER domain_funding_record_owner BEFORE INSERT ON domain_funding_records
  FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
-- #1257: retention deletes content and keeps digests and audit facts. The only permitted change is the operator role
-- clearing "record"; whether that is due is decided outside the database.
CREATE FUNCTION gefi_funding_record_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_user = 'gefi_operator' AND OLD.record IS NOT NULL AND NEW.record IS NULL
    AND to_jsonb(NEW) - 'record' = to_jsonb(OLD) - 'record' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'funding history is append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_funding_record_history BEFORE UPDATE OR DELETE ON domain_funding_records
  FOR EACH ROW EXECUTE FUNCTION gefi_funding_record_history();
--> statement-breakpoint
ALTER TABLE domain_funding_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_funding_records FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_funding_records
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
