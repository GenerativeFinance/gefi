-- #1557: who may export which audit events, and what each export froze. One append-only history per organization. No exported row
-- is stored: a page is computed again from the audit chain and must match the frozen manifest.
CREATE TABLE "domain_audit_export_records" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"sequence" integer NOT NULL,
	"kind" text NOT NULL,
	"subject_id" text NOT NULL,
	"actor_id" uuid NOT NULL REFERENCES "users"("id"),
	"record" jsonb NOT NULL,
	"record_digest" text NOT NULL,
	"previous_digest" text,
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_audit_export_record_sequence" UNIQUE("organization_id","sequence"),
	CONSTRAINT "domain_audit_export_record_idempotency" UNIQUE("organization_id","actor_id","idempotency_key"),
	CONSTRAINT "domain_audit_export_record_shape" CHECK (
		"sequence" > 0 AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$' AND char_length("subject_id") BETWEEN 1 AND 200
		AND "record_digest" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$'
		AND ("previous_digest" IS NULL) = ("sequence" = 1) AND ("previous_digest" IS NULL OR "previous_digest" ~ '^[0-9a-f]{64}$')
		AND "kind" IN ('granted','revoked','protected','released','exported') AND jsonb_typeof("record") = 'object')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "domain_audit_export_record_once" ON "domain_audit_export_records"("organization_id","kind","subject_id")
	WHERE "kind" IN ('granted','revoked','exported');
--> statement-breakpoint
CREATE FUNCTION gefi_audit_export_record_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous domain_audit_export_records;
  latest domain_audit_export_records;
  granted domain_audit_export_records;
  administers boolean := EXISTS (SELECT 1 FROM memberships m WHERE m.organization_id = NEW.organization_id AND m.user_id = NEW.actor_id
    AND m.removed_at IS NULL AND m.role IN ('owner','admin'));
BEGIN
  SELECT * INTO previous FROM domain_audit_export_records WHERE organization_id = NEW.organization_id ORDER BY sequence DESC LIMIT 1;
  IF NEW.sequence <> coalesce(previous.sequence, 0) + 1 OR NEW.previous_digest IS DISTINCT FROM previous.record_digest THEN
    RAISE EXCEPTION 'audit export history is sequential' USING ERRCODE = '23505';
  END IF;
  IF NEW.kind <> 'exported' AND NOT administers THEN
    RAISE EXCEPTION 'only an owner or admin decides who exports audit events' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'granted' AND NEW.record->>'auditorId' = NEW.actor_id::text THEN
    RAISE EXCEPTION 'nobody grants themselves an audit export' USING ERRCODE = '23514';
  ELSIF NEW.kind = 'revoked' THEN
    IF NOT EXISTS (SELECT 1 FROM domain_audit_export_records r WHERE r.organization_id = NEW.organization_id AND r.kind = 'granted' AND r.subject_id = NEW.subject_id) THEN
      RAISE EXCEPTION 'a revocation names a grant' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.kind IN ('protected','released') THEN
    SELECT * INTO latest FROM domain_audit_export_records WHERE organization_id = NEW.organization_id AND kind IN ('protected','released')
      AND subject_id = NEW.subject_id ORDER BY sequence DESC LIMIT 1;
    IF coalesce(latest.kind, 'released') = NEW.kind THEN RAISE EXCEPTION 'a record is protected or released once at a time' USING ERRCODE = '23514'; END IF;
  ELSIF NEW.kind = 'exported' THEN
    SELECT * INTO granted FROM domain_audit_export_records WHERE organization_id = NEW.organization_id AND kind = 'granted' AND subject_id = NEW.record->>'grantId';
    IF granted.id IS NULL OR granted.record->>'auditorId' <> NEW.actor_id::text
      OR NEW.created_at < (granted.record->>'from')::timestamptz OR NEW.created_at >= (granted.record->>'until')::timestamptz
      OR EXISTS (SELECT 1 FROM domain_audit_export_records r WHERE r.organization_id = NEW.organization_id AND r.kind = 'revoked' AND r.subject_id = granted.subject_id) THEN
      RAISE EXCEPTION 'an export needs a current grant to the person who makes it' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_audit_export_record_rules BEFORE INSERT ON domain_audit_export_records
  FOR EACH ROW EXECUTE FUNCTION gefi_audit_export_record_rules();
--> statement-breakpoint
CREATE FUNCTION gefi_audit_export_record_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit export history is append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_audit_export_record_history BEFORE UPDATE OR DELETE ON domain_audit_export_records
  FOR EACH ROW EXECUTE FUNCTION gefi_audit_export_record_history();
--> statement-breakpoint
ALTER TABLE domain_audit_export_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_audit_export_records FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_audit_export_records
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
