CREATE TABLE "domain_cash_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"model_id" uuid NOT NULL,
	"scenario_id" uuid NOT NULL,
	"model_version" integer NOT NULL,
	"currency" text NOT NULL,
	"minor_digits" integer NOT NULL,
	"snapshot_ids" text[] NOT NULL,
	CONSTRAINT "domain_cash_policy_identity" UNIQUE("organization_id","project_id","model_id","scenario_id","model_version")
);
--> statement-breakpoint
CREATE TABLE "domain_dataset_provider_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"user_id" uuid NOT NULL,
	"provider_id" text NOT NULL,
	"expires_at" timestamp with time zone,
	CONSTRAINT "domain_dataset_provider_grant_identity" UNIQUE("organization_id","project_id","provider_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "domain_project_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"user_id" uuid NOT NULL,
	"permissions" text[] NOT NULL,
	"expires_at" timestamp with time zone,
	CONSTRAINT "domain_project_grant_identity" UNIQUE("organization_id","project_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "domain_projects" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "domain_projects_organization_id_id_pk" PRIMARY KEY("organization_id","id")
);
--> statement-breakpoint
ALTER TABLE "domain_cash_policies" ADD CONSTRAINT "domain_cash_policies_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_cash_policies" ADD CONSTRAINT "domain_cash_policies_scenario_id_scenarios_id_fk" FOREIGN KEY ("scenario_id") REFERENCES "public"."scenarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_cash_policies" ADD CONSTRAINT "domain_cash_policy_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "public"."domain_projects"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_dataset_provider_grants" ADD CONSTRAINT "domain_dataset_provider_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "public"."domain_projects"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_dataset_provider_grants" ADD CONSTRAINT "domain_dataset_provider_member" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."memberships"("organization_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_project_grants" ADD CONSTRAINT "domain_project_grant_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "public"."domain_projects"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_project_grants" ADD CONSTRAINT "domain_project_grant_member" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."memberships"("organization_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_projects" ADD CONSTRAINT "domain_projects_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE domain_projects ADD CONSTRAINT domain_project_id_shape CHECK (id ~ '^[A-Za-z0-9_-]{1,128}$');
--> statement-breakpoint
ALTER TABLE domain_project_grants ADD CONSTRAINT domain_project_permissions CHECK (
  array_position(permissions, NULL) IS NULL AND permissions <@ ARRAY[
    'runs:read', 'runs:write', 'evidence:read', 'evidence:write', 'evidence:publish',
    'models:read', 'models:write', 'datasets:read', 'datasets:write', 'jobs:read', 'jobs:write',
    'jobs:work', 'jobs:recover', 'replay:read', 'replay:run'
  ]::text[]
);
--> statement-breakpoint
ALTER TABLE domain_dataset_provider_grants ADD CONSTRAINT domain_dataset_provider_id_shape CHECK (provider_id ~ '^[A-Za-z0-9_-]{1,128}$');
--> statement-breakpoint
ALTER TABLE domain_cash_policies ADD CONSTRAINT domain_cash_policy_shape CHECK (
  model_version > 0 AND currency ~ '^[A-Z]{3}$' AND minor_digits BETWEEN 0 AND 6
  AND cardinality(snapshot_ids) <= 64 AND array_position(snapshot_ids, NULL) IS NULL
);
--> statement-breakpoint
CREATE FUNCTION gefi_cash_policy_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM models m JOIN scenarios s ON s.model_id = m.id
    JOIN model_versions v ON v.model_id = m.id AND v.version = NEW.model_version
    WHERE m.organization_id = NEW.organization_id AND m.id = NEW.model_id AND s.id = NEW.scenario_id
  ) OR EXISTS (
    SELECT 1 FROM unnest(NEW.snapshot_ids) AS picked(id)
    WHERE NOT EXISTS (
      SELECT 1 FROM domain_dataset_snapshots entry WHERE entry.organization_id = NEW.organization_id
        AND entry.project_id = NEW.project_id AND entry.id = NEW.project_id || ':' || picked.id
    )
  ) OR cardinality(NEW.snapshot_ids) <> (SELECT count(DISTINCT picked.id) FROM unnest(NEW.snapshot_ids) AS picked(id)) THEN
    RAISE EXCEPTION 'cash policy does not match scoped model, scenario or dataset' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_cash_policy_bound BEFORE INSERT OR UPDATE ON domain_cash_policies
  FOR EACH ROW EXECUTE FUNCTION gefi_cash_policy_scope();
