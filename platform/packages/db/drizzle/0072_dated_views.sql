-- #1538: what was known here at a cutoff. A row keeps the question, the exact admitted files and the digest of the answer.
CREATE TABLE "domain_dated_views" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"dataset_id" text NOT NULL,
	"purpose" text NOT NULL,
	"cutoff" timestamp with time zone NOT NULL,
	"view_sha256" text NOT NULL,
	"record_sha256" text NOT NULL,
	"record" jsonb,
	"actor_id" uuid NOT NULL REFERENCES "users"("id"),
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_dated_view_idempotency" UNIQUE("organization_id","actor_id","idempotency_key"),
	CONSTRAINT "domain_dated_view_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "domain_projects"("organization_id","id"),
	CONSTRAINT "domain_dated_view_shape" CHECK (
		"purpose" IN ('input','target') AND "cutoff" <= "created_at" AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$'
		AND "view_sha256" ~ '^[0-9a-f]{64}$' AND "record_sha256" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$'
		AND ("record" IS NULL OR coalesce("record"->'request'->>'datasetId' = "dataset_id" AND "record"->'request'->>'purpose' = "purpose"
			AND jsonb_typeof("record"->'files') = 'array', false)))
);
--> statement-breakpoint
CREATE FUNCTION gefi_dated_view_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.record IS NULL THEN RAISE EXCEPTION 'a dated view starts with its content' USING ERRCODE = '23514'; END IF;
  IF (NEW.record->'request'->>'cutoff')::timestamptz IS DISTINCT FROM NEW.cutoff THEN
    RAISE EXCEPTION 'a dated view keeps one cutoff' USING ERRCODE = '23514';
  END IF;
  -- Each file was admitted in this project, is still here, and became available when its review says, never earlier.
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.record->'files') AS file WHERE NOT EXISTS (
      SELECT 1 FROM domain_dataset_upload_records r WHERE r.organization_id = NEW.organization_id AND r.project_id = NEW.project_id
        AND r.upload_id::text = file->>'uploadId' AND r.kind = 'reviewed' AND r.outcome = 'admitted'
        AND r.record->>'snapshotDigest' = file->>'snapshotDigest' AND (file->>'availableAt')::timestamptz >= r.created_at
        AND NOT EXISTS (SELECT 1 FROM domain_dataset_upload_records w WHERE w.organization_id = r.organization_id AND w.upload_id = r.upload_id AND w.kind = 'withdrawn'))) THEN
    RAISE EXCEPTION 'a dated view reads only admitted files of its project' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_dated_view_rules BEFORE INSERT ON domain_dated_views FOR EACH ROW EXECUTE FUNCTION gefi_dated_view_rules();
--> statement-breakpoint
CREATE TRIGGER domain_dated_view_owner BEFORE INSERT ON domain_dated_views FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
CREATE FUNCTION gefi_dated_view_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_user = 'gefi_operator' AND OLD.record IS NOT NULL AND NEW.record IS NULL
    AND to_jsonb(NEW) - 'record' = to_jsonb(OLD) - 'record' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'dated views are append-only' USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_dated_view_history BEFORE UPDATE OR DELETE ON domain_dated_views FOR EACH ROW EXECUTE FUNCTION gefi_dated_view_history();
--> statement-breakpoint
ALTER TABLE domain_dated_views ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_dated_views FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON domain_dated_views
  USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
