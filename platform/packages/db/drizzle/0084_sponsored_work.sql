-- #1570: research sponsorships and task bounties: their terms, what people did, and the amounts that documents prove.
-- One append-only history for each of them. What somebody may do next is worked out again on every read.
CREATE TABLE "domain_sponsored_records" (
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
	CONSTRAINT "domain_sponsored_record_version" UNIQUE("organization_id","project_id","kind","subject_id","sequence"),
	CONSTRAINT "domain_sponsored_record_idempotency" UNIQUE("organization_id","actor_id","idempotency_key"),
	CONSTRAINT "domain_sponsored_record_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "domain_projects"("organization_id","id"),
	CONSTRAINT "domain_sponsored_record_shape" CHECK (
		"kind" IN ('offer','work','amount') AND "sequence" > 0 AND jsonb_typeof("record") = 'object'
		AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$' AND "record_digest" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE FUNCTION gefi_sponsored_record_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  step jsonb := NEW.record->'event';
  terms jsonb;
  about text := CASE WHEN NEW.kind = 'amount' THEN NEW.record->>'offerId' ELSE NEW.subject_id END;
BEGIN
  IF NOT gefi_award_record_person(NEW.organization_id, NEW.project_id, NEW.actor_id,
      CASE WHEN NEW.kind = 'work' AND step->>'kind' IN ('decide','declare_conflict') THEN 'results:review' ELSE 'evidence:write' END, NEW.created_at) THEN
    RAISE EXCEPTION 'this person may not record this for the sponsored work of this project' USING ERRCODE = '23514';
  END IF;
  IF NEW.sequence <> 1 + coalesce((SELECT max(sequence) FROM domain_sponsored_records WHERE organization_id = NEW.organization_id
      AND project_id = NEW.project_id AND kind = NEW.kind AND subject_id = NEW.subject_id), 0) THEN
    RAISE EXCEPTION 'a new version follows the last one' USING ERRCODE = '23514';
  END IF;
  SELECT r.record INTO terms FROM domain_sponsored_records r WHERE r.organization_id = NEW.organization_id AND r.project_id = NEW.project_id
    AND r.kind = 'offer' AND r.subject_id = about ORDER BY r.sequence DESC LIMIT 1;
  IF NEW.kind = 'offer' THEN
    IF NEW.record->>'sponsorId' IS DISTINCT FROM NEW.actor_id::text OR (terms IS NOT NULL AND terms->>'sponsorId' IS DISTINCT FROM NEW.actor_id::text) THEN
      RAISE EXCEPTION 'only the sponsor writes the terms' USING ERRCODE = '23514';
    END IF;
    IF NEW.record->>'reviewerId' = NEW.actor_id::text OR NEW.record->'invitedContributorIds' ? (NEW.record->>'reviewerId') OR NEW.record->'invitedContributorIds' ? NEW.actor_id::text THEN
      RAISE EXCEPTION 'sponsor, reviewer and contributors are different people' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF terms IS NULL THEN RAISE EXCEPTION 'there is no such offer' USING ERRCODE = '23514'; END IF;
  IF NEW.kind = 'amount' THEN
    IF NEW.record->>'kind' = 'commitment' AND terms->>'sponsorId' IS DISTINCT FROM NEW.actor_id::text THEN
      RAISE EXCEPTION 'only the sponsor records a commitment' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF step->>'actorId' IS DISTINCT FROM NEW.actor_id::text OR (NEW.record->>'termsVersion')::integer IS DISTINCT FROM (terms->>'revision')::integer THEN
    RAISE EXCEPTION 'a step names its own author and the current terms' USING ERRCODE = '23514';
  END IF;
  IF step->>'kind' IN ('claim','release','submit') AND NOT terms->'invitedContributorIds' ? NEW.actor_id::text THEN
    RAISE EXCEPTION 'only an invited contributor works on this' USING ERRCODE = '23514';
  END IF;
  IF step->>'kind' = 'decide' AND (terms->>'sponsorId' = NEW.actor_id::text OR terms->'invitedContributorIds' ? NEW.actor_id::text) THEN
    RAISE EXCEPTION 'an independent reviewer decides' USING ERRCODE = '23514';
  END IF;
  IF step->>'kind' = 'claim' AND coalesce(terms->>'claimRule', 'exclusive') = 'exclusive' AND EXISTS (
      SELECT 1 FROM domain_sponsored_records c WHERE c.organization_id = NEW.organization_id AND c.project_id = NEW.project_id AND c.kind = 'work'
        AND c.subject_id = NEW.subject_id AND c.record->'event'->>'kind' = 'claim' AND c.record->'termsVersion' = NEW.record->'termsVersion'
        AND NOT EXISTS (SELECT 1 FROM domain_sponsored_records f WHERE f.organization_id = c.organization_id AND f.project_id = c.project_id AND f.kind = 'work'
          AND f.subject_id = c.subject_id AND f.sequence > c.sequence AND ((f.record->'event'->>'kind' = 'release' AND f.actor_id = c.actor_id)
            OR (f.record->'event'->>'kind' = 'free_claim' AND f.record->'event'->>'holderId' = c.actor_id::text)))) THEN
    RAISE EXCEPTION 'somebody already holds this work' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_sponsored_record_rules BEFORE INSERT ON domain_sponsored_records FOR EACH ROW EXECUTE FUNCTION gefi_sponsored_record_rules();
--> statement-breakpoint
CREATE FUNCTION gefi_sponsored_record_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'sponsored records are append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_sponsored_record_history BEFORE UPDATE OR DELETE ON domain_sponsored_records FOR EACH ROW EXECUTE FUNCTION gefi_sponsored_record_history();
--> statement-breakpoint
ALTER TABLE domain_sponsored_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_sponsored_records FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_sponsored_records
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
--> statement-breakpoint
-- #1518: after an organization's cutoff (migration 0079), a record that starts work, shares something or gives access is refused.
-- A record that does not say what it is counts as the one that starts work.
CREATE TRIGGER gefi_refuse_new_work AFTER INSERT ON "domain_sponsored_records" FOR EACH ROW
  WHEN (NEW.kind = 'offer' OR (NEW.kind = 'work' AND coalesce(NEW.record #>> '{event,kind}', 'claim') = 'claim')
    OR (NEW.kind = 'amount' AND coalesce(NEW.record->>'kind', 'commitment') = 'commitment')) EXECUTE FUNCTION gefi_refuse_new_work();
