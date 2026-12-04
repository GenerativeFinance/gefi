CREATE TABLE "domain_model_activation_revocations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"activation_id" uuid NOT NULL,
	"revoked_by" uuid NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_model_activation_revoked_once" UNIQUE("activation_id")
);
--> statement-breakpoint
CREATE TABLE "domain_model_activations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"definition_id" text NOT NULL,
	"version_id" text NOT NULL,
	"capability" text NOT NULL,
	"experiment_id" text NOT NULL,
	"result_id" text NOT NULL,
	"record" jsonb NOT NULL,
	"record_digest" text NOT NULL,
	"approved_by" uuid NOT NULL,
	"reason" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_model_activation_idempotency" UNIQUE("organization_id","approved_by","idempotency_key"),
	CONSTRAINT "domain_model_activation_scope" UNIQUE("organization_id","project_id","id")
);
--> statement-breakpoint
ALTER TABLE "domain_model_activation_revocations" ADD CONSTRAINT "domain_model_activation_revocations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_model_activation_revocations" ADD CONSTRAINT "domain_model_activation_revocations_revoked_by_users_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_model_activation_revocations" ADD CONSTRAINT "domain_model_activation_revocation_scope" FOREIGN KEY ("organization_id","project_id","activation_id") REFERENCES "public"."domain_model_activations"("organization_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_model_activations" ADD CONSTRAINT "domain_model_activations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_model_activations" ADD CONSTRAINT "domain_model_activations_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_model_activations" ADD CONSTRAINT "domain_model_activation_version" FOREIGN KEY ("organization_id","version_id") REFERENCES "public"."domain_model_versions"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_model_activations" ADD CONSTRAINT "domain_model_activation_result" FOREIGN KEY ("organization_id","result_id") REFERENCES "public"."domain_experiment_results"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE domain_project_grants DROP CONSTRAINT domain_project_permissions;
--> statement-breakpoint
ALTER TABLE domain_project_grants ADD CONSTRAINT domain_project_permissions CHECK (
  array_position(permissions, NULL) IS NULL AND permissions <@ ARRAY[
    'runs:read', 'runs:write', 'evidence:read', 'evidence:write', 'evidence:publish',
    'models:read', 'models:write', 'datasets:read', 'datasets:write', 'jobs:read', 'jobs:write',
    'jobs:work', 'jobs:recover', 'replay:read', 'replay:run', 'results:review', 'models:activate'
  ]::text[]
);
--> statement-breakpoint
-- IS TRUE: a missing JSON key yields NULL, which a plain CHECK would accept.
ALTER TABLE domain_model_activations ADD CONSTRAINT domain_model_activation_shape CHECK ((
  capability IN ('deterministic', 'prediction', 'generative', 'narrative')
  AND experiment_id ~ '^GF-M(0[1-9]|[1-8][0-9]|9[0-2])$'
  AND record_digest ~ '^[a-f0-9]{64}$' AND input_hash ~ '^[a-f0-9]{64}$'
  AND idempotency_key ~ '^[A-Za-z0-9:_-]{1,128}$' AND char_length(reason) BETWEEN 1 AND 2048
  AND record->'proof'->>'capability' = 'unsupported'
  AND record->>'capability' = capability AND record->>'experimentId' = experiment_id
  AND record->>'definitionId' = definition_id
) IS TRUE);
--> statement-breakpoint
ALTER TABLE domain_model_activation_revocations ADD CONSTRAINT domain_model_activation_revocation_shape CHECK (
  char_length(reason) BETWEEN 1 AND 2048
);
--> statement-breakpoint
CREATE FUNCTION gefi_model_activation_binding() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM domain_model_versions v
    JOIN domain_experiment_results r ON r.organization_id = v.organization_id AND r.id = NEW.result_id
    JOIN domain_run_manifests m ON m.organization_id = r.organization_id AND m.project_id = r.project_id AND m.id = r.manifest_id
    WHERE v.organization_id = NEW.organization_id AND v.id = NEW.version_id AND v.project_id = NEW.project_id
      AND v.definition_id = NEW.definition_id AND r.project_id = NEW.project_id
      AND r.result->>'experimentId' = NEW.experiment_id AND r.result->'wire'->>'status' = 'passed'
      AND m.manifest->'body'->>'modelVersionId' = v.body->>'id'
      AND m.manifest->'body'->>'modelDefinitionId' = NEW.definition_id
      AND v.body->'capabilities' ? NEW.capability
  ) THEN
    RAISE EXCEPTION 'model activation binding mismatch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['domain_model_activations', 'domain_model_activation_revocations'] LOOP
    EXECUTE format('CREATE TRIGGER domain_model_activation_owner BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope()', table_name);
    EXECUTE format('CREATE TRIGGER domain_model_activation_history BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt()', table_name);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_model_activation_bound BEFORE INSERT ON domain_model_activations
  FOR EACH ROW EXECUTE FUNCTION gefi_model_activation_binding();
