CREATE TABLE "domain_model_versions" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"definition_id" text NOT NULL,
	"version_tag" text NOT NULL,
	"body" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domain_model_versions_organization_id_id_pk" PRIMARY KEY("organization_id","id"),
	CONSTRAINT "domain_model_version_label" UNIQUE("organization_id","project_id","definition_id","version_tag")
);
--> statement-breakpoint
ALTER TABLE "domain_model_versions" ADD CONSTRAINT "domain_model_versions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE domain_model_versions ADD CONSTRAINT domain_model_version_payload CHECK ((
  id = project_id || ':' || (body->>'id')
  AND definition_id = body->>'definitionId'
  AND version_tag = body->>'version'
) IS TRUE);
--> statement-breakpoint
CREATE TRIGGER domain_model_version_owner BEFORE INSERT ON domain_model_versions
  FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
CREATE TRIGGER domain_model_version_history BEFORE UPDATE OR DELETE ON domain_model_versions
  FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
