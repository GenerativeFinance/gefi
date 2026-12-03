CREATE TABLE "domain_experiment_plans" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"manifest_id" text NOT NULL,
	"plan" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domain_experiment_plans_organization_id_id_pk" PRIMARY KEY("organization_id","id"),
	CONSTRAINT "domain_plan_scope" UNIQUE("organization_id","project_id","manifest_id","id")
);
--> statement-breakpoint
CREATE TABLE "domain_experiment_results" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"manifest_id" text NOT NULL,
	"plan_id" text NOT NULL,
	"run_id" text,
	"attempt_id" text,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domain_experiment_results_organization_id_id_pk" PRIMARY KEY("organization_id","id"),
	CONSTRAINT "domain_result_once_per_attempt" UNIQUE("organization_id","attempt_id")
);
--> statement-breakpoint
ALTER TABLE "domain_experiment_plans" ADD CONSTRAINT "domain_plan_manifest" FOREIGN KEY ("organization_id","project_id","manifest_id") REFERENCES "public"."domain_run_manifests"("organization_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_experiment_results" ADD CONSTRAINT "domain_result_plan" FOREIGN KEY ("organization_id","project_id","manifest_id","plan_id") REFERENCES "public"."domain_experiment_plans"("organization_id","project_id","manifest_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_experiment_results" ADD CONSTRAINT "domain_result_attempt" FOREIGN KEY ("organization_id","project_id","manifest_id","run_id","attempt_id") REFERENCES "public"."domain_run_attempts"("organization_id","project_id","manifest_id","run_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE domain_experiment_plans ADD CONSTRAINT domain_plan_payload CHECK ((
  id = project_id || ':' || (plan->>'id') || ':' || (plan->>'version')
  AND manifest_id = plan->>'manifestId'
  AND organization_id::text = plan->'scope'->>'tenantId'
  AND project_id = plan->'scope'->>'projectId'
) IS TRUE);
--> statement-breakpoint
ALTER TABLE domain_experiment_results ADD CONSTRAINT domain_result_payload CHECK ((
  id = project_id || ':' || (result->>'id') AND manifest_id = result->>'manifestId'
  AND plan_id = project_id || ':' || (result->>'experimentId') || ':' || (result->>'experimentVersion')
  AND organization_id::text = result->'scope'->>'tenantId'
  AND project_id = result->'scope'->>'projectId'
  AND (
    (result->'wire'->>'status' = 'not_run' AND run_id IS NULL AND attempt_id IS NULL)
    OR (result->'wire'->>'status' <> 'not_run' AND run_id = result->'wire'->>'runId'
      AND attempt_id = project_id || ':' || (result->>'attemptId'))
  )
) IS TRUE);
--> statement-breakpoint
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['domain_experiment_plans', 'domain_experiment_results'] LOOP
    EXECUTE format('CREATE TRIGGER domain_evidence_owner BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope()', table_name);
    EXECUTE format('CREATE TRIGGER domain_evidence_immutable BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt()', table_name);
  END LOOP;
END $$;
