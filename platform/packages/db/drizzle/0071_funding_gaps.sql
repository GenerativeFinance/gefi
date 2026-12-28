-- #1568: dated funding gaps that the API itself calculated from two stored cash results. A funding package may cite only these.
CREATE TABLE "domain_funding_gaps" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"calculation_sha256" text NOT NULL,
	"dated_run_id" uuid NOT NULL REFERENCES "domain_cash_runs"("id"),
	"plan_run_id" uuid NOT NULL REFERENCES "domain_cash_runs"("id"),
	"request" jsonb,
	"result" jsonb,
	"actor_id" uuid NOT NULL REFERENCES "users"("id"),
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_funding_gap_once" UNIQUE("organization_id","project_id","calculation_sha256"),
	CONSTRAINT "domain_funding_gap_idempotency" UNIQUE("organization_id","actor_id","idempotency_key"),
	CONSTRAINT "domain_funding_gap_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "domain_projects"("organization_id","id"),
	CONSTRAINT "domain_funding_gap_shape" CHECK (
		"calculation_sha256" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$' AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$'
		AND ("request" IS NULL) = ("result" IS NULL)
		AND ("result" IS NULL OR coalesce("result"->>'calculationSha256' = "calculation_sha256", false)))
);
--> statement-breakpoint
CREATE FUNCTION gefi_funding_gap_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.result IS NULL THEN RAISE EXCEPTION 'a funding gap starts with its result' USING ERRCODE = '23514'; END IF;
  -- Both results belong to this project, and each is the one that its review approved.
  IF (SELECT count(*) FROM (VALUES (NEW.dated_run_id, NEW.result->'sources'->'dated'), (NEW.plan_run_id, NEW.result->'sources'->'monthly')) AS named(run_id, source)
      WHERE source->>'runId' = run_id::text AND EXISTS (SELECT 1 FROM domain_cash_reviews r JOIN domain_cash_review_decisions d ON d.review_id = r.id AND d.decision = 'approve'
        WHERE r.organization_id = NEW.organization_id AND r.project_id = NEW.project_id AND r.run_id = named.run_id AND r.artifact_sha256 = source->>'artifactSha256')) <> 2 THEN
    RAISE EXCEPTION 'a funding gap needs two approved cash results of its project' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_funding_gap_rules BEFORE INSERT ON domain_funding_gaps FOR EACH ROW EXECUTE FUNCTION gefi_funding_gap_rules();
--> statement-breakpoint
CREATE TRIGGER domain_funding_gap_owner BEFORE INSERT ON domain_funding_gaps FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
CREATE FUNCTION gefi_funding_gap_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_user = 'gefi_operator' AND OLD.result IS NOT NULL AND NEW.result IS NULL AND NEW.request IS NULL
    AND to_jsonb(NEW) - 'result' - 'request' = to_jsonb(OLD) - 'result' - 'request' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'funding gaps are append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_funding_gap_history BEFORE UPDATE OR DELETE ON domain_funding_gaps FOR EACH ROW EXECUTE FUNCTION gefi_funding_gap_history();
--> statement-breakpoint
ALTER TABLE domain_funding_gaps ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_funding_gaps FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_funding_gaps
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
