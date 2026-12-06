CREATE TABLE "domain_cash_replays" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"original_run_id" uuid NOT NULL,
	"attempt_id" text NOT NULL,
	"output_receipt_id" text,
	"idempotency_key" text NOT NULL,
	"binding" jsonb NOT NULL,
	"result" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "domain_cash_replay_idempotency" UNIQUE("organization_id","created_by","idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "domain_cash_replays" ADD CONSTRAINT "domain_cash_replays_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_cash_replays" ADD CONSTRAINT "domain_cash_replays_original_run_id_domain_cash_runs_id_fk" FOREIGN KEY ("original_run_id") REFERENCES "public"."domain_cash_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_cash_replays" ADD CONSTRAINT "domain_cash_replays_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_cash_replays" ADD CONSTRAINT "domain_cash_replay_attempt" FOREIGN KEY ("organization_id","attempt_id") REFERENCES "public"."domain_run_attempts"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_cash_replays" ADD CONSTRAINT "domain_cash_replay_output" FOREIGN KEY ("organization_id","output_receipt_id") REFERENCES "public"."domain_run_outputs"("organization_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE FUNCTION gefi_cash_replay_binding() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE source domain_cash_runs%ROWTYPE;
DECLARE attempt domain_run_attempts%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'cash replay history is immutable' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND (OLD.completed_at IS NOT NULL OR NEW.completed_at IS NULL OR
      (to_jsonb(NEW) - ARRAY['result', 'completed_at', 'output_receipt_id'])
        IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['result', 'completed_at', 'output_receipt_id']) OR
      NEW.result ->> 'mode' IS DISTINCT FROM OLD.result ->> 'mode') THEN
    RAISE EXCEPTION 'cash replay can only transition once to a terminal result' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' AND (NEW.completed_at IS NOT NULL OR NEW.output_receipt_id IS NOT NULL OR
      NEW.result ->> 'reason' IS DISTINCT FROM 'execution_in_progress') THEN
    RAISE EXCEPTION 'cash replay must begin with a pending request' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO source FROM domain_cash_runs WHERE id = NEW.original_run_id AND
    organization_id = NEW.organization_id AND project_id = NEW.project_id AND receipt_id IS NOT NULL;
  SELECT * INTO attempt FROM domain_run_attempts WHERE id = NEW.attempt_id AND
    organization_id = NEW.organization_id AND project_id = NEW.project_id AND parent_attempt_id = source.attempt_id AND
    run_id = source.id::text AND manifest_id = source.manifest_id;

  IF attempt.id IS NULL OR source.receipt_id IS DISTINCT FROM NEW.project_id || ':' || (NEW.result ->> 'originalReceiptId') OR
    NEW.attempt_id IS DISTINCT FROM NEW.project_id || ':' || (NEW.result ->> 'newAttemptId') OR
    NEW.result ->> 'requestAttemptId' IS DISTINCT FROM NEW.id::text OR
    NEW.result ->> 'manifestId' IS DISTINCT FROM source.manifest_id OR
    NEW.binding ->> 'manifestId' IS DISTINCT FROM source.manifest_id OR
    NEW.binding ->> 'receiptId' IS DISTINCT FROM NEW.result ->> 'originalReceiptId' OR
    NEW.binding ->> 'originalAttemptId' IS DISTINCT FROM NEW.result ->> 'originalAttemptId' OR
    source.attempt_id IS DISTINCT FROM NEW.project_id || ':' || (NEW.result ->> 'originalAttemptId') OR
    COALESCE(NEW.result ->> 'mode', '') NOT IN ('exact_replay', 'approximate_rerun') OR
    COALESCE(NEW.result ->> 'status', '') NOT IN ('passed', 'failed', 'blocked', 'inconclusive') THEN
    RAISE EXCEPTION 'cash replay source or attempt mismatch' USING ERRCODE = '23514';
  END IF;
  IF NEW.output_receipt_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM domain_run_outputs output WHERE output.organization_id = NEW.organization_id
      AND output.project_id = NEW.project_id AND output.manifest_id = source.manifest_id
      AND output.id = NEW.output_receipt_id AND output.attempt_id = NEW.attempt_id
      AND output.receipt -> 'artifact' ->> 'sha256' = NEW.result ->> 'outputDigest'
  ) THEN
    RAISE EXCEPTION 'cash replay output binding mismatch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER domain_cash_replay_binding BEFORE INSERT OR UPDATE OR DELETE ON domain_cash_replays
FOR EACH ROW EXECUTE FUNCTION gefi_cash_replay_binding();
