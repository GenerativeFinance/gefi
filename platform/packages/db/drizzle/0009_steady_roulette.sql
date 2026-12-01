CREATE TABLE "numeric_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"admission_id" uuid NOT NULL,
	"status" text NOT NULL,
	"result" jsonb NOT NULL,
	"observation" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verifier_admissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"round_id" uuid NOT NULL,
	"model_id" uuid NOT NULL,
	"subject" text NOT NULL,
	"application_hash" text NOT NULL,
	"request" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verifier_revocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"admission_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "verifier_revocations_admission_id_unique" UNIQUE("admission_id")
);
--> statement-breakpoint
ALTER TABLE "numeric_verifications" ADD CONSTRAINT "numeric_verifications_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "numeric_verifications" ADD CONSTRAINT "numeric_verifications_admission_id_verifier_admissions_id_fk" FOREIGN KEY ("admission_id") REFERENCES "public"."verifier_admissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifier_admissions" ADD CONSTRAINT "verifier_admissions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifier_admissions" ADD CONSTRAINT "verifier_admissions_round_id_training_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."training_rounds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifier_admissions" ADD CONSTRAINT "verifier_admissions_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifier_revocations" ADD CONSTRAINT "verifier_revocations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifier_revocations" ADD CONSTRAINT "verifier_revocations_admission_id_verifier_admissions_id_fk" FOREIGN KEY ("admission_id") REFERENCES "public"."verifier_admissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE verifier_admissions ADD CONSTRAINT verifier_admission_owner UNIQUE(id,organization_id);
ALTER TABLE verifier_admissions ADD CONSTRAINT verifier_model_owner FOREIGN KEY(model_id,organization_id) REFERENCES models(id,organization_id);
ALTER TABLE verifier_admissions ADD CONSTRAINT verifier_round_model FOREIGN KEY(round_id,model_id) REFERENCES training_rounds(id,model_id);
ALTER TABLE numeric_verifications ADD CONSTRAINT numeric_admission_owner FOREIGN KEY(admission_id,organization_id) REFERENCES verifier_admissions(id,organization_id);
ALTER TABLE verifier_revocations ADD CONSTRAINT revocation_admission_owner FOREIGN KEY(admission_id,organization_id) REFERENCES verifier_admissions(id,organization_id);
ALTER TABLE verifier_admissions ADD CONSTRAINT verifier_artifact_identity CHECK(application_hash ~ '^[0-9a-f]{64}$' AND request->>'schemaVersion'='gefi.verifier.v2' AND request->'expected'->>'admissionContextId'=id::text AND request->'expected'->'application'->>'tenantId'=organization_id::text AND request->'expected'->'application'->>'modelId'=model_id::text AND request->'expected'->'application'->>'roundId'=round_id::text AND octet_length(decode(request->'proof'->>'bytes','base64'))=128 AND encode(sha256(decode(request->'proof'->>'bytes','base64')),'hex')=request->'expected'->'proofArtifact'->>'sha256' AND expires_at>created_at AND expires_at<=created_at+interval '300 seconds');
ALTER TABLE numeric_verifications ADD CONSTRAINT numeric_result_scope CHECK(status IN ('passed','failed','blocked') AND result->>'schemaVersion'='gefi.verifier.v2' AND result->>'status'=status AND (status<>'passed' OR result->'verified'='true'::jsonb AND result->>'verificationScope'='numeric_statement_only' AND result->>'applicationBinding'='not_proven'));
CREATE UNIQUE INDEX numeric_passed_once ON numeric_verifications(admission_id) WHERE status='passed';
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['verifier_admissions','numeric_verifications','verifier_revocations'] LOOP
 EXECUTE format('CREATE TRIGGER verifier_tenant BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope()',t);
 EXECUTE format('CREATE TRIGGER immutable_verifier_record BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt()',t);
 END LOOP;
END $$;
