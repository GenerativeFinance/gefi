-- #1264: review of one exact evidence bundle (#1262), for one stated use, over cash runs, valuation runs and GF-M experiments.
CREATE TABLE "domain_evidence_reviews" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"subject_kind" text NOT NULL,
	"subject_id" text NOT NULL,
	"result_id" text NOT NULL,
	"scope" text NOT NULL,
	"subject_digest" text NOT NULL,
	"run_created_by" uuid NOT NULL REFERENCES "users"("id"),
	"requested_by" uuid NOT NULL REFERENCES "users"("id"),
	"reviewer_ids" uuid[] NOT NULL,
	"reason" text NOT NULL,
	"protocol" text,
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_evidence_review_idempotency" UNIQUE("organization_id","project_id","requested_by","idempotency_key"),
	CONSTRAINT "domain_evidence_review_scope" UNIQUE("organization_id","project_id","id"),
	CONSTRAINT "domain_evidence_review_result" FOREIGN KEY ("organization_id","result_id") REFERENCES "domain_experiment_results"("organization_id","id"),
	-- There is no live scope (#1258 row 3).
	CONSTRAINT "domain_evidence_review_shape" CHECK (
		"subject_kind" IN ('cash_run', 'valuation_run', 'gfm_experiment')
		AND "scope" IN ('numerical_validation', 'scientific_evaluation', 'research_use', 'paper_use')
		AND "subject_digest" ~ '^[a-f0-9]{64}$' AND "input_hash" ~ '^[a-f0-9]{64}$'
		AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$' AND char_length("reason") BETWEEN 1 AND 2048
		AND cardinality("reviewer_ids") BETWEEN 1 AND 5 AND array_position("reviewer_ids", NULL) IS NULL
		AND ("subject_kind" = 'gfm_experiment') = ("protocol" IS NOT NULL)
	),
	-- "Independent" is someone who neither created the run nor asked for the review (#1258 row 4).
	CONSTRAINT "domain_evidence_review_independent" CHECK (
		NOT "requested_by" = ANY("reviewer_ids") AND NOT "run_created_by" = ANY("reviewer_ids")
	)
);
--> statement-breakpoint
CREATE TABLE "domain_evidence_review_decisions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"review_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL REFERENCES "users"("id"),
	"actor_role" text NOT NULL,
	"actor_permissions" text[] NOT NULL,
	"decision" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_evidence_review_decision_once" UNIQUE("review_id","actor_id"),
	CONSTRAINT "domain_evidence_review_decision_review" FOREIGN KEY ("organization_id","project_id","review_id")
		REFERENCES "domain_evidence_reviews"("organization_id","project_id","id"),
	CONSTRAINT "domain_evidence_review_decision_shape" CHECK (
		"decision" IN ('approve', 'reject') AND char_length("reason") BETWEEN 1 AND 2048
		AND char_length("actor_role") > 0 AND 'results:review' = ANY("actor_permissions")
	)
);
--> statement-breakpoint
CREATE FUNCTION gefi_evidence_review_binding() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF cardinality(NEW.reviewer_ids) <> (SELECT count(DISTINCT picked) FROM unnest(NEW.reviewer_ids) AS picked) OR NOT EXISTS (
    SELECT 1 FROM domain_experiment_results r
    JOIN domain_run_manifests m ON m.organization_id = r.organization_id AND m.project_id = r.project_id AND m.id = r.manifest_id
    JOIN domain_run_attempts a ON a.organization_id = r.organization_id AND a.id = r.attempt_id
    WHERE r.organization_id = NEW.organization_id AND r.project_id = NEW.project_id AND r.id = NEW.result_id AND CASE NEW.subject_kind
      WHEN 'cash_run' THEN EXISTS (
        SELECT 1 FROM domain_cash_runs run WHERE run.organization_id = NEW.organization_id AND run.project_id = NEW.project_id
          AND run.id::text = NEW.subject_id AND run.result_id = NEW.result_id AND run.created_by = NEW.run_created_by)
      WHEN 'valuation_run' THEN m.manifest -> 'body' -> 'parameters' ->> 'execution' = 'catalogue_valuation_v1'
        AND a.run_id = NEW.subject_id AND a.parent_attempt_id IS NULL
        -- No creator column: the append-only audit event names the person, as in evidence-reviews.ts.
        AND EXISTS (SELECT 1 FROM audit_events e WHERE e.organization_id = NEW.organization_id AND e.subject_type = 'valuation_run'
          AND e.subject_id = NEW.subject_id AND e.kind LIKE 'financial.valuation.%' AND e.actor_id = NEW.run_created_by::text)
      -- The protocol kept with the review is the one the experiment's manifest names, so it can be read after the file changes.
      WHEN 'gfm_experiment' THEN m.manifest -> 'body' -> 'parameters' ->> 'scope' = 'registered_catalogue_experiment'
        AND r.result ->> 'id' = NEW.subject_id
        AND m.manifest -> 'body' -> 'parameters' ->> 'protocolSha256' = encode(sha256(convert_to(NEW.protocol, 'UTF8')), 'hex')
        AND EXISTS (SELECT 1 FROM audit_events e WHERE e.organization_id = NEW.organization_id AND e.subject_type = 'experiment_result'
          AND e.subject_id = NEW.result_id AND e.kind = 'evidence.admission_bundle.adopted' AND e.actor_id = NEW.run_created_by::text)
      ELSE false END
  ) THEN
    RAISE EXCEPTION 'evidence review binding mismatch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE FUNCTION gefi_evidence_review_decision_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM domain_evidence_reviews review
    WHERE review.id = NEW.review_id AND review.organization_id = NEW.organization_id
      AND review.project_id = NEW.project_id AND NEW.actor_id = ANY(review.reviewer_ids)
  ) THEN
    RAISE EXCEPTION 'evidence review decision outside assignment' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_evidence_review_bound BEFORE INSERT ON "domain_evidence_reviews"
  FOR EACH ROW EXECUTE FUNCTION gefi_evidence_review_binding();
--> statement-breakpoint
CREATE TRIGGER domain_evidence_review_decision_bound BEFORE INSERT ON "domain_evidence_review_decisions"
  FOR EACH ROW EXECUTE FUNCTION gefi_evidence_review_decision_scope();
--> statement-breakpoint
CREATE TRIGGER domain_evidence_review_owner BEFORE INSERT ON "domain_evidence_reviews"
  FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
CREATE TRIGGER domain_evidence_review_history BEFORE UPDATE OR DELETE ON "domain_evidence_reviews"
  FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
--> statement-breakpoint
ALTER TABLE "domain_evidence_reviews" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "domain_evidence_reviews" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "gefi_tenant_isolation" ON "domain_evidence_reviews"
  USING ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid);
--> statement-breakpoint
CREATE TRIGGER domain_evidence_review_owner BEFORE INSERT ON "domain_evidence_review_decisions"
  FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
CREATE TRIGGER domain_evidence_review_history BEFORE UPDATE OR DELETE ON "domain_evidence_review_decisions"
  FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
--> statement-breakpoint
ALTER TABLE "domain_evidence_review_decisions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "domain_evidence_review_decisions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "gefi_tenant_isolation" ON "domain_evidence_review_decisions"
  USING ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid);
