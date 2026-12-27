-- #1517: what one change of a person's access ended, as it was shown before the change and confirmed by the person who made it.
CREATE TABLE "domain_access_change_receipts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"user_id" uuid NOT NULL REFERENCES "users"("id"),
	"kind" text NOT NULL,
	"actor_id" uuid NOT NULL REFERENCES "users"("id"),
	"plan" jsonb NOT NULL,
	"plan_sha256" text NOT NULL,
	"sessions_ended" integer NOT NULL,
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_access_change_idempotency" UNIQUE("organization_id","actor_id","idempotency_key"),
	CONSTRAINT "domain_access_change_shape" CHECK (
		"kind" IN ('role','removal','grant_revocation') AND jsonb_typeof("plan") = 'object' AND "sessions_ended" >= 0
		AND "plan_sha256" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$' AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$')
);
--> statement-breakpoint
CREATE FUNCTION gefi_access_change_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- People may end their own access. Their membership has changed by the time this row is written.
  IF NOT EXISTS (SELECT 1 FROM memberships m WHERE m.organization_id = NEW.organization_id AND m.user_id = NEW.actor_id
    AND (m.role IN ('owner','admin') OR NEW.actor_id = NEW.user_id)) THEN
    RAISE EXCEPTION 'only an owner or admin changes access' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM memberships m WHERE m.organization_id = NEW.organization_id AND m.user_id = NEW.user_id
    AND (NEW.kind <> 'removal' OR m.removed_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'a receipt describes a change that was made' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_access_change_rules BEFORE INSERT ON domain_access_change_receipts
  FOR EACH ROW EXECUTE FUNCTION gefi_access_change_rules();
--> statement-breakpoint
CREATE FUNCTION gefi_access_change_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'access change receipts are append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_access_change_history BEFORE UPDATE OR DELETE ON domain_access_change_receipts
  FOR EACH ROW EXECUTE FUNCTION gefi_access_change_history();
--> statement-breakpoint
ALTER TABLE domain_access_change_receipts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_access_change_receipts FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_access_change_receipts
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
