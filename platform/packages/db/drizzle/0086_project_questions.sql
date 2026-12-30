-- #1558: questions about one cash result or one funding application. Reports keep theirs with the report.
-- One append-only history for each object. What a question stops is worked out again on every read.
CREATE TABLE "domain_project_questions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" text NOT NULL,
	"sequence" integer NOT NULL,
	"record" jsonb,
	"previous_digest" text,
	"record_digest" text NOT NULL,
	"actor_id" uuid NOT NULL REFERENCES "users"("id"),
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_project_question_version" UNIQUE("organization_id","project_id","subject_type","subject_id","sequence"),
	CONSTRAINT "domain_project_question_idempotency" UNIQUE("organization_id","actor_id","idempotency_key"),
	CONSTRAINT "domain_project_question_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "domain_projects"("organization_id","id"),
	CONSTRAINT "domain_project_question_shape" CHECK (
		"subject_type" IN ('cash_result','funding_application') AND "sequence" > 0 AND ("sequence" = 1) = ("previous_digest" IS NULL)
		AND ("record" IS NULL OR jsonb_typeof("record") = 'object')
		AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$' AND "record_digest" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE FUNCTION gefi_project_question_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prior domain_project_questions%ROWTYPE;
  opened jsonb;
BEGIN
  IF NOT (gefi_award_record_person(NEW.organization_id, NEW.project_id, NEW.actor_id, 'evidence:write', NEW.created_at)
      OR gefi_award_record_person(NEW.organization_id, NEW.project_id, NEW.actor_id, 'results:review', NEW.created_at)) THEN
    RAISE EXCEPTION 'this person may not take part in questions of this project' USING ERRCODE = '23514';
  END IF;
  IF NEW.record IS NULL OR NEW.record->>'actorId' IS DISTINCT FROM NEW.actor_id::text THEN
    RAISE EXCEPTION 'a question record names its own author' USING ERRCODE = '23514';
  END IF;
  IF NOT (CASE NEW.subject_type
      WHEN 'cash_result' THEN EXISTS (SELECT 1 FROM domain_cash_runs r WHERE r.organization_id = NEW.organization_id AND r.project_id = NEW.project_id AND r.id::text = NEW.subject_id)
      ELSE EXISTS (SELECT 1 FROM domain_funding_records f WHERE f.organization_id = NEW.organization_id AND f.project_id = NEW.project_id AND f.application_id = NEW.subject_id) END) THEN
    RAISE EXCEPTION 'a question is about a stored object of its project' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO prior FROM domain_project_questions q WHERE q.organization_id = NEW.organization_id AND q.project_id = NEW.project_id
    AND q.subject_type = NEW.subject_type AND q.subject_id = NEW.subject_id ORDER BY q.sequence DESC LIMIT 1;
  IF NEW.sequence <> 1 + coalesce(prior.sequence, 0) OR NEW.previous_digest IS DISTINCT FROM prior.record_digest THEN
    RAISE EXCEPTION 'a question record follows the last one' USING ERRCODE = '23514';
  END IF;
  IF NEW.record->>'kind' = 'resolve' THEN
    SELECT q.record INTO opened FROM domain_project_questions q WHERE q.organization_id = NEW.organization_id AND q.project_id = NEW.project_id
      AND q.subject_type = NEW.subject_type AND q.subject_id = NEW.subject_id AND q.record->>'kind' = 'open' AND q.record->>'threadId' = NEW.record->>'threadId';
    IF opened IS NULL OR opened->>'actorId' = NEW.actor_id::text THEN
      RAISE EXCEPTION 'nobody settles their own question' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_project_question_rules BEFORE INSERT ON domain_project_questions FOR EACH ROW EXECUTE FUNCTION gefi_project_question_rules();
--> statement-breakpoint
CREATE FUNCTION gefi_project_question_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_user = 'gefi_operator' AND OLD.record IS NOT NULL AND NEW.record IS NULL
    AND to_jsonb(NEW) - 'record' = to_jsonb(OLD) - 'record' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'project questions are append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_project_question_history BEFORE UPDATE OR DELETE ON domain_project_questions FOR EACH ROW EXECUTE FUNCTION gefi_project_question_history();
--> statement-breakpoint
ALTER TABLE domain_project_questions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_project_questions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_project_questions
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
