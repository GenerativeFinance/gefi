CREATE TABLE "domain_job_attempt_bindings" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"job_id" text NOT NULL,
	"attempt" integer NOT NULL,
	"worker_subject" text NOT NULL,
	"fence" integer NOT NULL,
	"revision" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_job_attempt_bindings_organization_id_id_pk" PRIMARY KEY("organization_id","id"),
	CONSTRAINT "domain_job_attempt_binding_tuple" UNIQUE("organization_id","id","job_id","worker_subject","fence")
);
--> statement-breakpoint
CREATE TABLE "domain_job_observations" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"job_id" text NOT NULL,
	"attempt_id" text NOT NULL,
	"worker_subject" text NOT NULL,
	"fence" integer NOT NULL,
	"source_revision" text NOT NULL,
	"native_binary_sha256" text NOT NULL,
	"driver_sha256" text NOT NULL,
	"observation_sequence" integer NOT NULL,
	"event" text NOT NULL,
	"record" jsonb NOT NULL,
	"record_digest" text NOT NULL,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_job_observations_organization_id_id_pk" PRIMARY KEY("organization_id","id"),
	CONSTRAINT "domain_job_observation_sequence" UNIQUE("organization_id","attempt_id","observation_sequence")
);
--> statement-breakpoint
ALTER TABLE "domain_job_attempt_bindings" ADD CONSTRAINT "domain_job_attempt_binding_job" FOREIGN KEY ("organization_id","job_id") REFERENCES "public"."domain_jobs"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_job_attempt_bindings" ADD CONSTRAINT "domain_job_attempt_binding_reservation" FOREIGN KEY ("organization_id","id") REFERENCES "public"."domain_job_events"("organization_id","attempt_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_job_attempt_bindings" ADD CONSTRAINT "domain_job_attempt_binding_revision" FOREIGN KEY ("organization_id","job_id","revision") REFERENCES "public"."domain_job_events"("organization_id","job_id","revision") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_job_observations" ADD CONSTRAINT "domain_job_observations_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_job_observations" ADD CONSTRAINT "domain_job_observation_binding" FOREIGN KEY ("organization_id","attempt_id","job_id","worker_subject","fence") REFERENCES "public"."domain_job_attempt_bindings"("organization_id","id","job_id","worker_subject","fence") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE domain_job_attempt_bindings ADD CONSTRAINT domain_job_attempt_binding_shape CHECK (
  attempt > 0 AND fence > 0 AND revision >= 0 AND char_length(worker_subject) BETWEEN 1 AND 128
  AND starts_with(id, project_id || ':') AND starts_with(job_id, project_id || ':')
);
--> statement-breakpoint
-- IS TRUE: a missing JSON key yields NULL, which a plain CHECK would accept.
ALTER TABLE domain_job_observations ADD CONSTRAINT domain_job_observation_shape CHECK ((
  event IN ('worker_ready', 'native_operation_observed', 'supervisor_shutdown') AND observation_sequence >= 0 AND fence > 0
  AND id ~ '^[a-f0-9]{64}$' AND record_digest ~ '^[a-f0-9]{64}$' AND source_revision ~ '^[a-f0-9]{40}$'
  AND native_binary_sha256 ~ '^[a-f0-9]{64}$' AND driver_sha256 ~ '^[a-f0-9]{64}$'
  AND record->>'observationId' = id AND record->>'event' = event
  AND record->'observationSequence' = to_jsonb(observation_sequence)
  AND record->>'sourceRevision' = source_revision AND record->>'nativeBinarySha256' = native_binary_sha256
  AND record->>'driverSha256' = driver_sha256 AND record->>'executionIdentitySource' = 'trusted_host_invocation'
  AND record->'execution'->>'tenant_id' = organization_id::text AND record->'execution'->>'project_id' = project_id
  AND job_id = project_id || ':' || (record->'execution'->>'job_id')
  AND attempt_id = project_id || ':' || (record->'execution'->>'attempt_id')
  AND record->'execution'->>'worker_subject' = worker_subject AND record->'execution'->'fence' = to_jsonb(fence)
  -- Unmeasured per-attempt CPU, GPU and cost stay explicitly unavailable.
  AND record->'perAttemptCpuSeconds' = 'null'::jsonb AND record->'costMicros' = 'null'::jsonb
  AND record->'gpuUsage' = 'null'::jsonb
) IS TRUE);
--> statement-breakpoint
CREATE FUNCTION gefi_job_attempt_binding() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- The binding repeats the reservation as committed: current attempt, subject, fence and reservation revision.
  IF NOT EXISTS (
    SELECT 1 FROM domain_jobs job
    JOIN domain_job_events reservation ON reservation.organization_id = job.organization_id AND reservation.job_id = job.id
    WHERE job.organization_id = NEW.organization_id AND job.id = NEW.job_id AND job.project_id = NEW.project_id
      AND job.current_attempt_id = NEW.id AND job.worker_subject = NEW.worker_subject AND job.revision = NEW.revision
      AND job.body->'fence' = to_jsonb(NEW.fence) AND job.body->'attempt' = to_jsonb(NEW.attempt)
      AND job.body->>'stage' = 'preparing'
      AND reservation.revision = NEW.revision AND reservation.attempt_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'job attempt binding does not match the reservation' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['domain_job_attempt_bindings', 'domain_job_observations'] LOOP
    EXECUTE format('CREATE TRIGGER domain_job_evidence_owner BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope()', table_name);
    EXECUTE format('CREATE TRIGGER domain_job_evidence_history BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt()', table_name);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_job_attempt_binding_reserved BEFORE INSERT ON domain_job_attempt_bindings
  FOR EACH ROW EXECUTE FUNCTION gefi_job_attempt_binding();
