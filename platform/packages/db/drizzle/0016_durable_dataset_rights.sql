CREATE TABLE "domain_dataset_policies" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"dataset_id" text NOT NULL,
	"version" integer NOT NULL,
	"policy_digest" text NOT NULL,
	"policy" jsonb NOT NULL,
	CONSTRAINT "domain_dataset_policies_organization_id_id_pk" PRIMARY KEY("organization_id","id"),
	CONSTRAINT "domain_dataset_policy_version" UNIQUE("organization_id","project_id","dataset_id","version"),
	CONSTRAINT "domain_dataset_policy_digest" UNIQUE("organization_id","project_id","dataset_id","policy_digest")
);
--> statement-breakpoint
CREATE TABLE "domain_dataset_snapshots" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"dataset_id" text NOT NULL,
	"policy_digest" text NOT NULL,
	"parent_snapshot_id" text,
	"snapshot_digest" text NOT NULL,
	"body" jsonb NOT NULL,
	CONSTRAINT "domain_dataset_snapshots_organization_id_id_pk" PRIMARY KEY("organization_id","id"),
	CONSTRAINT "domain_dataset_snapshot_scope" UNIQUE("organization_id","project_id","dataset_id","id")
);
--> statement-breakpoint
CREATE TABLE "domain_datasets" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"dataset" jsonb NOT NULL,
	CONSTRAINT "domain_datasets_organization_id_id_pk" PRIMARY KEY("organization_id","id"),
	CONSTRAINT "domain_dataset_project" UNIQUE("organization_id","project_id","id")
);
--> statement-breakpoint
ALTER TABLE "domain_dataset_policies" ADD CONSTRAINT "domain_dataset_policies_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_dataset_policies" ADD CONSTRAINT "domain_dataset_policy_parent" FOREIGN KEY ("organization_id","project_id","dataset_id") REFERENCES "public"."domain_datasets"("organization_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_dataset_snapshots" ADD CONSTRAINT "domain_dataset_snapshots_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_dataset_snapshots" ADD CONSTRAINT "domain_dataset_snapshot_policy" FOREIGN KEY ("organization_id","project_id","dataset_id","policy_digest") REFERENCES "public"."domain_dataset_policies"("organization_id","project_id","dataset_id","policy_digest") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_dataset_snapshots" ADD CONSTRAINT "domain_dataset_snapshot_parent" FOREIGN KEY ("organization_id","project_id","dataset_id","parent_snapshot_id") REFERENCES "public"."domain_dataset_snapshots"("organization_id","project_id","dataset_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_datasets" ADD CONSTRAINT "domain_datasets_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE domain_datasets ADD CONSTRAINT domain_dataset_payload CHECK ((
  id = project_id || ':' || (dataset->>'id')
  AND organization_id::text = dataset->'scope'->>'tenantId'
  AND project_id = dataset->'scope'->>'projectId'
) IS TRUE);
--> statement-breakpoint
ALTER TABLE domain_dataset_policies ADD CONSTRAINT domain_dataset_policy_payload CHECK ((
  id = dataset_id || ':' || version::text
  AND organization_id::text = policy->'scope'->>'tenantId'
  AND project_id = policy->'scope'->>'projectId'
  AND dataset_id = project_id || ':' || (policy->>'datasetId')
  AND version > 0 AND version::text = policy->>'version'
  AND policy_digest ~ '^[a-f0-9]{64}$'
) IS TRUE);
--> statement-breakpoint
ALTER TABLE domain_dataset_snapshots ADD CONSTRAINT domain_dataset_snapshot_payload CHECK ((
  id = project_id || ':' || (body->>'id')
  AND organization_id::text = body->'scope'->>'tenantId'
  AND project_id = body->'scope'->>'projectId'
  AND dataset_id = project_id || ':' || (body->>'datasetId')
  AND policy_digest = body->>'policyDigest'
  AND parent_snapshot_id IS NOT DISTINCT FROM (project_id || ':' || (body->>'parentSnapshotId'))
  AND snapshot_digest ~ '^[a-f0-9]{64}$'
) IS TRUE);
--> statement-breakpoint
CREATE FUNCTION gefi_dataset_history_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE provider text;
DECLARE latest integer;
BEGIN
  SELECT d.dataset->>'providerId' INTO provider FROM domain_datasets d
    WHERE d.id = NEW.dataset_id AND d.organization_id = NEW.organization_id AND d.project_id = NEW.project_id
    FOR UPDATE;
  IF provider IS NULL THEN
    RAISE EXCEPTION 'dataset scope missing' USING ERRCODE = '23514';
  END IF;
  IF TG_TABLE_NAME = 'domain_dataset_policies' THEN
    SELECT max(p.version) INTO latest FROM domain_dataset_policies p
      WHERE p.dataset_id = NEW.dataset_id AND p.organization_id = NEW.organization_id;
    IF NEW.policy->>'providerId' IS DISTINCT FROM provider OR NEW.version <= coalesce(latest, 0) THEN
      RAISE EXCEPTION 'dataset policy version or provider mismatch' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW.body->>'providerId' IS DISTINCT FROM provider OR
      NEW.policy_digest IS DISTINCT FROM (
        SELECT p.policy_digest FROM domain_dataset_policies p WHERE p.dataset_id = NEW.dataset_id
          AND p.organization_id = NEW.organization_id ORDER BY p.version DESC LIMIT 1
      ) OR (
        NEW.parent_snapshot_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM domain_dataset_snapshots s WHERE s.organization_id = NEW.organization_id
            AND s.project_id = NEW.project_id AND s.dataset_id = NEW.dataset_id AND s.id = NEW.parent_snapshot_id
            AND (s.body->>'asOf')::timestamptz < (NEW.body->>'asOf')::timestamptz
        )
      ) THEN
      RAISE EXCEPTION 'dataset snapshot policy, provider or correction mismatch' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_dataset_policy_bound BEFORE INSERT ON domain_dataset_policies
  FOR EACH ROW EXECUTE FUNCTION gefi_dataset_history_append();
--> statement-breakpoint
CREATE TRIGGER domain_dataset_snapshot_bound BEFORE INSERT ON domain_dataset_snapshots
  FOR EACH ROW EXECUTE FUNCTION gefi_dataset_history_append();
--> statement-breakpoint
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['domain_datasets', 'domain_dataset_policies', 'domain_dataset_snapshots'] LOOP
    EXECUTE format('CREATE TRIGGER domain_dataset_owner BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope()', table_name);
    EXECUTE format('CREATE TRIGGER domain_dataset_immutable BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt()', table_name);
  END LOOP;
END $$;
