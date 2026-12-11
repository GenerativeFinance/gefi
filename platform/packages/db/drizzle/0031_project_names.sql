-- #82: a project's display name is an append-only, revisioned history. Renaming never rewrites the project
-- id, its grants or any run, manifest, receipt or evidence row; those stay bound to the immutable project id.
CREATE TABLE "domain_project_names" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"revision" integer NOT NULL,
	"name" text NOT NULL,
	"actor_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domain_project_name_revision" UNIQUE("organization_id","project_id","revision"),
	CONSTRAINT "domain_project_name_revision_positive" CHECK ("revision" >= 1),
	CONSTRAINT "domain_project_name_text" CHECK (char_length("name") BETWEEN 1 AND 120 AND "name" = btrim("name") AND "name" !~ '[[:cntrl:]]')
);
--> statement-breakpoint
ALTER TABLE "domain_project_names" ADD CONSTRAINT "domain_project_name_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "public"."domain_projects"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_project_names" ADD CONSTRAINT "domain_project_names_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE FUNCTION gefi_project_name_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE latest integer;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'project name history is append-only' USING ERRCODE = '23514';
  END IF;
  SELECT coalesce(max(revision), 0) INTO latest FROM domain_project_names
    WHERE organization_id = NEW.organization_id AND project_id = NEW.project_id;
  IF NEW.revision <> latest + 1 THEN
    RAISE EXCEPTION 'project name revision must follow the latest revision' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER gefi_project_name_history BEFORE INSERT OR UPDATE OR DELETE ON domain_project_names
  FOR EACH ROW EXECUTE FUNCTION gefi_project_name_history();
