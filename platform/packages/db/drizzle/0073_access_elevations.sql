-- #1517: temporary access to a project that one person cannot take alone. One append-only history per request. The access itself
-- is an ordinary project grant with an expiry, so every existing check applies to it.
CREATE TABLE "domain_access_elevations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"elevation_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"project_id" text NOT NULL,
	"actor_id" uuid NOT NULL REFERENCES "users"("id"),
	"record" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_access_elevation_once" UNIQUE("organization_id","elevation_id","kind"),
	CONSTRAINT "domain_access_elevation_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "domain_projects"("organization_id","id"),
	CONSTRAINT "domain_access_elevation_shape" CHECK (
		"kind" IN ('requested','approved','declined','ended') AND jsonb_typeof("record") = 'object')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "domain_access_elevation_decision" ON "domain_access_elevations"("organization_id","elevation_id")
	WHERE "kind" IN ('approved','declined');
--> statement-breakpoint
CREATE FUNCTION gefi_access_elevation_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  request domain_access_elevations;
  approval domain_access_elevations;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.organization_id = NEW.organization_id
    AND m.user_id = NEW.actor_id AND m.removed_at IS NULL AND m.role IN ('owner','admin') AND u.disabled_at IS NULL) THEN
    RAISE EXCEPTION 'only an owner or admin takes part in an elevation' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'requested' THEN
    IF coalesce(char_length(NEW.record->>'reason'), 0) < 10 OR coalesce((NEW.record->>'hours')::integer, 0) NOT BETWEEN 1 AND 24 THEN
      RAISE EXCEPTION 'an elevation needs a reason and a limit of 24 hours' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  SELECT * INTO request FROM domain_access_elevations WHERE organization_id = NEW.organization_id AND elevation_id = NEW.elevation_id AND kind = 'requested';
  IF request.id IS NULL OR request.project_id <> NEW.project_id THEN
    RAISE EXCEPTION 'an elevation begins with a request' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'approved' THEN
    IF request.actor_id = NEW.actor_id THEN
      RAISE EXCEPTION 'nobody approves their own elevation' USING ERRCODE = '23514';
    END IF;
    IF NEW.created_at >= request.created_at + interval '24 hours' THEN
      RAISE EXCEPTION 'the elevation request has lapsed' USING ERRCODE = '23514';
    END IF;
    IF NEW.record->>'expiresAt' IS NULL OR (NEW.record->>'expiresAt')::timestamptz > NEW.created_at + make_interval(hours => (request.record->>'hours')::integer) THEN
      RAISE EXCEPTION 'an elevation ends within the hours that were asked for' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.kind = 'ended' THEN
    SELECT * INTO approval FROM domain_access_elevations WHERE organization_id = NEW.organization_id AND elevation_id = NEW.elevation_id AND kind = 'approved';
    IF approval.id IS NULL THEN RAISE EXCEPTION 'only an approved elevation can be ended' USING ERRCODE = '23514'; END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_access_elevation_rules BEFORE INSERT ON domain_access_elevations
  FOR EACH ROW EXECUTE FUNCTION gefi_access_elevation_rules();
--> statement-breakpoint
CREATE FUNCTION gefi_access_elevation_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'elevation history is append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_access_elevation_history BEFORE UPDATE OR DELETE ON domain_access_elevations
  FOR EACH ROW EXECUTE FUNCTION gefi_access_elevation_history();
--> statement-breakpoint
ALTER TABLE domain_access_elevations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_access_elevations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_access_elevations
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
