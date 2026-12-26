-- #1518: a leaving organisation takes on no new work after a recorded cutoff. Every writer of an organisation holds the same
-- advisory lock as the freeze, so each piece of work is either committed before the cutoff or refused.
ALTER TABLE "organizations" ADD COLUMN "frozen_at" timestamp with time zone;
--> statement-breakpoint
CREATE FUNCTION gefi_organization_freeze_operator_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- The application role is subject to row-level security. A freeze is set and lifted by an operator, never by a request.
  IF row_security_active('public.organizations') THEN RAISE EXCEPTION 'organization_freeze_operator_only' USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER gefi_organization_freeze_operator_only BEFORE UPDATE ON "organizations" FOR EACH ROW
  WHEN (OLD.frozen_at IS DISTINCT FROM NEW.frozen_at) EXECUTE FUNCTION gefi_organization_freeze_operator_only();
--> statement-breakpoint
CREATE FUNCTION gefi_refuse_new_work() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE frozen boolean;
BEGIN
  IF TG_TABLE_NAME = 'training_rounds' THEN
    SELECT o.frozen_at IS NOT NULL INTO frozen FROM public.models m JOIN public.organizations o ON o.id = m.organization_id WHERE m.id = NEW.model_id;
  ELSE
    SELECT o.frozen_at IS NOT NULL INTO frozen FROM public.organizations o WHERE o.id = NEW.organization_id;
  END IF;
  IF frozen THEN RAISE EXCEPTION 'organization_frozen' USING ERRCODE = 'GF001'; END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
-- What starts work or gives access. Finishing, cancelling, revoking and recording a payment stay possible. AFTER INSERT, so that
-- an update written as INSERT ... ON CONFLICT is judged as an update.
DO $$ DECLARE name text; BEGIN
  FOREACH name IN ARRAY ARRAY['billing_operations', 'domain_dataset_provider_grants', 'domain_dataset_snapshots', 'domain_jobs', 'domain_project_grants',
    'domain_projects', 'domain_run_manifests', 'memberships', 'models', 'organization_invitations', 'tool_changes', 'training_rounds'] LOOP
    EXECUTE format('CREATE TRIGGER gefi_refuse_new_work AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION gefi_refuse_new_work()', name);
  END LOOP;
END $$;
--> statement-breakpoint
-- Access that ended keeps its row, and an update can give it back or widen it.
CREATE TRIGGER gefi_refuse_new_access AFTER UPDATE ON "memberships" FOR EACH ROW
  WHEN (NEW.removed_at IS NULL AND (OLD.removed_at IS NOT NULL OR NEW.role IS DISTINCT FROM OLD.role)) EXECUTE FUNCTION gefi_refuse_new_work();
--> statement-breakpoint
CREATE TRIGGER gefi_refuse_new_access AFTER UPDATE ON "domain_project_grants" FOR EACH ROW
  WHEN (NEW.revoked_at IS NULL AND (OLD.revoked_at IS NOT NULL OR NOT NEW.permissions <@ OLD.permissions
    OR coalesce(NEW.expires_at, 'infinity') > coalesce(OLD.expires_at, 'infinity'))) EXECUTE FUNCTION gefi_refuse_new_work();
--> statement-breakpoint
CREATE TRIGGER gefi_refuse_new_access AFTER UPDATE ON "domain_dataset_provider_grants" FOR EACH ROW
  WHEN (NEW.revoked_at IS NULL AND (OLD.revoked_at IS NOT NULL OR coalesce(NEW.expires_at, 'infinity') > coalesce(OLD.expires_at, 'infinity')))
  EXECUTE FUNCTION gefi_refuse_new_work();
--> statement-breakpoint
CREATE TRIGGER gefi_refuse_new_access AFTER UPDATE ON "domain_projects" FOR EACH ROW
  WHEN (NEW.archived_at IS NULL AND OLD.archived_at IS NOT NULL) EXECUTE FUNCTION gefi_refuse_new_work();
