-- #1542: model definitions as an append-only line of versions, and the reviews that approve them. A version names the
-- one it replaces, so two people saving from the same version cannot both succeed.
CREATE TABLE "domain_model_definition_versions" (
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"definition_id" text NOT NULL CHECK ("definition_id" ~ '^[A-Za-z0-9_-]{1,128}$'),
	"version" integer NOT NULL,
	"parent_version" integer,
	"derived_from" integer,
	"body" text NOT NULL CHECK (octet_length("body") <= 262144),
	"body_sha256" text NOT NULL CHECK ("body_sha256" ~ '^[a-f0-9]{64}$'),
	-- The digest without names and notes. An approval covers this, so relabelling keeps it and nothing else does.
	"material_sha256" text NOT NULL CHECK ("material_sha256" ~ '^[a-f0-9]{64}$'),
	"change_reason" text NOT NULL CHECK (char_length("change_reason") BETWEEN 1 AND 1000),
	"editor_id" uuid NOT NULL REFERENCES "public"."users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domain_model_definition_versions_pk" PRIMARY KEY ("organization_id","project_id","definition_id","version"),
	CONSTRAINT "domain_model_definition_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "public"."domain_projects"("organization_id","id"),
	CONSTRAINT "domain_model_definition_parent" FOREIGN KEY ("organization_id","project_id","definition_id","parent_version") REFERENCES "public"."domain_model_definition_versions"("organization_id","project_id","definition_id","version"),
	CONSTRAINT "domain_model_definition_origin" FOREIGN KEY ("organization_id","project_id","definition_id","derived_from") REFERENCES "public"."domain_model_definition_versions"("organization_id","project_id","definition_id","version"),
	CONSTRAINT "domain_model_definition_line" CHECK (("version" = 1 AND "parent_version" IS NULL AND "derived_from" IS NULL)
		OR ("version" > 1 AND "parent_version" IS NOT NULL AND "parent_version" = "version" - 1 AND "derived_from" IS NOT NULL AND "derived_from" < "version"))
);
--> statement-breakpoint
CREATE TABLE "domain_model_definition_reviews" (
	"seq" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"definition_id" text NOT NULL,
	"version" integer NOT NULL,
	"decision" text NOT NULL CHECK ("decision" IN ('approved', 'rejected', 'withdrawn')),
	"reason" text NOT NULL CHECK (char_length("reason") BETWEEN 1 AND 1000),
	"reviewer_id" uuid NOT NULL REFERENCES "public"."users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domain_model_definition_review_version" FOREIGN KEY ("organization_id","project_id","definition_id","version") REFERENCES "public"."domain_model_definition_versions"("organization_id","project_id","definition_id","version")
);
--> statement-breakpoint
CREATE FUNCTION gefi_model_definition_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'model definition history is append-only' USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
CREATE TRIGGER gefi_model_definition_versions_append_only BEFORE UPDATE OR DELETE ON "domain_model_definition_versions" FOR EACH ROW EXECUTE FUNCTION gefi_model_definition_append_only();--> statement-breakpoint
CREATE TRIGGER gefi_model_definition_reviews_append_only BEFORE UPDATE OR DELETE ON "domain_model_definition_reviews" FOR EACH ROW EXECUTE FUNCTION gefi_model_definition_append_only();--> statement-breakpoint
-- Nobody approves content they wrote, under whichever version number it was saved.
CREATE FUNCTION gefi_model_definition_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.decision = 'approved' AND EXISTS (
      SELECT 1 FROM domain_model_definition_versions v JOIN domain_model_definition_versions w
        ON (w.organization_id, w.project_id, w.definition_id, w.material_sha256) = (v.organization_id, v.project_id, v.definition_id, v.material_sha256)
      WHERE (v.organization_id, v.project_id, v.definition_id, v.version) = (NEW.organization_id, NEW.project_id, NEW.definition_id, NEW.version)
        AND w.editor_id = NEW.reviewer_id) THEN
    RAISE EXCEPTION 'model definition needs an independent reviewer' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER gefi_model_definition_review_guard BEFORE INSERT ON "domain_model_definition_reviews" FOR EACH ROW EXECUTE FUNCTION gefi_model_definition_review_guard();--> statement-breakpoint
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['domain_model_definition_versions','domain_model_definition_reviews'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY gefi_tenant_isolation ON %I USING (organization_id = nullif(current_setting(''gefi.organization_id'', true), '''')::uuid) WITH CHECK (organization_id = nullif(current_setting(''gefi.organization_id'', true), '''')::uuid)', t);
 END LOOP;
END $$;
