ALTER TABLE "models" ADD COLUMN "project_id" text;--> statement-breakpoint
ALTER TABLE "models" ADD CONSTRAINT "model_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "public"."domain_projects"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- A financial model's owning project is authority: once set it cannot move to another project.
CREATE FUNCTION gefi_model_project_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.project_id IS NOT NULL AND NEW.project_id IS DISTINCT FROM OLD.project_id THEN
    RAISE EXCEPTION 'model project is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER model_project_fixed BEFORE UPDATE ON models FOR EACH ROW EXECUTE FUNCTION gefi_model_project_fixed();
