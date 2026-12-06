CREATE TABLE "domain_run_output_artifacts" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"artifact_id" text NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_run_output_artifacts_organization_id_id_pk" PRIMARY KEY("organization_id","id")
);
--> statement-breakpoint
ALTER TABLE "domain_run_output_artifacts" ADD CONSTRAINT "domain_output_artifact_receipt" FOREIGN KEY ("organization_id","id") REFERENCES "public"."domain_run_outputs"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE FUNCTION gefi_validate_run_output_artifact() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE identity jsonb;
DECLARE content_bytes bytea;
BEGIN
  SELECT receipt->'artifact' INTO identity FROM domain_run_outputs
    WHERE organization_id = NEW.organization_id AND project_id = NEW.project_id AND id = NEW.id;
  content_bytes := convert_to(NEW.content, 'UTF8');
  IF identity IS NULL OR (
      (identity->>'id') = NEW.artifact_id
      AND (identity->>'bytes') = octet_length(content_bytes)::text
      AND (identity->>'sha256') = encode(sha256(content_bytes), 'hex')
    ) IS NOT TRUE THEN
    RAISE EXCEPTION 'run output artifact does not match its scoped receipt' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_run_output_artifact_scope BEFORE INSERT ON domain_run_output_artifacts
  FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
CREATE TRIGGER domain_run_output_artifact_content BEFORE INSERT ON domain_run_output_artifacts
  FOR EACH ROW EXECUTE FUNCTION gefi_validate_run_output_artifact();
--> statement-breakpoint
CREATE TRIGGER domain_run_output_artifact_immutable BEFORE UPDATE OR DELETE ON domain_run_output_artifacts
  FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
