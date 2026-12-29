-- #1573: the money side of an award: its terms, receipts, costs, what is charged to which award, reports, their reviews and the copies made.
-- One append-only history for each of them. The books are worked out again whenever they are read.
CREATE TABLE "domain_award_records" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"kind" text NOT NULL,
	"subject_id" text NOT NULL,
	"sequence" integer NOT NULL,
	"record" jsonb NOT NULL,
	"record_digest" text NOT NULL,
	"actor_id" uuid NOT NULL REFERENCES "users"("id"),
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_award_record_version" UNIQUE("organization_id","project_id","kind","subject_id","sequence"),
	CONSTRAINT "domain_award_record_idempotency" UNIQUE("organization_id","actor_id","idempotency_key"),
	CONSTRAINT "domain_award_record_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "domain_projects"("organization_id","id"),
	CONSTRAINT "domain_award_record_shape" CHECK (
		"kind" IN ('terms','receipt','expense','charge','report','review','copy') AND "sequence" > 0 AND jsonb_typeof("record") = 'object'
		-- Until counsel has reviewed which funders an institution may work with (#1566), a recipient is fictional.
		AND ("kind" <> 'copy' OR coalesce("record"->>'recipientId', '') ~ '^(fictional|synthetic)-')
		AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$' AND "record_digest" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE FUNCTION gefi_award_record_person(organization uuid, project text, person uuid, permission text, at timestamp with time zone) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.organization_id = organization
      AND m.user_id = person AND m.removed_at IS NULL AND u.disabled_at IS NULL)
    AND EXISTS (SELECT 1 FROM domain_project_grants g WHERE g.organization_id = organization AND g.project_id = project AND g.user_id = person
      AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at > at) AND g.permissions @> ARRAY['runs:read','evidence:read',permission])
$$;
--> statement-breakpoint
CREATE FUNCTION gefi_award_record_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  report domain_award_records%ROWTYPE;
BEGIN
  IF NOT gefi_award_record_person(NEW.organization_id, NEW.project_id, NEW.actor_id,
      CASE WHEN NEW.kind = 'review' THEN 'results:review' ELSE 'evidence:write' END, NEW.created_at) THEN
    RAISE EXCEPTION 'this person may not record this for the awards of this project' USING ERRCODE = '23514';
  END IF;
  IF NEW.sequence <> 1 + coalesce((SELECT max(sequence) FROM domain_award_records WHERE organization_id = NEW.organization_id
      AND project_id = NEW.project_id AND kind = NEW.kind AND subject_id = NEW.subject_id), 0) THEN
    RAISE EXCEPTION 'a new version follows the last one' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind IN ('review','copy') THEN
    -- Both are about the exact last version of a stored report.
    SELECT * INTO report FROM domain_award_records r WHERE r.organization_id = NEW.organization_id AND r.project_id = NEW.project_id
      AND r.kind = 'report' AND r.subject_id = NEW.subject_id ORDER BY r.sequence DESC LIMIT 1;
    IF report.id IS NULL OR report.sequence IS DISTINCT FROM (NEW.record->>'version')::integer
        OR report.record->>'packSha256' IS DISTINCT FROM NEW.record->>'packSha256' THEN
      RAISE EXCEPTION 'a review or a copy names the last version of a report' USING ERRCODE = '23514';
    END IF;
    IF NEW.kind = 'review' AND (report.actor_id = NEW.actor_id OR report.record->'authorIds' ? NEW.actor_id::text) THEN
      RAISE EXCEPTION 'nobody reviews a report with their own entries' USING ERRCODE = '23514';
    END IF;
    IF NEW.kind = 'copy' AND coalesce((SELECT v.record->>'decision' FROM domain_award_records v WHERE v.organization_id = NEW.organization_id
        AND v.project_id = NEW.project_id AND v.kind = 'review' AND v.subject_id = NEW.subject_id
        AND (v.record->>'version')::integer = report.sequence ORDER BY v.sequence DESC LIMIT 1), '') <> 'approve' THEN
      RAISE EXCEPTION 'only an approved report is copied' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_award_record_rules BEFORE INSERT ON domain_award_records FOR EACH ROW EXECUTE FUNCTION gefi_award_record_rules();
--> statement-breakpoint
CREATE FUNCTION gefi_award_record_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'award records are append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_award_record_history BEFORE UPDATE OR DELETE ON domain_award_records FOR EACH ROW EXECUTE FUNCTION gefi_award_record_history();
--> statement-breakpoint
ALTER TABLE domain_award_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_award_records FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_award_records
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
--> statement-breakpoint
-- #1518: after an organization's cutoff (migration 0079), a record that starts work, shares something or gives access is refused.
CREATE TRIGGER gefi_refuse_new_work AFTER INSERT ON "domain_award_records" FOR EACH ROW
  WHEN (NEW.kind = 'copy') EXECUTE FUNCTION gefi_refuse_new_work();
