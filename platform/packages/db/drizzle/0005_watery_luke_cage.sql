CREATE TABLE "artifacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"model_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"model_version" integer NOT NULL,
	"content" text NOT NULL,
	"sha256" text NOT NULL,
	"media_type" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tool_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"model_id" uuid,
	"tool" text NOT NULL,
	"args" jsonb NOT NULL,
	"input_hash" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"state" text NOT NULL,
	"proposed_by" text NOT NULL,
	"reviewed_by" text,
	"reason" text,
	"source" text,
	"expected_version" integer,
	"result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "artifacts" ADD CONSTRAINT "artifacts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artifacts" ADD CONSTRAINT "artifacts_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tool_changes" ADD CONSTRAINT "tool_changes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tool_changes" ADD CONSTRAINT "tool_changes_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "artifact_content_identity" ON "artifacts" USING btree ("organization_id","model_id","kind","sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "tool_change_idempotency" ON "tool_changes" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX assumption_current_key ON assumptions(model_id,scenario_id,key);
ALTER TABLE models ADD CONSTRAINT model_tenant_identity UNIQUE(id,organization_id);
ALTER TABLE artifacts ADD CONSTRAINT artifact_model_owner FOREIGN KEY(model_id,organization_id) REFERENCES models(id,organization_id);
ALTER TABLE tool_changes ADD CONSTRAINT change_model_owner FOREIGN KEY(model_id,organization_id) REFERENCES models(id,organization_id);
ALTER TABLE artifacts ADD CONSTRAINT artifact_bytes_digest CHECK("sha256"=encode(sha256(convert_to(content,'UTF8')),'hex') AND octet_length(content)<=4194304 AND model_version>0 AND media_type='application/json' AND kind IN ('export','version_snapshot'));
ALTER TABLE tool_changes ADD CONSTRAINT change_state CHECK(state IN ('proposed','approved','applied','cancelled') AND tool IN ('create_model','add_assumption') AND input_hash ~ '^[0-9a-f]{64}$' AND (expected_version IS NULL OR expected_version>0) AND (state NOT IN ('approved','applied') OR (reviewed_by IS NOT NULL AND reviewed_by<>proposed_by)));
CREATE TRIGGER immutable_artifact BEFORE UPDATE OR DELETE ON artifacts FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
CREATE FUNCTION gefi_tool_scope() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE scoped text;
BEGIN
 scoped:=current_setting('gefi.organization_id',true);
 IF scoped IS NOT NULL AND scoped<>'' AND NEW.organization_id<>scoped::uuid THEN RAISE EXCEPTION 'tool write outside tenant' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tool_scope BEFORE INSERT OR UPDATE ON tool_changes FOR EACH ROW EXECUTE FUNCTION gefi_tool_scope();
CREATE TRIGGER artifact_scope BEFORE INSERT OR UPDATE ON artifacts FOR EACH ROW EXECUTE FUNCTION gefi_tool_scope();
CREATE FUNCTION gefi_change_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.state IN ('applied','cancelled') OR OLD.args IS DISTINCT FROM NEW.args OR OLD.input_hash<>NEW.input_hash OR OLD.idempotency_key<>NEW.idempotency_key OR OLD.proposed_by<>NEW.proposed_by OR OLD.organization_id<>NEW.organization_id OR OLD.tool<>NEW.tool OR OLD.expected_version IS DISTINCT FROM NEW.expected_version OR OLD.source IS DISTINCT FROM NEW.source OR OLD.created_at<>NEW.created_at THEN
 RAISE EXCEPTION 'tool proposal/evidence is immutable' USING ERRCODE='23514'; END IF;
 IF OLD.reviewed_by IS NOT NULL AND (OLD.reviewed_by IS DISTINCT FROM NEW.reviewed_by OR OLD.reason IS DISTINCT FROM NEW.reason) THEN RAISE EXCEPTION 'review decision is immutable' USING ERRCODE='23514'; END IF;
 IF NOT ((OLD.state='proposed' AND NEW.state IN ('approved','cancelled')) OR (OLD.state='approved' AND NEW.state IN ('applied','cancelled'))) THEN RAISE EXCEPTION 'invalid tool transition' USING ERRCODE='23514'; END IF;
 IF OLD.model_id IS DISTINCT FROM NEW.model_id AND NOT(OLD.tool='create_model' AND OLD.model_id IS NULL AND NEW.state='applied') THEN RAISE EXCEPTION 'tool target is immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER change_history BEFORE UPDATE ON tool_changes FOR EACH ROW EXECUTE FUNCTION gefi_change_history();
