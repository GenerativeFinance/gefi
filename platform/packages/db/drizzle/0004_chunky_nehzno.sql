CREATE TABLE "round_roster" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"participant_id" uuid NOT NULL,
	"public_key" text NOT NULL,
	"policy_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "client_updates" ADD COLUMN "contribution_digest" text;--> statement-breakpoint
ALTER TABLE "client_updates" ADD COLUMN "signed_context_digest" text;--> statement-breakpoint
ALTER TABLE "round_roster" ADD CONSTRAINT "round_roster_round_id_training_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."training_rounds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_roster" ADD CONSTRAINT "round_roster_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "roster_round_participant" ON "round_roster" USING btree ("round_id","participant_id");--> statement-breakpoint
CREATE TRIGGER roster_owner BEFORE INSERT OR UPDATE ON round_roster FOR EACH ROW EXECUTE FUNCTION gefi_check_contribution_owner();
CREATE TRIGGER tenant_write_scope BEFORE INSERT OR UPDATE ON round_roster FOR EACH ROW EXECUTE FUNCTION gefi_check_write_scope();
CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON round_roster FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
ALTER TABLE round_roster ADD CONSTRAINT roster_policy_hash CHECK(policy_hash ~ '^[0-9a-f]{64}$');
CREATE FUNCTION gefi_check_frozen_roster() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; r training_rounds; manifest jsonb; roster jsonb; n int;
BEGIN
 IF TG_TABLE_NAME='training_rounds' THEN target:=NEW.id; ELSE target:=NEW.round_id; END IF;
 SELECT * INTO r FROM training_rounds WHERE id=target;
 SELECT count(*),jsonb_agg(jsonb_build_object('participantId',participant_id::text,'publicKey',public_key) ORDER BY participant_id) INTO n,roster FROM round_roster WHERE round_id=target;
 IF n=0 THEN RETURN NULL; END IF;
 SELECT m.manifest INTO manifest FROM round_manifests m WHERE m.round_id=target;
 IF n<>r.min_cohort_size OR n<3 OR manifest IS NULL OR
    manifest->'policy'->'roster' IS DISTINCT FROM roster OR
    manifest->'policy'->>'modelId' IS DISTINCT FROM r.model_id::text OR
    manifest->'policy'->>'modelVersionHash' IS DISTINCT FROM r.model_version_hash OR
    (manifest->'policy'->>'quorum')::int IS DISTINCT FROM n OR
    (manifest->'policy'->>'denominator')::int IS DISTINCT FROM n OR
    EXISTS(SELECT 1 FROM round_roster WHERE round_id=target AND policy_hash IS DISTINCT FROM manifest->>'policyHash')
 THEN RAISE EXCEPTION 'frozen roster or denominator differs from admitted manifest' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER frozen_roster AFTER INSERT ON round_roster DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gefi_check_frozen_roster();
CREATE CONSTRAINT TRIGGER round_roster_policy AFTER UPDATE ON training_rounds DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gefi_check_frozen_roster();
