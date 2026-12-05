CREATE TABLE "grounded_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"model_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"kind" text NOT NULL,
	"body" jsonb NOT NULL,
	"sha256" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "grounded_records" ADD CONSTRAINT "grounded_records_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grounded_records" ADD CONSTRAINT "grounded_records_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grounded_records" ADD CONSTRAINT "grounded_records_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- #188-#192: grounded attempt, draft and review records. Immutable, bound to an owned model in the same tenant.
ALTER TABLE grounded_records ADD CONSTRAINT grounded_model_owner FOREIGN KEY(model_id,organization_id) REFERENCES models(id,organization_id);
--> statement-breakpoint
ALTER TABLE grounded_records ADD CONSTRAINT grounded_record_kind CHECK(kind IN ('attempt','draft','review'));
--> statement-breakpoint
ALTER TABLE grounded_records ADD CONSTRAINT grounded_record_digest CHECK(sha256 ~ '^[a-f0-9]{64}$');
--> statement-breakpoint
CREATE TRIGGER grounded_tenant BEFORE INSERT ON grounded_records FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
CREATE TRIGGER immutable_grounded_record BEFORE UPDATE OR DELETE ON grounded_records FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
--> statement-breakpoint
ALTER TABLE domain_project_grants DROP CONSTRAINT domain_project_permissions;
--> statement-breakpoint
ALTER TABLE domain_project_grants ADD CONSTRAINT domain_project_permissions CHECK (
  array_position(permissions, NULL) IS NULL AND permissions <@ ARRAY[
    'runs:read', 'runs:write', 'evidence:read', 'evidence:write', 'evidence:publish',
    'models:read', 'models:write', 'datasets:read', 'datasets:write', 'jobs:read', 'jobs:write',
    'jobs:work', 'jobs:recover', 'replay:read', 'replay:run', 'results:review', 'models:activate',
    'drafts:read', 'drafts:write', 'drafts:review', 'drafts:export', 'tools:read'
  ]::text[]
);
