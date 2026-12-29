-- #1536, #1537: which accepted files a cash model may calculate with. One person asks and a second one decides; either may end it.
-- One append-only history per change. The permission itself stays in domain_cash_policies, so every existing check applies to it.
CREATE TABLE "domain_cash_data_changes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"change_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"actor_id" uuid NOT NULL REFERENCES "users"("id"),
	"record" jsonb NOT NULL,
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_cash_data_change_once" UNIQUE("organization_id","change_id","kind"),
	CONSTRAINT "domain_cash_data_change_idempotency" UNIQUE("organization_id","actor_id","idempotency_key"),
	CONSTRAINT "domain_cash_data_change_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "domain_projects"("organization_id","id"),
	CONSTRAINT "domain_cash_data_change_shape" CHECK (
		"kind" IN ('requested','approved','declined','ended') AND jsonb_typeof("record") = 'object'
		AND coalesce(char_length("record"->>'reason'), 0) BETWEEN 1 AND 500 AND "input_hash" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "domain_cash_data_change_decision" ON "domain_cash_data_changes"("organization_id","change_id")
	WHERE "kind" IN ('approved','declined');
--> statement-breakpoint
CREATE FUNCTION gefi_cash_data_change_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  request domain_cash_data_changes;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.organization_id = NEW.organization_id
    AND m.user_id = NEW.actor_id AND m.removed_at IS NULL AND u.disabled_at IS NULL)
    OR NOT EXISTS (SELECT 1 FROM domain_project_grants g WHERE g.organization_id = NEW.organization_id AND g.project_id = NEW.project_id
      AND g.user_id = NEW.actor_id AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at > NEW.created_at)
      AND g.permissions @> ARRAY['datasets:read'] AND CASE NEW.kind WHEN 'requested' THEN g.permissions @> ARRAY['models:write']
        WHEN 'ended' THEN g.permissions && ARRAY['models:write','results:review'] ELSE g.permissions @> ARRAY['results:review'] END) THEN
    RAISE EXCEPTION 'this person may not take this step on the data of a cash model' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO request FROM domain_cash_data_changes WHERE organization_id = NEW.organization_id AND change_id = NEW.change_id AND kind = 'requested';
  IF NEW.kind IN ('approved','declined') THEN
    IF request.id IS NULL OR request.project_id <> NEW.project_id THEN
      RAISE EXCEPTION 'a decision answers a request' USING ERRCODE = '23514';
    END IF;
    IF request.actor_id = NEW.actor_id THEN
      RAISE EXCEPTION 'nobody decides their own request' USING ERRCODE = '23514';
    END IF;
    IF NEW.created_at >= request.created_at + interval '7 days' THEN
      RAISE EXCEPTION 'the request has lapsed' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.kind = 'ended' AND request.id IS NOT NULL THEN
    RAISE EXCEPTION 'ending a permission is a change of its own' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_cash_data_change_rules BEFORE INSERT ON domain_cash_data_changes
  FOR EACH ROW EXECUTE FUNCTION gefi_cash_data_change_rules();
--> statement-breakpoint
CREATE FUNCTION gefi_cash_data_change_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'the history of cash data changes is append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_cash_data_change_history BEFORE UPDATE OR DELETE ON domain_cash_data_changes
  FOR EACH ROW EXECUTE FUNCTION gefi_cash_data_change_history();
--> statement-breakpoint
ALTER TABLE domain_cash_data_changes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_cash_data_changes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_cash_data_changes
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
--> statement-breakpoint
-- #1518: after an organization's cutoff (migration 0079), a record that starts work, shares something or gives access is refused.
CREATE TRIGGER gefi_refuse_new_work AFTER INSERT ON "domain_cash_data_changes" FOR EACH ROW
  WHEN (NEW.kind IN ('requested', 'approved')) EXECUTE FUNCTION gefi_refuse_new_work();
