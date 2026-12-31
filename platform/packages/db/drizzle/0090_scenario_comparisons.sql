-- #2310: named scenario comparisons of one model version, and how far their runs came. One append-only history for each comparison.
-- `definition`: what to run, a whole new revision each time. `started`: one slot was claimed. `settled`: its run is stored.
-- `stopped`: nothing was stored, and the slot can be claimed again. Results stay with their runs; no figure is copied here.
CREATE TABLE "domain_scenario_comparison_records" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"comparison_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"kind" text NOT NULL,
	"record" jsonb,
	"previous_digest" text,
	"record_digest" text NOT NULL,
	"actor_id" uuid NOT NULL REFERENCES "users"("id"),
	"idempotency_key" text,
	"input_hash" text,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_scenario_comparison_version" UNIQUE("organization_id","comparison_id","sequence"),
	CONSTRAINT "domain_scenario_comparison_idempotency" UNIQUE("organization_id","actor_id","idempotency_key"),
	CONSTRAINT "domain_scenario_comparison_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "domain_projects"("organization_id","id"),
	CONSTRAINT "domain_scenario_comparison_shape" CHECK (
		"kind" IN ('definition','started','settled','stopped') AND "sequence" > 0
		AND ("sequence" = 1) = ("previous_digest" IS NULL) AND ("sequence" > 1 OR "kind" = 'definition')
		AND ("record" IS NULL OR jsonb_typeof("record") = 'object') AND "record_digest" ~ '^[0-9a-f]{64}$'
		AND ("kind" = 'definition') = ("idempotency_key" IS NOT NULL) AND ("kind" = 'definition') = ("input_hash" IS NOT NULL)
		AND ("idempotency_key" IS NULL OR "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$') AND ("input_hash" IS NULL OR "input_hash" ~ '^[0-9a-f]{64}$'))
);
--> statement-breakpoint
CREATE FUNCTION gefi_scenario_comparison_rules() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  prior domain_scenario_comparison_records%ROWTYPE;
  opened domain_scenario_comparison_records%ROWTYPE;
  last_kind text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.organization_id::text || '/' || NEW.comparison_id::text, 2310));
  IF NEW.record IS NULL THEN
    RAISE EXCEPTION 'a comparison record has content' USING ERRCODE = '23514';
  END IF;
  -- Removing a member revokes their grants in the same commit (0047), so the grant is enough.
  IF NOT EXISTS (SELECT 1 FROM domain_project_grants g WHERE (g.organization_id, g.project_id, g.user_id) = (NEW.organization_id, NEW.project_id, NEW.actor_id)
      AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp()) AND g.permissions @> ARRAY['models:read','runs:read','runs:write']) THEN
    RAISE EXCEPTION 'this person may not run models in this project' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO prior FROM domain_scenario_comparison_records r WHERE r.organization_id = NEW.organization_id AND r.comparison_id = NEW.comparison_id ORDER BY r.sequence DESC LIMIT 1;
  IF NEW.sequence <> 1 + coalesce(prior.sequence, 0) OR NEW.previous_digest IS DISTINCT FROM prior.record_digest
    OR NEW.project_id <> coalesce(prior.project_id, NEW.project_id) THEN
    RAISE EXCEPTION 'a comparison record follows the last one' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO opened FROM domain_scenario_comparison_records r WHERE r.organization_id = NEW.organization_id AND r.comparison_id = NEW.comparison_id AND r.sequence = 1;
  -- A run is stored once for each person and key. Another person's resume would store a second one.
  IF NEW.actor_id <> coalesce(opened.actor_id, NEW.actor_id) THEN
    RAISE EXCEPTION 'only the person who made a comparison changes or resumes it' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind <> 'definition' THEN
    SELECT r.kind INTO last_kind FROM domain_scenario_comparison_records r WHERE r.organization_id = NEW.organization_id AND r.comparison_id = NEW.comparison_id
      AND r.kind <> 'definition' AND r.record->>'operation' = NEW.record->>'operation' ORDER BY r.sequence DESC LIMIT 1;
    IF NEW.record->>'operation' IS NULL OR last_kind IS NOT DISTINCT FROM 'settled' OR (NEW.kind <> 'started' AND last_kind IS DISTINCT FROM 'started') THEN
      RAISE EXCEPTION 'a slot is started before it ends, and ends once' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.kind = 'settled' AND NOT EXISTS (SELECT 1 FROM domain_run_attempts a WHERE a.organization_id = NEW.organization_id AND a.project_id = NEW.project_id
      AND a.id = NEW.project_id || ':' || (NEW.record->>'attemptId') AND a.run_id = NEW.record->>'runId' AND a.manifest_id = NEW.record->>'manifestId') THEN
    RAISE EXCEPTION 'a slot ends with a stored run of its project' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_scenario_comparison_rules BEFORE INSERT ON domain_scenario_comparison_records FOR EACH ROW EXECUTE FUNCTION gefi_scenario_comparison_rules();
--> statement-breakpoint
CREATE FUNCTION gefi_scenario_comparison_history() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_user = 'gefi_operator' AND OLD.record IS NOT NULL AND NEW.record IS NULL
    AND to_jsonb(NEW) - 'record' = to_jsonb(OLD) - 'record' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'scenario comparisons are append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_scenario_comparison_history BEFORE UPDATE OR DELETE ON domain_scenario_comparison_records FOR EACH ROW EXECUTE FUNCTION gefi_scenario_comparison_history();
--> statement-breakpoint
CREATE TRIGGER domain_scenario_comparison_no_truncate BEFORE TRUNCATE ON domain_scenario_comparison_records FOR EACH STATEMENT EXECUTE FUNCTION gefi_scenario_comparison_history();
--> statement-breakpoint
-- A leaving organisation defines and starts nothing after its cutoff (#1518). A slot that is running may still end.
CREATE TRIGGER gefi_refuse_new_work AFTER INSERT ON domain_scenario_comparison_records FOR EACH ROW
  WHEN (NEW.kind IN ('definition','started')) EXECUTE FUNCTION gefi_refuse_new_work();
--> statement-breakpoint
ALTER TABLE domain_scenario_comparison_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_scenario_comparison_records FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_scenario_comparison_records
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
