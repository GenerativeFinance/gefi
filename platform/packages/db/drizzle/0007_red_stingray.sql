CREATE TABLE "governance_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"review_id" uuid NOT NULL,
	"actor_id" text NOT NULL,
	"kind" text NOT NULL,
	"reason" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "governance_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"model_id" uuid NOT NULL,
	"artifact_id" uuid NOT NULL,
	"scope_hash" text NOT NULL,
	"scope" jsonb NOT NULL,
	"requested_by" text NOT NULL,
	"reviewer_ids" jsonb NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "release_authorizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"review_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"action" text NOT NULL,
	"environment" text NOT NULL,
	"status" text NOT NULL,
	"reason" text NOT NULL,
	"artifact_digest" text NOT NULL,
	"monitoring_policy_digest" text NOT NULL,
	"target_id" uuid,
	"authorized_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "governance_events" ADD CONSTRAINT "governance_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "governance_events" ADD CONSTRAINT "governance_events_review_id_governance_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."governance_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "governance_reviews" ADD CONSTRAINT "governance_reviews_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "governance_reviews" ADD CONSTRAINT "governance_reviews_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "governance_reviews" ADD CONSTRAINT "governance_reviews_artifact_id_artifacts_id_fk" FOREIGN KEY ("artifact_id") REFERENCES "public"."artifacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_authorizations" ADD CONSTRAINT "release_authorizations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_authorizations" ADD CONSTRAINT "release_authorizations_review_id_governance_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."governance_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "release_authorization_key" ON "release_authorizations" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
ALTER TABLE artifacts ADD CONSTRAINT artifact_review_owner UNIQUE(id,organization_id,model_id);
ALTER TABLE governance_reviews ADD CONSTRAINT governance_review_owner UNIQUE(id,organization_id);
ALTER TABLE governance_reviews ADD CONSTRAINT governance_model_owner FOREIGN KEY(model_id,organization_id) REFERENCES models(id,organization_id);
ALTER TABLE governance_reviews ADD CONSTRAINT governance_artifact_owner FOREIGN KEY(artifact_id,organization_id,model_id) REFERENCES artifacts(id,organization_id,model_id);
ALTER TABLE governance_events ADD CONSTRAINT governance_event_owner FOREIGN KEY(review_id,organization_id) REFERENCES governance_reviews(id,organization_id);
ALTER TABLE release_authorizations ADD CONSTRAINT release_review_owner FOREIGN KEY(review_id,organization_id) REFERENCES governance_reviews(id,organization_id);
ALTER TABLE release_authorizations ADD CONSTRAINT release_target_owner UNIQUE(id,organization_id);
ALTER TABLE release_authorizations ADD CONSTRAINT release_target FOREIGN KEY(target_id,organization_id) REFERENCES release_authorizations(id,organization_id);
ALTER TABLE governance_reviews ADD CONSTRAINT review_scope_hash CHECK(scope_hash ~ '^[0-9a-f]{64}$' AND jsonb_typeof(reviewer_ids)='array' AND jsonb_array_length(reviewer_ids) BETWEEN 1 AND 10);
ALTER TABLE release_authorizations ADD CONSTRAINT release_state CHECK(status IN ('authorized','blocked') AND action IN ('promote','retire','rollback') AND environment IN ('research','paper','live') AND NOT(status='authorized' AND environment='live') AND artifact_digest ~ '^[0-9a-f]{64}$' AND input_hash ~ '^[0-9a-f]{64}$' AND monitoring_policy_digest ~ '^[0-9a-f]{64}$');
CREATE UNIQUE INDEX governance_decision_once ON governance_events(review_id,actor_id) WHERE kind='decision.recorded';
CREATE FUNCTION gefi_governance_scope() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE scoped text;
BEGIN
 scoped:=current_setting('gefi.organization_id',true);
 IF scoped IS NOT NULL AND scoped<>'' AND NEW.organization_id<>scoped::uuid THEN RAISE EXCEPTION 'governance outside tenant' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['governance_reviews','governance_events','release_authorizations'] LOOP
 EXECUTE format('CREATE TRIGGER governance_tenant BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope()',t);
 EXECUTE format('CREATE TRIGGER immutable_governance BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt()',t);
 END LOOP;
END $$;
CREATE FUNCTION gefi_release_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE review governance_reviews;
BEGIN
 IF NEW.status='authorized' THEN
 SELECT * INTO review FROM governance_reviews WHERE id=NEW.review_id;
 IF NEW.authorized_by=review.requested_by OR review.reviewer_ids ? NEW.authorized_by
 OR NOT EXISTS(SELECT 1 FROM users u JOIN memberships m ON m.user_id=u.id WHERE u.id::text=NEW.authorized_by AND u.disabled_at IS NULL AND m.organization_id=NEW.organization_id AND m.role IN ('owner','admin'))
 OR NEW.artifact_digest IS DISTINCT FROM review.scope->>'artifactDigest'
 OR review.scope->'observation'->'supported' IS DISTINCT FROM 'true'::jsonb
 OR review.scope->'observation'->'proof'->>'status' IS DISTINCT FROM 'passed'
 OR review.scope->'observation'->'evaluation'->>'status' IS DISTINCT FROM 'passed'
 OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(review.reviewer_ids) AS members(reviewer_id) WHERE NOT EXISTS(SELECT 1 FROM governance_events e WHERE e.review_id=review.id AND e.actor_id=members.reviewer_id AND e.kind='decision.recorded' AND e.payload->>'decision'='approve'))
 OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(review.reviewer_ids) AS members(reviewer_id) WHERE NOT EXISTS(SELECT 1 FROM users u JOIN memberships m ON m.user_id=u.id WHERE u.id::text=members.reviewer_id AND u.disabled_at IS NULL AND m.organization_id=NEW.organization_id AND m.role IN ('owner','admin','analyst','developer','regulator','reviewer')))
 OR EXISTS(SELECT 1 FROM governance_events e WHERE e.review_id=review.id AND e.kind='finding.opened' AND e.payload->>'severity'='blocking' AND NOT EXISTS(SELECT 1 FROM governance_events resolved WHERE resolved.review_id=review.id AND resolved.kind='finding.resolved' AND resolved.payload->>'findingId'=e.id::text))
 THEN RAISE EXCEPTION 'release lacks independent approval/evidence' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER release_approval BEFORE INSERT ON release_authorizations FOR EACH ROW EXECUTE FUNCTION gefi_release_approval();
