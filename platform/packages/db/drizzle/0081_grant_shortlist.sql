-- #1569: a project's own facts, the calls for grants a person read, the private shortlist and saved searches.
-- One append-only history for each of them. What a call means for the project is worked out again whenever it is read.
CREATE TABLE "domain_grant_records" (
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
	CONSTRAINT "domain_grant_record_version" UNIQUE("organization_id","project_id","kind","subject_id","sequence"),
	CONSTRAINT "domain_grant_record_idempotency" UNIQUE("organization_id","actor_id","idempotency_key"),
	CONSTRAINT "domain_grant_record_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "domain_projects"("organization_id","id"),
	CONSTRAINT "domain_grant_record_shape" CHECK (
		"kind" IN ('profile','call','entry','search') AND "sequence" > 0 AND jsonb_typeof("record") = 'object'
		AND ("kind" <> 'profile' OR "subject_id" = 'project')
		-- Until counsel has reviewed which funders an institution may work with (#1566), a funder is fictional.
		AND ("kind" <> 'call' OR coalesce("record"->>'funderId', '') ~ '^(fictional|synthetic)-')
		AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$' AND "record_digest" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE FUNCTION gefi_grant_record_writer(organization uuid, project text, person uuid, at timestamp with time zone) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.organization_id = organization
      AND m.user_id = person AND m.removed_at IS NULL AND u.disabled_at IS NULL)
    AND EXISTS (SELECT 1 FROM domain_project_grants g WHERE g.organization_id = organization AND g.project_id = project AND g.user_id = person
      AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at > at) AND g.permissions @> ARRAY['runs:read','evidence:read','evidence:write'])
$$;
--> statement-breakpoint
CREATE FUNCTION gefi_grant_record_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT gefi_grant_record_writer(NEW.organization_id, NEW.project_id, NEW.actor_id, NEW.created_at) THEN
    RAISE EXCEPTION 'this person may not change the shortlist of this project' USING ERRCODE = '23514';
  END IF;
  IF NEW.sequence <> 1 + coalesce((SELECT max(sequence) FROM domain_grant_records WHERE organization_id = NEW.organization_id
      AND project_id = NEW.project_id AND kind = NEW.kind AND subject_id = NEW.subject_id), 0) THEN
    RAISE EXCEPTION 'a new version follows the last one' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'entry' THEN
    IF NOT gefi_grant_record_writer(NEW.organization_id, NEW.project_id, (NEW.record->>'ownerId')::uuid, NEW.created_at) THEN
      RAISE EXCEPTION 'the person responsible has to work in this project' USING ERRCODE = '23514';
    END IF;
    -- It names the exact versions of the call and of the project's facts that were compared.
    IF NOT EXISTS (SELECT 1 FROM domain_grant_records c WHERE c.organization_id = NEW.organization_id AND c.project_id = NEW.project_id
        AND c.kind = 'call' AND c.subject_id = NEW.subject_id AND c.sequence = (NEW.record->>'callVersion')::integer)
      OR NOT EXISTS (SELECT 1 FROM domain_grant_records f WHERE f.organization_id = NEW.organization_id AND f.project_id = NEW.project_id
        AND f.kind = 'profile' AND f.sequence = (NEW.record->>'profileVersion')::integer) THEN
      RAISE EXCEPTION 'a shortlist entry names a stored call and the stored facts of its project' USING ERRCODE = '23514';
    END IF;
    IF NEW.record->>'gapId' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM domain_funding_gaps p WHERE p.organization_id = NEW.organization_id
        AND p.project_id = NEW.project_id AND p.id = (NEW.record->>'gapId')::uuid) THEN
      RAISE EXCEPTION 'a shortlist entry names a funding gap of its project' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_grant_record_rules BEFORE INSERT ON domain_grant_records FOR EACH ROW EXECUTE FUNCTION gefi_grant_record_rules();
--> statement-breakpoint
CREATE FUNCTION gefi_grant_record_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'grant records are append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_grant_record_history BEFORE UPDATE OR DELETE ON domain_grant_records FOR EACH ROW EXECUTE FUNCTION gefi_grant_record_history();
--> statement-breakpoint
ALTER TABLE domain_grant_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_grant_records FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_grant_records
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
--> statement-breakpoint
-- #1518: after an organization's cutoff (migration 0079), a record that starts work, shares something or gives access is refused.
-- A record that does not say what it is counts as the one that starts work.
CREATE TRIGGER gefi_refuse_new_work AFTER INSERT ON "domain_grant_records" FOR EACH ROW
  WHEN (NEW.kind = 'entry' AND coalesce(NEW.record->>'decision', 'prepare') = 'prepare') EXECUTE FUNCTION gefi_refuse_new_work();
