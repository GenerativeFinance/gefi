CREATE TABLE "domain_job_events" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"job_id" text NOT NULL,
	"revision" integer NOT NULL,
	"attempt_id" text,
	"event" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_job_events_organization_id_id_pk" PRIMARY KEY("organization_id","id"),
	CONSTRAINT "domain_job_event_revision" UNIQUE("organization_id","job_id","revision"),
	CONSTRAINT "domain_job_attempt_reservation" UNIQUE("organization_id","attempt_id")
);
--> statement-breakpoint
CREATE TABLE "domain_jobs" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"manifest_id" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"revision" integer NOT NULL,
	"current_attempt_id" text,
	"worker_subject" text,
	"completed_receipt_id" text,
	"body" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domain_jobs_organization_id_id_pk" PRIMARY KEY("organization_id","id"),
	CONSTRAINT "domain_job_idempotency" UNIQUE("organization_id","project_id","idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "domain_job_events" ADD CONSTRAINT "domain_job_event_job" FOREIGN KEY ("organization_id","job_id") REFERENCES "public"."domain_jobs"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_job_events" ADD CONSTRAINT "domain_job_event_attempt" FOREIGN KEY ("organization_id","attempt_id") REFERENCES "public"."domain_run_attempts"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_jobs" ADD CONSTRAINT "domain_job_manifest" FOREIGN KEY ("organization_id","project_id","manifest_id") REFERENCES "public"."domain_run_manifests"("organization_id","project_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE domain_jobs ADD CONSTRAINT domain_job_payload CHECK ((
  id = project_id || ':' || (body->'spec'->>'id')
  AND organization_id::text = body->'spec'->'scope'->>'tenantId'
  AND project_id = body->'spec'->'scope'->>'projectId'
  AND manifest_id = body->'spec'->>'manifestId'
  AND idempotency_key = body->'spec'->>'idempotencyKey'
  AND revision >= 0
  AND ((body->>'leaseUntil' IS NULL) = (worker_subject IS NULL))
) IS TRUE);
--> statement-breakpoint
CREATE FUNCTION gefi_job_monotonic() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.revision <> OLD.revision + 1
    OR NEW.body->'spec' IS DISTINCT FROM OLD.body->'spec'
    OR NEW.body->'specDigest' IS DISTINCT FROM OLD.body->'specDigest'
    OR (NEW.body->>'fence')::integer < (OLD.body->>'fence')::integer
    OR NOT ((NEW.body->'exposureReceiptIds') @> (OLD.body->'exposureReceiptIds'))
    OR (
      OLD.body->>'stage' IN ('failed', 'canceled', 'completed')
      AND NEW.body->>'stage' IS DISTINCT FROM OLD.body->>'stage'
    )
  THEN RAISE EXCEPTION 'invalid job update' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_job_owner BEFORE INSERT OR UPDATE ON domain_jobs
  FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
CREATE TRIGGER domain_job_revision BEFORE UPDATE ON domain_jobs
  FOR EACH ROW EXECUTE FUNCTION gefi_job_monotonic();
--> statement-breakpoint
CREATE TRIGGER domain_job_no_delete BEFORE DELETE ON domain_jobs
  FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
--> statement-breakpoint
CREATE TRIGGER domain_job_event_owner BEFORE INSERT ON domain_job_events
  FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
CREATE TRIGGER domain_job_event_history BEFORE UPDATE OR DELETE ON domain_job_events
  FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
