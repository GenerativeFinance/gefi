CREATE TABLE "domain_run_attempts" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"manifest_id" text NOT NULL,
	"run_id" text NOT NULL,
	"parent_attempt_id" text,
	"attempt" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_run_attempts_organization_id_id_pk" PRIMARY KEY("organization_id","id"),
	CONSTRAINT "domain_attempt_scope" UNIQUE("organization_id","project_id","manifest_id","run_id","id")
);
--> statement-breakpoint
CREATE TABLE "domain_run_manifests" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"manifest" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domain_run_manifests_organization_id_id_pk" PRIMARY KEY("organization_id","id"),
	CONSTRAINT "domain_manifest_scope" UNIQUE("organization_id","project_id","id")
);
--> statement-breakpoint
CREATE TABLE "domain_run_outputs" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"manifest_id" text NOT NULL,
	"run_id" text NOT NULL,
	"attempt_id" text NOT NULL,
	"receipt" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_run_outputs_organization_id_id_pk" PRIMARY KEY("organization_id","id")
);
--> statement-breakpoint
ALTER TABLE "domain_run_attempts" ADD CONSTRAINT "domain_attempt_manifest" FOREIGN KEY ("organization_id","project_id","manifest_id") REFERENCES "public"."domain_run_manifests"("organization_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_run_attempts" ADD CONSTRAINT "domain_attempt_parent" FOREIGN KEY ("organization_id","project_id","manifest_id","run_id","parent_attempt_id") REFERENCES "public"."domain_run_attempts"("organization_id","project_id","manifest_id","run_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_run_manifests" ADD CONSTRAINT "domain_run_manifests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_run_outputs" ADD CONSTRAINT "domain_output_attempt" FOREIGN KEY ("organization_id","project_id","manifest_id","run_id","attempt_id") REFERENCES "public"."domain_run_attempts"("organization_id","project_id","manifest_id","run_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "domain_attempt_one_root" ON "domain_run_attempts" USING btree ("organization_id","project_id","run_id") WHERE "domain_run_attempts"."parent_attempt_id" is null;
--> statement-breakpoint
ALTER TABLE domain_run_manifests ADD CONSTRAINT domain_manifest_payload CHECK ((
  id ~ '^[a-f0-9]{64}$' AND id = manifest->>'manifestId'
  AND organization_id::text = manifest->'body'->'scope'->>'tenantId'
  AND project_id = manifest->'body'->'scope'->>'projectId'
) IS TRUE);
--> statement-breakpoint
ALTER TABLE domain_run_attempts ADD CONSTRAINT domain_attempt_payload CHECK ((
  id = project_id || ':' || (attempt->>'id') AND manifest_id = attempt->>'manifestId' AND run_id = attempt->>'runId'
  AND attempt ? 'parentAttemptId'
  AND (parent_attempt_id IS NOT DISTINCT FROM project_id || ':' || (attempt->>'parentAttemptId'))
  AND parent_attempt_id IS DISTINCT FROM id
) IS TRUE);
--> statement-breakpoint
ALTER TABLE domain_run_outputs ADD CONSTRAINT domain_output_payload CHECK ((
  id = project_id || ':' || (receipt->>'id') AND manifest_id = receipt->>'manifestId'
  AND run_id = receipt->>'runId' AND attempt_id = project_id || ':' || (receipt->>'attemptId')
  AND organization_id::text = receipt->'scope'->>'tenantId'
  AND project_id = receipt->'scope'->>'projectId'
) IS TRUE);
--> statement-breakpoint
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['domain_run_manifests', 'domain_run_attempts', 'domain_run_outputs'] LOOP
    EXECUTE format('CREATE TRIGGER domain_run_owner BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope()', table_name);
    EXECUTE format('CREATE TRIGGER domain_run_immutable BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt()', table_name);
  END LOOP;
END $$;
