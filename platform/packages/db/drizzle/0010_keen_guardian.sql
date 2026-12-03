CREATE TABLE "model_privacy_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"scope_id" uuid NOT NULL,
	"model_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"policy" jsonb NOT NULL,
	"policy_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "privacy_release_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"scope_id" uuid NOT NULL,
	"release_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"actor_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "privacy_releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"scope_id" uuid NOT NULL,
	"model_id" uuid NOT NULL,
	"round_id" uuid NOT NULL,
	"operation_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"context_hash" text NOT NULL,
	"policy_id" uuid NOT NULL,
	"artifact_digest" text NOT NULL,
	"state" text NOT NULL,
	"reserved_bound" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "protected_privacy_scopes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"unit_identity_hash" text NOT NULL,
	"delta" double precision NOT NULL,
	"max_epsilon" double precision NOT NULL,
	"accountant_version" text NOT NULL,
	"revision" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "protected_privacy_scopes_unit_identity_hash_unique" UNIQUE("unit_identity_hash")
);
--> statement-breakpoint
ALTER TABLE "model_privacy_policies" ADD CONSTRAINT "model_privacy_policies_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_privacy_policies" ADD CONSTRAINT "model_privacy_policies_scope_id_protected_privacy_scopes_id_fk" FOREIGN KEY ("scope_id") REFERENCES "public"."protected_privacy_scopes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_privacy_policies" ADD CONSTRAINT "model_privacy_policies_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_release_events" ADD CONSTRAINT "privacy_release_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_release_events" ADD CONSTRAINT "privacy_release_events_scope_id_protected_privacy_scopes_id_fk" FOREIGN KEY ("scope_id") REFERENCES "public"."protected_privacy_scopes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_release_events" ADD CONSTRAINT "privacy_release_events_release_id_privacy_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."privacy_releases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_releases" ADD CONSTRAINT "privacy_releases_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_releases" ADD CONSTRAINT "privacy_releases_scope_id_protected_privacy_scopes_id_fk" FOREIGN KEY ("scope_id") REFERENCES "public"."protected_privacy_scopes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_releases" ADD CONSTRAINT "privacy_releases_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_releases" ADD CONSTRAINT "privacy_releases_round_id_training_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."training_rounds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_releases" ADD CONSTRAINT "privacy_releases_policy_id_model_privacy_policies_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."model_privacy_policies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "protected_privacy_scopes" ADD CONSTRAINT "protected_privacy_scopes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "privacy_policy_version" ON "model_privacy_policies" USING btree ("model_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "privacy_release_key" ON "privacy_releases" USING btree ("scope_id","operation_key");--> statement-breakpoint
ALTER TABLE protected_privacy_scopes ADD CONSTRAINT privacy_scope_owner UNIQUE(id,organization_id);
ALTER TABLE model_privacy_policies ADD CONSTRAINT privacy_policy_identity UNIQUE(id,organization_id,scope_id,model_id);
ALTER TABLE model_privacy_policies ADD CONSTRAINT policy_scope_owner FOREIGN KEY(scope_id,organization_id) REFERENCES protected_privacy_scopes(id,organization_id);
ALTER TABLE model_privacy_policies ADD CONSTRAINT policy_model_owner FOREIGN KEY(model_id,organization_id) REFERENCES models(id,organization_id);
ALTER TABLE privacy_releases ADD CONSTRAINT release_policy_owner FOREIGN KEY(policy_id,organization_id,scope_id,model_id) REFERENCES model_privacy_policies(id,organization_id,scope_id,model_id);
ALTER TABLE privacy_releases ADD CONSTRAINT privacy_release_owner UNIQUE(id,organization_id,scope_id);
ALTER TABLE privacy_releases ADD CONSTRAINT release_round_model FOREIGN KEY(round_id,model_id) REFERENCES training_rounds(id,model_id);
ALTER TABLE privacy_release_events ADD CONSTRAINT privacy_event_owner FOREIGN KEY(release_id,organization_id,scope_id) REFERENCES privacy_releases(id,organization_id,scope_id);
ALTER TABLE protected_privacy_scopes ADD CONSTRAINT valid_protected_scope CHECK(unit_identity_hash ~ '^[a-f0-9]{64}$' AND delta BETWEEN 1e-12 AND 0.01 AND max_epsilon>0 AND max_epsilon<'Infinity'::float8 AND accountant_version='dp-accounting/0.6.0:RdpAccountant' AND revision>0);
ALTER TABLE model_privacy_policies ADD CONSTRAINT valid_mechanism_policy CHECK(version>0 AND policy_hash ~ '^[a-f0-9]{64}$' AND policy->>'profile'='gefi.central-gaussian.zero-out.v1' AND policy->>'adjacency'='zero_out_one_participant_slot' AND (policy->>'sampling_rate')::float8=1);
ALTER TABLE privacy_releases ADD CONSTRAINT valid_privacy_release CHECK(state IN ('reserved','possible','disclosed','cancelled') AND artifact_digest ~ '^[a-f0-9]{64}$' AND input_hash ~ '^[a-f0-9]{64}$' AND context_hash ~ '^[a-f0-9]{64}$' AND reserved_bound>=0 AND reserved_bound<'Infinity'::float8);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['protected_privacy_scopes','model_privacy_policies','privacy_releases','privacy_release_events'] LOOP
 EXECUTE format('CREATE TRIGGER privacy_scope_tenant BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope()',t);
 END LOOP;
END $$;
CREATE TRIGGER immutable_privacy_policy BEFORE UPDATE OR DELETE ON model_privacy_policies FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
CREATE TRIGGER immutable_privacy_event BEFORE UPDATE OR DELETE ON privacy_release_events FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
CREATE FUNCTION gefi_protected_scope_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.id<>OLD.id OR NEW.organization_id<>OLD.organization_id OR NEW.unit_identity_hash<>OLD.unit_identity_hash OR NEW.delta<>OLD.delta OR NEW.max_epsilon<>OLD.max_epsilon OR NEW.accountant_version<>OLD.accountant_version OR NEW.revision<=OLD.revision THEN RAISE EXCEPTION 'immutable protected scope policy/revision' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protected_scope_history BEFORE UPDATE ON protected_privacy_scopes FOR EACH ROW EXECUTE FUNCTION gefi_protected_scope_history();
CREATE FUNCTION gefi_privacy_release_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.id<>OLD.id OR NEW.organization_id<>OLD.organization_id OR NEW.scope_id<>OLD.scope_id OR NEW.model_id<>OLD.model_id OR NEW.round_id<>OLD.round_id OR NEW.operation_key<>OLD.operation_key OR NEW.input_hash<>OLD.input_hash OR NEW.context_hash<>OLD.context_hash OR NEW.policy_id<>OLD.policy_id OR NEW.artifact_digest<>OLD.artifact_digest OR NEW.reserved_bound<>OLD.reserved_bound OR NOT(OLD.state='reserved' AND NEW.state IN ('possible','cancelled') OR OLD.state='possible' AND NEW.state='disclosed') THEN RAISE EXCEPTION 'privacy exposure history cannot be reset' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER privacy_release_history BEFORE UPDATE ON privacy_releases FOR EACH ROW EXECUTE FUNCTION gefi_privacy_release_history();
CREATE TRIGGER retained_privacy_release BEFORE DELETE ON privacy_releases FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
