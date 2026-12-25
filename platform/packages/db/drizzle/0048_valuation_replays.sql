-- #1265: replays of a stored valuation run. The original manifest, attempt and receipt are never written again: a
-- replay is a child attempt plus one row here, which goes once from pending to a terminal result.
CREATE TABLE "domain_valuation_replays" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id"),
	"project_id" text NOT NULL,
	"original_run_id" text NOT NULL,
	"original_attempt_id" text NOT NULL,
	"manifest_id" text NOT NULL,
	"attempt_id" text NOT NULL,
	"output_receipt_id" text,
	"idempotency_key" text NOT NULL,
	"request_digest" text NOT NULL CHECK ("request_digest" ~ '^[a-f0-9]{64}$'),
	"binding" jsonb NOT NULL,
	"result" jsonb NOT NULL,
	"runner_source_revision" text CHECK ("runner_source_revision" ~ '^[a-f0-9]{40}$'),
	"runner_source_digest" text CHECK ("runner_source_digest" ~ '^[a-f0-9]{64}$'),
	"runner_engine_sha256" text CHECK ("runner_engine_sha256" ~ '^[a-f0-9]{64}$'),
	"runner_environment_digest" text CHECK ("runner_environment_digest" ~ '^[a-f0-9]{64}$'),
	"created_by" uuid NOT NULL REFERENCES "public"."users"("id"),
	"created_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "domain_valuation_replay_idempotency" UNIQUE("organization_id","created_by","idempotency_key"),
	CONSTRAINT "domain_valuation_replay_original" FOREIGN KEY ("organization_id","original_attempt_id") REFERENCES "public"."domain_run_attempts"("organization_id","id"),
	CONSTRAINT "domain_valuation_replay_attempt" FOREIGN KEY ("organization_id","attempt_id") REFERENCES "public"."domain_run_attempts"("organization_id","id"),
	CONSTRAINT "domain_valuation_replay_output" FOREIGN KEY ("organization_id","output_receipt_id") REFERENCES "public"."domain_run_outputs"("organization_id","id"),
	-- A runner is recorded whole or not at all.
	CONSTRAINT "domain_valuation_replay_runner" CHECK (num_nulls("runner_source_revision", "runner_source_digest", "runner_engine_sha256", "runner_environment_digest") IN (0, 4))
);
--> statement-breakpoint
CREATE FUNCTION gefi_valuation_replay_binding() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE original domain_run_attempts%ROWTYPE;
DECLARE attempt domain_run_attempts%ROWTYPE;
DECLARE source domain_run_outputs%ROWTYPE;
DECLARE body jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'valuation replay history is immutable' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND (OLD.completed_at IS NOT NULL OR NEW.completed_at IS NULL OR
      (to_jsonb(NEW) - ARRAY['result', 'completed_at', 'output_receipt_id', 'runner_source_revision', 'runner_source_digest', 'runner_engine_sha256', 'runner_environment_digest'])
        IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['result', 'completed_at', 'output_receipt_id', 'runner_source_revision', 'runner_source_digest', 'runner_engine_sha256', 'runner_environment_digest'])) THEN
    RAISE EXCEPTION 'valuation replay can only transition once to a terminal result' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' AND (NEW.completed_at IS NOT NULL OR NEW.output_receipt_id IS NOT NULL OR NEW.runner_source_revision IS NOT NULL OR
      NEW.result ->> 'reason' IS DISTINCT FROM 'execution_in_progress' OR NEW.result ->> 'status' IS DISTINCT FROM 'inconclusive') THEN
    RAISE EXCEPTION 'valuation replay must begin with a pending request' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO original FROM domain_run_attempts WHERE organization_id = NEW.organization_id AND id = NEW.original_attempt_id AND
    project_id = NEW.project_id AND run_id = NEW.original_run_id AND manifest_id = NEW.manifest_id AND parent_attempt_id IS NULL;
  SELECT * INTO attempt FROM domain_run_attempts WHERE organization_id = NEW.organization_id AND id = NEW.attempt_id AND
    project_id = NEW.project_id AND run_id = NEW.original_run_id AND manifest_id = NEW.manifest_id AND parent_attempt_id = NEW.original_attempt_id;
  SELECT * INTO source FROM domain_run_outputs WHERE organization_id = NEW.organization_id AND project_id = NEW.project_id AND
    manifest_id = NEW.manifest_id AND attempt_id = NEW.original_attempt_id AND
    id = NEW.project_id || ':' || (NEW.result ->> 'originalReceiptId');
  SELECT manifest -> 'body' INTO body FROM domain_run_manifests WHERE organization_id = NEW.organization_id AND
    project_id = NEW.project_id AND id = NEW.manifest_id;

  IF original.id IS NULL OR attempt.id IS NULL OR source.id IS NULL OR
    body -> 'parameters' ->> 'execution' IS DISTINCT FROM 'catalogue_valuation_v1' OR
    NEW.original_attempt_id IS DISTINCT FROM NEW.project_id || ':' || (NEW.result ->> 'originalAttemptId') OR
    NEW.attempt_id IS DISTINCT FROM NEW.project_id || ':' || (NEW.result ->> 'newAttemptId') OR
    NEW.result ->> 'requestAttemptId' IS DISTINCT FROM NEW.id::text OR
    NEW.result ->> 'manifestId' IS DISTINCT FROM NEW.manifest_id OR
    NEW.binding ->> 'manifestId' IS DISTINCT FROM NEW.manifest_id OR
    NEW.binding ->> 'receiptId' IS DISTINCT FROM NEW.result ->> 'originalReceiptId' OR
    NEW.binding ->> 'originalAttemptId' IS DISTINCT FROM NEW.result ->> 'originalAttemptId' OR
    COALESCE(NEW.result ->> 'mode', '') NOT IN ('exact_replay', 'approximate_rerun') OR
    COALESCE(NEW.result ->> 'status', '') NOT IN ('passed', 'failed', 'blocked', 'inconclusive') THEN
    RAISE EXCEPTION 'valuation replay source or attempt mismatch' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.result ->> 'mode' IS DISTINCT FROM OLD.result ->> 'mode' THEN
    RAISE EXCEPTION 'valuation replay mode is fixed' USING ERRCODE = '23514';
  END IF;

  -- Only an exact replay can pass, only on the original runner, and only with the original output bytes.
  IF NEW.result ->> 'status' = 'passed' THEN
    IF NEW.result ->> 'mode' IS DISTINCT FROM 'exact_replay' THEN
      RAISE EXCEPTION 'an approximate valuation rerun cannot pass' USING ERRCODE = '23514';
    END IF;
    IF NEW.runner_source_revision IS NULL OR NEW.runner_source_digest IS NULL OR NEW.runner_engine_sha256 IS NULL OR NEW.runner_environment_digest IS NULL THEN
      RAISE EXCEPTION 'a passed exact valuation replay needs its runner identity' USING ERRCODE = '23514';
    END IF;
    IF NEW.runner_source_revision IS DISTINCT FROM body ->> 'sourceRevision' OR NEW.runner_source_digest IS DISTINCT FROM body ->> 'sourceDigest' OR
      NEW.runner_engine_sha256 IS DISTINCT FROM body -> 'engine' ->> 'sha256' OR
      NEW.runner_environment_digest IS DISTINCT FROM body ->> 'environmentDigest' THEN
      RAISE EXCEPTION 'valuation replay runner is not the original runner' USING ERRCODE = '23514';
    END IF;
    IF NEW.output_receipt_id IS NULL OR NEW.result ->> 'outputDigest' IS DISTINCT FROM source.receipt -> 'artifact' ->> 'sha256' THEN
      RAISE EXCEPTION 'a passed exact valuation replay must return the original output' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.output_receipt_id IS NOT NULL THEN
    RAISE EXCEPTION 'only a passed valuation replay has an output receipt' USING ERRCODE = '23514';
  END IF;
  IF NEW.output_receipt_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM domain_run_outputs output WHERE output.organization_id = NEW.organization_id
      AND output.project_id = NEW.project_id AND output.manifest_id = NEW.manifest_id
      AND output.id = NEW.output_receipt_id AND output.attempt_id = NEW.attempt_id
      AND output.receipt -> 'artifact' ->> 'sha256' = NEW.result ->> 'outputDigest'
  ) THEN
    RAISE EXCEPTION 'valuation replay output binding mismatch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER domain_valuation_replay_binding BEFORE INSERT OR UPDATE OR DELETE ON "domain_valuation_replays"
FOR EACH ROW EXECUTE FUNCTION gefi_valuation_replay_binding();
--> statement-breakpoint
ALTER TABLE "domain_valuation_replays" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "domain_valuation_replays" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "gefi_tenant_isolation" ON "domain_valuation_replays"
  USING ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid);
