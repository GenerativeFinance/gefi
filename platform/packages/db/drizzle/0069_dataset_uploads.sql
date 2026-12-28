-- #1536: files wait in quarantine until a second person admits them. One append-only history per upload, and the file
-- bytes beside it. The triggers repeat the rules a direct writer could skip.
CREATE TABLE "domain_dataset_upload_records" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"upload_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"kind" text NOT NULL,
	"outcome" text,
	"actor_id" uuid NOT NULL REFERENCES "users"("id"),
	"record" jsonb,
	"record_digest" text NOT NULL,
	"previous_digest" text,
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_dataset_upload_record_sequence" UNIQUE("organization_id","upload_id","sequence"),
	CONSTRAINT "domain_dataset_upload_record_idempotency" UNIQUE("organization_id","actor_id","idempotency_key"),
	CONSTRAINT "domain_dataset_upload_record_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "domain_projects"("organization_id","id"),
	CONSTRAINT "domain_dataset_upload_record_shape" CHECK (
		"sequence" > 0 AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$'
		AND "record_digest" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$'
		AND ("previous_digest" IS NULL) = ("sequence" = 1) AND ("previous_digest" IS NULL OR "previous_digest" ~ '^[0-9a-f]{64}$')
		AND "kind" IN ('grant','part','completed','checked','reviewed','withdrawn','expired')
		AND ("kind" = 'grant') = ("sequence" = 1)
		AND ("kind" IN ('checked','reviewed')) = ("outcome" IS NOT NULL)
		AND ("kind" <> 'checked' OR "outcome" IN ('reconciled','exceptions','refused'))
		AND ("kind" <> 'reviewed' OR "outcome" IN ('admitted','rejected'))
		AND ("record" IS NULL OR jsonb_typeof("record") = 'object'))
);
--> statement-breakpoint
CREATE FUNCTION gefi_dataset_upload_record_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous domain_dataset_upload_records;
  opened domain_dataset_upload_records;
  allowed boolean;
BEGIN
  IF NEW.record IS NULL THEN RAISE EXCEPTION 'an upload record starts with its content' USING ERRCODE = '23514'; END IF;
  SELECT * INTO previous FROM domain_dataset_upload_records
    WHERE organization_id = NEW.organization_id AND upload_id = NEW.upload_id ORDER BY sequence DESC LIMIT 1;
  IF NEW.sequence <> coalesce(previous.sequence, 0) + 1 OR NEW.previous_digest IS DISTINCT FROM previous.record_digest THEN
    RAISE EXCEPTION 'upload history is sequential' USING ERRCODE = '23505';
  END IF;
  IF NEW.kind = 'grant' THEN RETURN NEW; END IF;
  SELECT * INTO opened FROM domain_dataset_upload_records
    WHERE organization_id = NEW.organization_id AND upload_id = NEW.upload_id AND sequence = 1;
  IF opened.project_id <> NEW.project_id THEN RAISE EXCEPTION 'an upload stays in its project' USING ERRCODE = '23514'; END IF;
  allowed := CASE NEW.kind
      WHEN 'part' THEN previous.kind IN ('grant','part')
      WHEN 'completed' THEN previous.kind = 'part'
      WHEN 'checked' THEN previous.kind = 'completed'
      WHEN 'reviewed' THEN previous.kind = 'checked' AND (previous.outcome = 'reconciled' OR (previous.outcome = 'exceptions' AND NEW.outcome = 'rejected'))
      WHEN 'expired' THEN previous.kind IN ('grant','part')
      ELSE previous.kind NOT IN ('withdrawn','expired') END;
  IF allowed IS NOT TRUE THEN
    RAISE EXCEPTION 'an upload cannot go from % to %', previous.kind, NEW.kind USING ERRCODE = '23514';
  END IF;
  -- The grant names one person. Only they send the file, and they never review it.
  IF NEW.kind IN ('part','completed') AND NEW.actor_id <> opened.actor_id THEN
    RAISE EXCEPTION 'only the person named in the grant uploads' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'reviewed' AND NEW.actor_id = opened.actor_id THEN
    RAISE EXCEPTION 'an upload needs a second person to review it' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_dataset_upload_record_rules BEFORE INSERT ON domain_dataset_upload_records
  FOR EACH ROW EXECUTE FUNCTION gefi_dataset_upload_record_rules();
--> statement-breakpoint
CREATE TRIGGER domain_dataset_upload_record_owner BEFORE INSERT ON domain_dataset_upload_records
  FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
CREATE FUNCTION gefi_dataset_upload_record_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_user = 'gefi_operator' AND OLD.record IS NOT NULL AND NEW.record IS NULL
    AND to_jsonb(NEW) - 'record' = to_jsonb(OLD) - 'record' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'upload history is append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_dataset_upload_record_history BEFORE UPDATE OR DELETE ON domain_dataset_upload_records
  FOR EACH ROW EXECUTE FUNCTION gefi_dataset_upload_record_history();
--> statement-breakpoint
ALTER TABLE domain_dataset_upload_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_dataset_upload_records FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_dataset_upload_records
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
--> statement-breakpoint
CREATE TABLE "domain_dataset_upload_objects" (
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"upload_id" uuid NOT NULL,
	"name" text NOT NULL CHECK ("name" ~ '^(part-([1-9]|[1-5][0-9]|6[0-4])|rows)$'),
	"sha256" text NOT NULL,
	"bytes" bytea NOT NULL CHECK (octet_length("bytes") BETWEEN 1 AND 16777216),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domain_dataset_upload_objects_pk" PRIMARY KEY ("organization_id","upload_id","name"),
	CONSTRAINT "domain_dataset_upload_object_digest" CHECK ("sha256" = encode(sha256("bytes"), 'hex'))
);
--> statement-breakpoint
-- Checked when the transaction commits: bytes exist only with the record that names their digest, and they leave only
-- with the record that ends the upload.
CREATE FUNCTION gefi_dataset_upload_object_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target domain_dataset_upload_objects := coalesce(NEW, OLD);
  ended boolean := EXISTS (SELECT 1 FROM domain_dataset_upload_records r WHERE r.organization_id = target.organization_id
    AND r.upload_id = target.upload_id AND r.kind IN ('withdrawn','expired'));
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT ended THEN RAISE EXCEPTION 'upload bytes stay until the upload ends' USING ERRCODE = '23514'; END IF;
    RETURN NULL;
  END IF;
  IF ended OR NOT EXISTS (SELECT 1 FROM domain_dataset_upload_records r WHERE r.organization_id = target.organization_id AND r.upload_id = target.upload_id
      AND ((r.kind = 'part' AND target.name = 'part-' || (r.record->>'number') AND r.record->>'sha256' = target.sha256)
        OR (r.kind = 'checked' AND target.name = 'rows' AND r.record->>'rowsSha256' = target.sha256))) THEN
    RAISE EXCEPTION 'upload bytes need the record that names them' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER domain_dataset_upload_object_rules AFTER INSERT OR DELETE ON domain_dataset_upload_objects
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gefi_dataset_upload_object_rules();
--> statement-breakpoint
CREATE FUNCTION gefi_dataset_upload_object_write_once() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'upload bytes are written once' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_dataset_upload_object_write_once BEFORE UPDATE ON domain_dataset_upload_objects
  FOR EACH ROW EXECUTE FUNCTION gefi_dataset_upload_object_write_once();
--> statement-breakpoint
ALTER TABLE domain_dataset_upload_objects ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_dataset_upload_objects FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_dataset_upload_objects
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
