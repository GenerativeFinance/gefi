ALTER TABLE domain_project_grants DROP CONSTRAINT domain_project_permissions;
--> statement-breakpoint
ALTER TABLE domain_project_grants ADD CONSTRAINT domain_project_permissions CHECK (
  array_position(permissions, NULL) IS NULL AND permissions <@ ARRAY[
    'runs:read', 'runs:write', 'evidence:read', 'evidence:write', 'evidence:publish',
    'models:read', 'models:write', 'datasets:read', 'datasets:write', 'jobs:read', 'jobs:write',
    'jobs:work', 'jobs:recover', 'replay:read', 'replay:run', 'results:review'
  ]::text[]
);
--> statement-breakpoint
CREATE TABLE "domain_cash_review_decisions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"review_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"decision" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_cash_review_decision_once" UNIQUE("review_id","actor_id")
);
--> statement-breakpoint
CREATE TABLE "domain_cash_reviews" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"run_id" uuid NOT NULL,
	"manifest_id" text NOT NULL,
	"attempt_id" text NOT NULL,
	"result_id" text NOT NULL,
	"receipt_id" text NOT NULL,
	"artifact_sha256" text NOT NULL,
	"binding_digest" text NOT NULL,
	"requested_by" uuid NOT NULL,
	"reviewer_ids" uuid[] NOT NULL,
	"reason" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_cash_review_idempotency" UNIQUE("organization_id","requested_by","idempotency_key"),
	CONSTRAINT "domain_cash_review_scope" UNIQUE("organization_id","project_id","id")
);
--> statement-breakpoint
ALTER TABLE "domain_cash_review_decisions" ADD CONSTRAINT "domain_cash_review_decisions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_cash_review_decisions" ADD CONSTRAINT "domain_cash_review_decisions_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_cash_review_decisions" ADD CONSTRAINT "domain_cash_review_decision_review" FOREIGN KEY ("organization_id","project_id","review_id") REFERENCES "public"."domain_cash_reviews"("organization_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_cash_reviews" ADD CONSTRAINT "domain_cash_reviews_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_cash_reviews" ADD CONSTRAINT "domain_cash_reviews_run_id_domain_cash_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."domain_cash_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_cash_reviews" ADD CONSTRAINT "domain_cash_reviews_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_cash_reviews" ADD CONSTRAINT "domain_cash_review_receipt" FOREIGN KEY ("organization_id","receipt_id") REFERENCES "public"."domain_run_outputs"("organization_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE domain_cash_reviews ADD CONSTRAINT domain_cash_review_shape CHECK (
  artifact_sha256 ~ '^[a-f0-9]{64}$' AND binding_digest ~ '^[a-f0-9]{64}$' AND input_hash ~ '^[a-f0-9]{64}$'
  AND idempotency_key ~ '^[A-Za-z0-9:_-]{1,128}$' AND char_length(reason) BETWEEN 1 AND 2048
  AND cardinality(reviewer_ids) BETWEEN 1 AND 5 AND array_position(reviewer_ids, NULL) IS NULL
  AND NOT requested_by = ANY(reviewer_ids)
);
--> statement-breakpoint
ALTER TABLE domain_cash_review_decisions ADD CONSTRAINT domain_cash_review_decision_shape CHECK (
  decision IN ('approve', 'reject') AND char_length(reason) BETWEEN 1 AND 2048
);
--> statement-breakpoint
CREATE FUNCTION gefi_cash_review_binding() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM domain_cash_runs run
    JOIN domain_run_outputs o ON o.organization_id = run.organization_id AND o.id = run.receipt_id
    WHERE run.id = NEW.run_id AND run.organization_id = NEW.organization_id AND run.project_id = NEW.project_id
      AND run.manifest_id = NEW.manifest_id AND run.attempt_id = NEW.attempt_id AND run.result_id = NEW.result_id
      AND run.receipt_id = NEW.receipt_id AND o.receipt->'artifact'->>'sha256' = NEW.artifact_sha256
      AND run.created_by <> ALL(NEW.reviewer_ids)
  ) OR cardinality(NEW.reviewer_ids) <> (SELECT count(DISTINCT picked) FROM unnest(NEW.reviewer_ids) AS picked) THEN
    RAISE EXCEPTION 'cash review binding mismatch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE FUNCTION gefi_cash_review_decision_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM domain_cash_reviews review
    WHERE review.id = NEW.review_id AND review.organization_id = NEW.organization_id
      AND review.project_id = NEW.project_id AND NEW.actor_id = ANY(review.reviewer_ids)
  ) THEN
    RAISE EXCEPTION 'cash review decision outside assignment' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['domain_cash_reviews', 'domain_cash_review_decisions'] LOOP
    EXECUTE format('CREATE TRIGGER domain_cash_review_owner BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope()', table_name);
    EXECUTE format('CREATE TRIGGER domain_cash_review_history BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt()', table_name);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_cash_review_bound BEFORE INSERT ON domain_cash_reviews
  FOR EACH ROW EXECUTE FUNCTION gefi_cash_review_binding();
--> statement-breakpoint
CREATE TRIGGER domain_cash_review_decision_bound BEFORE INSERT ON domain_cash_review_decisions
  FOR EACH ROW EXECUTE FUNCTION gefi_cash_review_decision_scope();
