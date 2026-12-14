-- #85: a lapsed dataset policy's existing-artifact action, appended once per cash run and policy version.
CREATE TABLE "domain_dataset_artifact_handling" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id"),
	"project_id" text NOT NULL,
	"cash_run_id" uuid NOT NULL REFERENCES "public"."domain_cash_runs"("id"),
	"receipt_id" text,
	"dataset_id" text NOT NULL,
	"snapshot_id" text NOT NULL,
	"policy_version" integer NOT NULL,
	"policy_digest" text NOT NULL,
	"existing_artifact_action" text NOT NULL CHECK ("existing_artifact_action" IN ('quarantine', 'delete', 'require_review')),
	"reason" text NOT NULL CHECK ("reason" IN ('revoked', 'expired', 'retention_ended', 'not_yet_valid')),
	"recorded_by" uuid NOT NULL REFERENCES "public"."users"("id"),
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_dataset_artifact_handling_once" UNIQUE("organization_id","cash_run_id","dataset_id","policy_digest"),
	CONSTRAINT "domain_dataset_artifact_handling_receipt" FOREIGN KEY ("organization_id","receipt_id")
		REFERENCES "public"."domain_run_outputs"("organization_id","id"),
	CONSTRAINT "domain_dataset_artifact_handling_policy" FOREIGN KEY ("organization_id","project_id","dataset_id","policy_digest")
		REFERENCES "public"."domain_dataset_policies"("organization_id","project_id","dataset_id","policy_digest"),
	CONSTRAINT "domain_dataset_artifact_handling_snapshot" FOREIGN KEY ("organization_id","project_id","dataset_id","snapshot_id")
		REFERENCES "public"."domain_dataset_snapshots"("organization_id","project_id","dataset_id","id")
);
--> statement-breakpoint
CREATE FUNCTION gefi_dataset_artifact_handling() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'dataset artifact handling is append-only' USING ERRCODE = '23514';
  END IF;
  -- The record names the run's own receipt and the policy version's own declared action.
  IF NOT EXISTS (SELECT 1 FROM domain_cash_runs run WHERE run.id = NEW.cash_run_id
      AND run.organization_id = NEW.organization_id AND run.project_id = NEW.project_id
      AND run.receipt_id IS NOT DISTINCT FROM NEW.receipt_id) THEN
    RAISE EXCEPTION 'dataset artifact handling run or receipt mismatch' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM domain_dataset_policies policy WHERE policy.organization_id = NEW.organization_id
      AND policy.project_id = NEW.project_id AND policy.dataset_id = NEW.dataset_id
      AND policy.policy_digest = NEW.policy_digest AND policy.version = NEW.policy_version
      AND policy.policy ->> 'existingArtifactAction' = NEW.existing_artifact_action) THEN
    RAISE EXCEPTION 'dataset artifact handling policy mismatch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER domain_dataset_artifact_handling_bound BEFORE INSERT OR UPDATE OR DELETE ON domain_dataset_artifact_handling
FOR EACH ROW EXECUTE FUNCTION gefi_dataset_artifact_handling();
