-- #1551-#1553, #1556: one append-only history per institutional report, and one per run with a recorded error.
-- Nothing here sends or publishes. The triggers repeat the rules a direct writer could skip, except
-- who that writer claims to be and whether a person still has access: the service checks both.
CREATE TABLE "domain_report_records" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"report_id" text NOT NULL,
	"sequence" integer NOT NULL,
	"kind" text NOT NULL,
	"actor_id" uuid NOT NULL REFERENCES "users"("id"),
	"record" jsonb,
	"record_digest" text NOT NULL,
	"previous_digest" text,
	"subject_digest" text,
	"copy_id" uuid,
	"outcome" text,
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_report_record_sequence" UNIQUE("organization_id","report_id","sequence"),
	CONSTRAINT "domain_report_record_idempotency" UNIQUE("organization_id","actor_id","idempotency_key"),
	CONSTRAINT "domain_report_record_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "domain_projects"("organization_id","id"),
	CONSTRAINT "domain_report_record_shape" CHECK (
		"sequence" > 0 AND "report_id" ~ '^[A-Za-z0-9_-]{1,128}$' AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$'
		AND "record_digest" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$'
		AND ("previous_digest" IS NULL) = ("sequence" = 1) AND ("previous_digest" IS NULL OR "previous_digest" ~ '^[0-9a-f]{64}$')
		AND "kind" IN ('issue','review','withdrawal','copy','copy_review','revocation','opening','acknowledgment','question','hold','release')
		AND ("subject_digest" IS NULL OR "subject_digest" ~ '^[0-9a-f]{64}$')
		AND ("kind" IN ('issue','review','copy','copy_review','opening','hold','release')) = ("subject_digest" IS NOT NULL)
		AND ("kind" IN ('copy','copy_review','revocation','opening','acknowledgment')) = ("copy_id" IS NOT NULL)
		AND ("kind" IN ('copy_review','opening')) = ("outcome" IS NOT NULL)
		AND ("kind" <> 'copy_review' OR "outcome" IN ('approve','reject'))
		AND ("record" IS NULL OR jsonb_typeof("record") = 'object'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "domain_report_record_copy" ON "domain_report_records" ("organization_id","copy_id") WHERE "kind" = 'copy';
--> statement-breakpoint
CREATE FUNCTION gefi_report_record_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous domain_report_records;
  issue domain_report_records;
  copy domain_report_records;
BEGIN
  IF NEW.record IS NULL THEN RAISE EXCEPTION 'a report record starts with its content' USING ERRCODE = '23514'; END IF;
  SELECT * INTO previous FROM domain_report_records
    WHERE organization_id = NEW.organization_id AND report_id = NEW.report_id ORDER BY sequence DESC LIMIT 1;
  IF NEW.sequence <> coalesce(previous.sequence, 0) + 1 OR NEW.previous_digest IS DISTINCT FROM previous.record_digest THEN
    RAISE EXCEPTION 'report history is sequential' USING ERRCODE = '23505';
  END IF;
  IF previous.id IS NOT NULL AND previous.project_id <> NEW.project_id THEN
    RAISE EXCEPTION 'a report stays in its project' USING ERRCODE = '23514';
  END IF;
  -- Error holds have their own history and alternate: hold, release, hold.
  IF NEW.kind IN ('hold','release') THEN
    IF (previous.id IS NULL AND NEW.kind <> 'hold') OR (previous.id IS NOT NULL AND (previous.kind NOT IN ('hold','release') OR previous.kind = NEW.kind
      OR previous.subject_digest <> NEW.subject_digest)) THEN
      RAISE EXCEPTION 'a release follows a hold on the same run' USING ERRCODE = '23514';
    END IF;
    IF NEW.kind = 'release' AND previous.actor_id = NEW.actor_id THEN
      RAISE EXCEPTION 'a hold is released by another person' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF (previous.id IS NULL AND NEW.kind <> 'issue') OR previous.kind IN ('hold','release') THEN
    RAISE EXCEPTION 'report history starts with an issue' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO issue FROM domain_report_records WHERE organization_id = NEW.organization_id
    AND report_id = NEW.report_id AND kind = 'issue' ORDER BY sequence DESC LIMIT 1;
  IF NEW.kind IN ('issue','review','withdrawal','copy','question') AND EXISTS (SELECT 1 FROM domain_report_records w
      WHERE w.organization_id = NEW.organization_id AND w.report_id = NEW.report_id AND w.kind = 'withdrawal') THEN
    RAISE EXCEPTION 'the report was withdrawn' USING ERRCODE = '23514';
  END IF;
  -- #1558: whoever asked a question cannot be the one who settles it.
  IF NEW.kind = 'question' AND NEW.record->>'kind' = 'resolve' AND NOT EXISTS (SELECT 1 FROM domain_report_records asked
      WHERE asked.organization_id = NEW.organization_id AND asked.report_id = NEW.report_id AND asked.kind = 'question'
      AND asked.record->>'kind' = 'open' AND asked.record->>'threadId' = NEW.record->>'threadId' AND asked.actor_id <> NEW.actor_id) THEN
    RAISE EXCEPTION 'a question is settled by another person' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'review' AND NEW.subject_digest IS DISTINCT FROM issue.subject_digest THEN
    RAISE EXCEPTION 'a review names the current revision' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind IN ('review','copy_review') AND NOT coalesce(issue.record->'reviewerIds' ? NEW.actor_id::text, false) THEN
    RAISE EXCEPTION 'only a member of the panel decides' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind IN ('review','copy_review') AND EXISTS (SELECT 1 FROM domain_report_records author WHERE author.organization_id = NEW.organization_id
      AND author.report_id = NEW.report_id AND author.kind = 'issue' AND author.actor_id = NEW.actor_id) THEN
    RAISE EXCEPTION 'a report review needs a person who did not prepare it' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind IN ('copy_review','revocation','opening','acknowledgment') THEN
    SELECT * INTO copy FROM domain_report_records WHERE organization_id = NEW.organization_id
      AND report_id = NEW.report_id AND kind = 'copy' AND copy_id = NEW.copy_id;
    IF copy.id IS NULL OR (NEW.subject_digest IS NOT NULL AND NEW.subject_digest <> copy.subject_digest) THEN
      RAISE EXCEPTION 'the record names no copy of this report' USING ERRCODE = '23514';
    END IF;
    IF NEW.kind = 'copy_review' AND (copy.actor_id = NEW.actor_id OR copy.record->'policy'->>'recipientId' = NEW.actor_id::text) THEN
      RAISE EXCEPTION 'a copy is approved by neither its preparer nor its recipient' USING ERRCODE = '23514';
    END IF;
    IF NEW.kind IN ('opening','acknowledgment') AND copy.record->'policy'->>'recipientId' IS DISTINCT FROM NEW.actor_id::text THEN
      RAISE EXCEPTION 'only the named recipient opens a copy' USING ERRCODE = '23514';
    END IF;
    IF NEW.kind = 'opening' AND NEW.outcome = 'served' AND (copy.sequence < issue.sequence
      OR greatest(NEW.created_at, now()) >= (copy.record->'policy'->>'expiresAt')::timestamptz
      OR EXISTS (SELECT 1 FROM domain_report_records stop WHERE stop.organization_id = NEW.organization_id AND stop.report_id = NEW.report_id
        AND (stop.kind = 'withdrawal' OR (stop.kind = 'revocation' AND stop.copy_id = NEW.copy_id)))
      OR NOT EXISTS (SELECT 1 FROM domain_report_records ok WHERE ok.organization_id = NEW.organization_id AND ok.report_id = NEW.report_id
        AND ok.kind = 'copy_review' AND ok.copy_id = NEW.copy_id AND ok.outcome = 'approve')
      -- A reviewer whose latest decision is a rejection, or an open error in the run, stops it too.
      OR EXISTS (SELECT 1 FROM (SELECT DISTINCT ON (actor_id) outcome FROM domain_report_records WHERE organization_id = NEW.organization_id
        AND report_id = NEW.report_id AND kind = 'copy_review' AND copy_id = NEW.copy_id ORDER BY actor_id, sequence DESC) latest WHERE latest.outcome = 'reject')
      OR EXISTS (SELECT 1 FROM domain_report_records held WHERE held.organization_id = NEW.organization_id AND held.project_id = NEW.project_id
        AND held.kind = 'hold' AND held.subject_digest = issue.record->>'sourceDigest' AND NOT EXISTS (SELECT 1 FROM domain_report_records later
          WHERE later.organization_id = held.organization_id AND later.report_id = held.report_id AND later.sequence > held.sequence))) THEN
      RAISE EXCEPTION 'a copy is served only while it is approved and current' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_report_record_rules BEFORE INSERT ON domain_report_records
  FOR EACH ROW EXECUTE FUNCTION gefi_report_record_rules();
--> statement-breakpoint
CREATE TRIGGER domain_report_record_owner BEFORE INSERT ON domain_report_records
  FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
-- #1257: retention deletes content and keeps digests and audit facts. The only permitted change is the operator role
-- clearing "record"; whether that is due is decided outside the database.
CREATE FUNCTION gefi_report_record_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_user = 'gefi_operator' AND OLD.record IS NOT NULL AND NEW.record IS NULL
    AND to_jsonb(NEW) - 'record' = to_jsonb(OLD) - 'record' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'report history is append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_report_record_history BEFORE UPDATE OR DELETE ON domain_report_records
  FOR EACH ROW EXECUTE FUNCTION gefi_report_record_history();
--> statement-breakpoint
ALTER TABLE domain_report_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_report_records FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_report_records
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
