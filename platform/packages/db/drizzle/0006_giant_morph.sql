CREATE TABLE "exposure_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"model_id" uuid NOT NULL,
	"round_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"effect_key" text NOT NULL,
	"epsilon" double precision NOT NULL,
	"accountant_version" text NOT NULL,
	"mode" text NOT NULL,
	"state" text NOT NULL,
	"artifact_references" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exposure_events_effect_key_unique" UNIQUE("effect_key")
);
--> statement-breakpoint
CREATE TABLE "round_effects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"round_id" uuid NOT NULL,
	"effect_key" text NOT NULL,
	"kind" text NOT NULL,
	"state" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"lease_token" text,
	"lease_until" timestamp with time zone,
	"input" jsonb NOT NULL,
	"output" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "round_effects_effect_key_unique" UNIQUE("effect_key")
);
--> statement-breakpoint
CREATE TABLE "round_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"round_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"stage" text NOT NULL,
	"revision" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "round_operations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"round_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"context_hash" text NOT NULL,
	"stage" text NOT NULL,
	"revision" integer NOT NULL,
	"result" jsonb,
	"failure" text,
	"http_status" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "round_operations_round_id_unique" UNIQUE("round_id")
);
--> statement-breakpoint
ALTER TABLE "exposure_events" ADD CONSTRAINT "exposure_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exposure_events" ADD CONSTRAINT "exposure_events_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exposure_events" ADD CONSTRAINT "exposure_events_round_id_training_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."training_rounds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exposure_events" ADD CONSTRAINT "exposure_events_operation_id_round_operations_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."round_operations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_effects" ADD CONSTRAINT "round_effects_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_effects" ADD CONSTRAINT "round_effects_operation_id_round_operations_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."round_operations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_effects" ADD CONSTRAINT "round_effects_round_id_training_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."training_rounds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_events" ADD CONSTRAINT "round_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_events" ADD CONSTRAINT "round_events_operation_id_round_operations_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."round_operations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_events" ADD CONSTRAINT "round_events_round_id_training_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."training_rounds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_operations" ADD CONSTRAINT "round_operations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_operations" ADD CONSTRAINT "round_operations_round_id_training_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."training_rounds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "round_effect_kind" ON "round_effects" USING btree ("operation_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "round_event_revision" ON "round_events" USING btree ("operation_id","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "round_operation_key" ON "round_operations" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
ALTER TABLE round_operations ADD CONSTRAINT operation_identity UNIQUE(id,organization_id,round_id);
ALTER TABLE round_effects ADD CONSTRAINT effect_identity UNIQUE(operation_id,effect_key);
ALTER TABLE round_effects ADD CONSTRAINT effect_operation_owner FOREIGN KEY(operation_id,organization_id,round_id) REFERENCES round_operations(id,organization_id,round_id);
ALTER TABLE round_events ADD CONSTRAINT event_operation_owner FOREIGN KEY(operation_id,organization_id,round_id) REFERENCES round_operations(id,organization_id,round_id);
ALTER TABLE exposure_events ADD CONSTRAINT exposure_operation_owner FOREIGN KEY(operation_id,organization_id,round_id) REFERENCES round_operations(id,organization_id,round_id);
ALTER TABLE exposure_events ADD CONSTRAINT exposure_effect FOREIGN KEY(operation_id,effect_key) REFERENCES round_effects(operation_id,effect_key);
ALTER TABLE exposure_events ADD CONSTRAINT exposure_model_owner FOREIGN KEY(round_id,model_id) REFERENCES training_rounds(id,model_id);
ALTER TABLE round_operations ADD CONSTRAINT operation_state CHECK(stage IN ('admitted','executing','proving','verifying','evaluating','publishing','recovering','accepted','failed') AND revision>0 AND input_hash ~ '^[0-9a-f]{64}$' AND context_hash ~ '^[0-9a-f]{64}$' AND http_status IN (200,202,400,403,404,409,422,503));
ALTER TABLE round_effects ADD CONSTRAINT effect_state CHECK(kind IN ('prepare','verify','evaluate','publish') AND state IN ('pending','inflight','completed','uncertain') AND attempts>=0 AND ((state='inflight' AND lease_token IS NOT NULL AND lease_until IS NOT NULL) OR (state<>'inflight' AND lease_token IS NULL AND lease_until IS NULL)));
ALTER TABLE exposure_events ADD CONSTRAINT exposure_state CHECK(state IN ('possible','confirmed') AND mode IN ('simulation','conservative_policy_reservation') AND epsilon>0 AND epsilon<'Infinity'::float8);
CREATE TRIGGER immutable_round_event BEFORE UPDATE OR DELETE ON round_events FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
CREATE TRIGGER immutable_exposure BEFORE UPDATE OR DELETE ON exposure_events FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
CREATE FUNCTION gefi_operation_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM training_rounds r JOIN models m ON m.id=r.model_id WHERE r.id=NEW.round_id AND m.organization_id=NEW.organization_id) THEN RAISE EXCEPTION 'operation outside tenant' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER operation_owner BEFORE INSERT OR UPDATE ON round_operations FOR EACH ROW EXECUTE FUNCTION gefi_operation_owner();
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['round_operations','round_effects','round_events','exposure_events'] LOOP
 EXECUTE format('CREATE TRIGGER tenant_write_scope BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_check_write_scope()',t);
 END LOOP;
END $$;
CREATE FUNCTION gefi_operation_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.stage IN ('accepted','failed') OR NEW.revision<=OLD.revision OR OLD.input_hash<>NEW.input_hash OR OLD.context_hash<>NEW.context_hash OR OLD.idempotency_key<>NEW.idempotency_key OR OLD.round_id<>NEW.round_id OR OLD.organization_id<>NEW.organization_id THEN RAISE EXCEPTION 'operation history/CAS violation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER operation_history BEFORE UPDATE ON round_operations FOR EACH ROW EXECUTE FUNCTION gefi_operation_history();
CREATE FUNCTION gefi_effect_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.state='completed' OR OLD.input IS DISTINCT FROM NEW.input OR OLD.effect_key<>NEW.effect_key OR OLD.operation_id<>NEW.operation_id OR OLD.kind<>NEW.kind OR OLD.round_id<>NEW.round_id OR OLD.organization_id<>NEW.organization_id OR NEW.attempts<OLD.attempts THEN RAISE EXCEPTION 'effect history violation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER effect_history BEFORE UPDATE ON round_effects FOR EACH ROW EXECUTE FUNCTION gefi_effect_history();
CREATE FUNCTION gefi_acceptance_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r training_rounds; proof proof_artifacts; amount float8; ledger float8;
BEGIN
 IF NEW.stage='accepted' THEN
 SELECT * INTO r FROM training_rounds WHERE id=NEW.round_id;
 SELECT * INTO proof FROM proof_artifacts WHERE round_id=NEW.round_id AND kind='aggregation';
 IF r.status<>'completed' OR proof.id IS NULL OR NOT proof.verified OR NEW.result IS NULL
 OR (SELECT count(*) FROM round_effects WHERE operation_id=NEW.id AND state='completed')<>4
 OR NOT EXISTS(SELECT 1 FROM round_effects WHERE operation_id=NEW.id AND kind='verify' AND output->'verified'='true'::jsonb)
 OR NOT EXISTS(SELECT 1 FROM round_effects WHERE operation_id=NEW.id AND kind='evaluate' AND output->'passed'='true'::jsonb)
 OR NOT EXISTS(SELECT 1 FROM round_effects WHERE operation_id=NEW.id AND kind='publish' AND output->'published'='true'::jsonb)
 OR NOT EXISTS(SELECT 1 FROM exposure_events WHERE operation_id=NEW.id) THEN RAISE EXCEPTION 'incomplete accepted operation' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER acceptance_consistency AFTER INSERT OR UPDATE ON round_operations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gefi_acceptance_consistency();
CREATE FUNCTION gefi_exposure_charge() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM budget_reservations WHERE round_id=NEW.round_id AND model_id=NEW.model_id AND status='spent' AND abs(epsilon-NEW.epsilon)<1e-10) THEN RAISE EXCEPTION 'unrecorded exposure charge' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER exposure_charge AFTER INSERT ON exposure_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gefi_exposure_charge();
