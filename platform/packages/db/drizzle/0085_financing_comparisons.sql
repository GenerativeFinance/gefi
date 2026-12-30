-- #1568: ways to close a stored funding gap, compared by the API. Each one belongs to one gap of the same project and names that gap's digest.
CREATE TABLE "domain_financing_comparisons" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"gap_id" uuid NOT NULL REFERENCES "domain_funding_gaps"("id"),
	"comparison_sha256" text NOT NULL,
	"request" jsonb,
	"result" jsonb,
	"actor_id" uuid NOT NULL REFERENCES "users"("id"),
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_financing_comparison_once" UNIQUE("organization_id","project_id","comparison_sha256"),
	CONSTRAINT "domain_financing_comparison_idempotency" UNIQUE("organization_id","actor_id","idempotency_key"),
	CONSTRAINT "domain_financing_comparison_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "domain_projects"("organization_id","id"),
	CONSTRAINT "domain_financing_comparison_shape" CHECK (
		"comparison_sha256" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$' AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$'
		AND ("request" IS NULL) = ("result" IS NULL)
		AND ("result" IS NULL OR coalesce("result"->>'comparisonSha256' = "comparison_sha256", false)))
);
--> statement-breakpoint
CREATE FUNCTION gefi_financing_comparison_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.result IS NULL THEN RAISE EXCEPTION 'a financing comparison starts with its result' USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM domain_funding_gaps g WHERE g.id = NEW.gap_id AND g.organization_id = NEW.organization_id AND g.project_id = NEW.project_id
      AND g.result IS NOT NULL AND g.calculation_sha256 = NEW.result->>'gapSha256') THEN
    RAISE EXCEPTION 'a financing comparison names a stored funding gap of its project' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_financing_comparison_rules BEFORE INSERT ON domain_financing_comparisons FOR EACH ROW EXECUTE FUNCTION gefi_financing_comparison_rules();
--> statement-breakpoint
CREATE TRIGGER domain_financing_comparison_owner BEFORE INSERT ON domain_financing_comparisons FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
CREATE FUNCTION gefi_financing_comparison_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_user = 'gefi_operator' AND OLD.result IS NOT NULL AND NEW.result IS NULL AND NEW.request IS NULL
    AND to_jsonb(NEW) - 'result' - 'request' = to_jsonb(OLD) - 'result' - 'request' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'financing comparisons are append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_financing_comparison_history BEFORE UPDATE OR DELETE ON domain_financing_comparisons FOR EACH ROW EXECUTE FUNCTION gefi_financing_comparison_history();
--> statement-breakpoint
ALTER TABLE domain_financing_comparisons ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_financing_comparisons FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_financing_comparisons
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
--> statement-breakpoint
-- #1518: after an organization's cutoff (migration 0079), a record that starts work, shares something or gives access is refused.
CREATE TRIGGER gefi_refuse_new_work AFTER INSERT ON "domain_financing_comparisons" FOR EACH ROW EXECUTE FUNCTION gefi_refuse_new_work();
