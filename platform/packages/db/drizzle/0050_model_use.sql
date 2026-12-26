-- #1543: the model-use register. A use is one project's approved purpose for one registered model version. Every table
-- is append-only: suspension, remediation, dissent and reinstatement are later rows, never edits. The triggers repeat
-- the rules that decide whether a claim may be shown, so a direct writer cannot skip them.
CREATE TABLE "domain_model_use_thresholds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"model_class" text NOT NULL,
	"set_version" integer NOT NULL,
	"record" jsonb NOT NULL,
	"record_digest" text NOT NULL,
	"registered_by" uuid NOT NULL REFERENCES "users"("id"),
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_model_use_threshold_version" UNIQUE("organization_id","project_id","model_class","set_version"),
	CONSTRAINT "domain_model_use_threshold_scope" UNIQUE("organization_id","project_id","id","model_class"),
	CONSTRAINT "domain_model_use_threshold_shape" CHECK (
		"set_version" > 0 AND "record_digest" ~ '^[0-9a-f]{64}$' AND jsonb_typeof("record") = 'object'
		AND "model_class" IN ('financial_reconciliation','predictive_evaluation','generative_diagnostics','strategy_backtesting'))
);
--> statement-breakpoint
CREATE TABLE "domain_model_uses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"version_id" text NOT NULL,
	"activation_id" uuid NOT NULL,
	"capability" text NOT NULL,
	"threshold_set_id" uuid NOT NULL,
	"model_class" text NOT NULL,
	"claim" text NOT NULL,
	"materiality" text NOT NULL,
	"decision_owner" uuid NOT NULL REFERENCES "users"("id"),
	"developer" uuid NOT NULL REFERENCES "users"("id"),
	"validator" uuid NOT NULL REFERENCES "users"("id"),
	"record" jsonb NOT NULL,
	"record_digest" text NOT NULL,
	"registered_by" uuid NOT NULL REFERENCES "users"("id"),
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_model_use_idempotency" UNIQUE("organization_id","registered_by","idempotency_key"),
	CONSTRAINT "domain_model_use_scope" UNIQUE("organization_id","project_id","id"),
	CONSTRAINT "domain_model_use_threshold_binding" UNIQUE("organization_id","project_id","id","threshold_set_id"),
	CONSTRAINT "domain_model_use_version" FOREIGN KEY ("organization_id","version_id") REFERENCES "domain_model_versions"("organization_id","id"),
	CONSTRAINT "domain_model_use_activation" FOREIGN KEY ("organization_id","project_id","activation_id") REFERENCES "domain_model_activations"("organization_id","project_id","id"),
	CONSTRAINT "domain_model_use_thresholds" FOREIGN KEY ("organization_id","project_id","threshold_set_id","model_class") REFERENCES "domain_model_use_thresholds"("organization_id","project_id","id","model_class"),
	CONSTRAINT "domain_model_use_independence" CHECK ("validator" <> "developer" AND "validator" <> "decision_owner" AND "validator" <> "registered_by"),
	-- An arithmetic reconciliation, however exact, never carries a predictive claim.
	CONSTRAINT "domain_model_use_claim" CHECK (
		("claim" = 'arithmetic' AND "model_class" = 'financial_reconciliation' AND "capability" = 'deterministic')
		OR ("claim" = 'predictive' AND "model_class" IN ('predictive_evaluation','strategy_backtesting') AND "capability" = 'prediction')
		OR ("claim" = 'diagnostic' AND "model_class" = 'generative_diagnostics' AND "capability" IN ('generative','narrative'))),
	CONSTRAINT "domain_model_use_shape" CHECK (
		"materiality" IN ('high','medium','low') AND "record_digest" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$'
		AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$' AND jsonb_typeof("record") = 'object')
);
--> statement-breakpoint
CREATE TABLE "domain_model_use_observations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"use_id" uuid NOT NULL,
	"threshold_set_id" uuid NOT NULL,
	"window_from" timestamp with time zone NOT NULL,
	"window_to" timestamp with time zone NOT NULL,
	"outcome" text NOT NULL,
	"record" jsonb NOT NULL,
	"record_digest" text NOT NULL,
	"recorded_by" uuid NOT NULL REFERENCES "users"("id"),
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_model_use_observation_idempotency" UNIQUE("organization_id","use_id","idempotency_key"),
	CONSTRAINT "domain_model_use_observation_use" FOREIGN KEY ("organization_id","project_id","use_id","threshold_set_id") REFERENCES "domain_model_uses"("organization_id","project_id","id","threshold_set_id"),
	CONSTRAINT "domain_model_use_observation_shape" CHECK (
		"window_from" < "window_to" AND "window_to" <= "created_at" AND "record_digest" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$'
		AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$' AND jsonb_typeof("record") = 'object'
		AND "outcome" IN ('within_thresholds','inconclusive','insufficient_sample','labels_absent','stale_inputs','revised_inputs','deteriorated'))
);
--> statement-breakpoint
CREATE TABLE "domain_model_use_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"use_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"kind" text NOT NULL,
	"case_id" uuid,
	"actor_id" uuid REFERENCES "users"("id"),
	"observation_id" uuid REFERENCES "domain_model_use_observations"("id"),
	"body" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_model_use_event_order" UNIQUE("use_id","sequence"),
	CONSTRAINT "domain_model_use_event_use" FOREIGN KEY ("organization_id","project_id","use_id") REFERENCES "domain_model_uses"("organization_id","project_id","id"),
	CONSTRAINT "domain_model_use_event_shape" CHECK (
		"sequence" > 0 AND jsonb_typeof("body") = 'object'
		AND "kind" IN ('validated','out_of_scope','dissent','suspended','trigger_added','remediated','reinstated')
		AND ("case_id" IS NOT NULL OR "kind" IN ('validated','out_of_scope','dissent'))
		AND ("kind" <> 'suspended' OR "case_id" = "id")
		-- Only a case the platform opens by itself (an expiry, or a use another case reaches) has no actor.
		AND ("actor_id" IS NOT NULL OR "kind" IN ('suspended','trigger_added')))
);
--> statement-breakpoint
CREATE TABLE "domain_model_use_releases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"use_id" uuid NOT NULL,
	"receipt_id" text NOT NULL,
	"claim_text" text NOT NULL,
	"scheduled_for" timestamp with time zone NOT NULL,
	"scheduled_by" uuid NOT NULL REFERENCES "users"("id"),
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_model_use_release_idempotency" UNIQUE("organization_id","scheduled_by","idempotency_key"),
	CONSTRAINT "domain_model_use_release_scope" UNIQUE("organization_id","project_id","id"),
	CONSTRAINT "domain_model_use_release_use" FOREIGN KEY ("organization_id","project_id","use_id") REFERENCES "domain_model_uses"("organization_id","project_id","id"),
	CONSTRAINT "domain_model_use_release_receipt" FOREIGN KEY ("organization_id","receipt_id") REFERENCES "domain_run_outputs"("organization_id","id"),
	CONSTRAINT "domain_model_use_release_shape" CHECK (
		length("claim_text") BETWEEN 1 AND 2048 AND "input_hash" ~ '^[0-9a-f]{64}$' AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$')
);
--> statement-breakpoint
CREATE TABLE "domain_model_use_release_outcomes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
	"project_id" text NOT NULL,
	"release_id" uuid NOT NULL,
	"outcome" text NOT NULL,
	"case_id" uuid REFERENCES "domain_model_use_events"("id"),
	"actor_id" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "domain_model_use_release_once" UNIQUE("release_id"),
	CONSTRAINT "domain_model_use_release_outcome_scope" FOREIGN KEY ("organization_id","project_id","release_id") REFERENCES "domain_model_use_releases"("organization_id","project_id","id"),
	CONSTRAINT "domain_model_use_release_outcome_shape" CHECK (
		("outcome" = 'released' AND "case_id" IS NULL AND "actor_id" IS NOT NULL) OR ("outcome" = 'invalidated' AND "case_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE FUNCTION gefi_model_use_open_case(target uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT s.id FROM domain_model_use_events s WHERE s.use_id = target AND s.kind = 'suspended'
    AND NOT EXISTS (SELECT 1 FROM domain_model_use_events r WHERE r.case_id = s.id AND r.kind = 'reinstated')
    ORDER BY s.sequence DESC LIMIT 1
$$;
--> statement-breakpoint
CREATE FUNCTION gefi_model_use_threshold_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Pre-registration is only worth something if the registration time cannot be chosen.
  IF abs(extract(epoch FROM (NEW.created_at - clock_timestamp()))) > 300 THEN
    RAISE EXCEPTION 'model use thresholds are registered at the current time' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_model_use_threshold_rules BEFORE INSERT ON domain_model_use_thresholds
  FOR EACH ROW EXECUTE FUNCTION gefi_model_use_threshold_rules();
--> statement-breakpoint
CREATE FUNCTION gefi_model_use_binding() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM domain_model_activations a WHERE a.id = NEW.activation_id AND a.organization_id = NEW.organization_id
      AND a.project_id = NEW.project_id AND a.version_id = NEW.version_id AND a.capability = NEW.capability
      AND NOT EXISTS (SELECT 1 FROM domain_model_activation_revocations r WHERE r.activation_id = a.id)) THEN
    RAISE EXCEPTION 'model use needs an unrevoked activation of the same version and capability' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_model_use_binding BEFORE INSERT ON domain_model_uses
  FOR EACH ROW EXECUTE FUNCTION gefi_model_use_binding();
--> statement-breakpoint
CREATE FUNCTION gefi_model_use_observation_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM domain_model_use_thresholds t WHERE t.id = NEW.threshold_set_id AND t.created_at <= NEW.window_from) THEN
    RAISE EXCEPTION 'model use thresholds must be registered before the observation window' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_model_use_observation_rules BEFORE INSERT ON domain_model_use_observations
  FOR EACH ROW EXECUTE FUNCTION gefi_model_use_observation_rules();
--> statement-breakpoint
CREATE FUNCTION gefi_model_use_event_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target domain_model_uses;
  evidence domain_model_use_observations;
  open_case uuid;
  last_trigger integer;
  remediation domain_model_use_events;
BEGIN
  -- The row lock serializes decisions about one use, for writers that do not hold the repository's tenant lock too.
  SELECT * INTO target FROM domain_model_uses
    WHERE id = NEW.use_id AND organization_id = NEW.organization_id AND project_id = NEW.project_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'model use not found' USING ERRCODE = '23514'; END IF;
  IF NEW.sequence <> (SELECT coalesce(max(sequence), 0) + 1 FROM domain_model_use_events WHERE use_id = NEW.use_id) THEN
    RAISE EXCEPTION 'model use history is sequential' USING ERRCODE = '23505';
  END IF;
  open_case := gefi_model_use_open_case(NEW.use_id);

  IF NEW.kind = 'suspended' AND open_case IS NOT NULL THEN
    RAISE EXCEPTION 'model use is already suspended' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind IN ('trigger_added','remediated','reinstated') AND NEW.case_id IS DISTINCT FROM open_case THEN
    RAISE EXCEPTION 'model use case is not open' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'validated' AND open_case IS NOT NULL THEN
    RAISE EXCEPTION 'a suspended model use needs reinstatement' USING ERRCODE = '23514';
  END IF;

  IF NEW.kind IN ('validated','reinstated') THEN
    SELECT * INTO evidence FROM domain_model_use_observations WHERE id = NEW.observation_id AND use_id = NEW.use_id;
    IF NOT FOUND OR evidence.outcome <> 'within_thresholds' OR EXISTS (SELECT 1 FROM domain_model_use_observations later
        WHERE later.use_id = NEW.use_id AND later.created_at > evidence.created_at) THEN
      RAISE EXCEPTION 'model use decision needs the latest observation, within thresholds' USING ERRCODE = '23514';
    END IF;
    IF NEW.body->>'recordDigest' IS DISTINCT FROM target.record_digest THEN
      RAISE EXCEPTION 'model use decision names another record' USING ERRCODE = '23514';
    END IF;
    -- One observation supports one decision, so a renewal needs new evidence.
    IF EXISTS (SELECT 1 FROM domain_model_use_events prior WHERE prior.use_id = NEW.use_id
        AND prior.kind IN ('validated','reinstated') AND prior.observation_id = NEW.observation_id) THEN
      RAISE EXCEPTION 'model use evidence was already used' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.kind = 'validated' AND NEW.actor_id <> target.validator THEN
    RAISE EXCEPTION 'only the named independent validator validates a model use' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'reinstated' THEN
    SELECT max(sequence) INTO last_trigger FROM domain_model_use_events
      WHERE case_id = NEW.case_id AND kind IN ('suspended','trigger_added');
    SELECT * INTO remediation FROM domain_model_use_events
      WHERE case_id = NEW.case_id AND kind = 'remediated' AND sequence > last_trigger ORDER BY sequence DESC LIMIT 1;
    IF NOT FOUND OR evidence.created_at <= remediation.created_at OR evidence.window_to <= (
        SELECT created_at FROM domain_model_use_events WHERE case_id = NEW.case_id AND sequence = last_trigger) THEN
      RAISE EXCEPTION 'reinstatement needs remediation and then new evidence' USING ERRCODE = '23514';
    END IF;
    IF NEW.actor_id IN (target.developer, target.decision_owner, target.registered_by, target.validator, evidence.recorded_by)
      OR EXISTS (SELECT 1 FROM domain_model_use_events r WHERE r.case_id = NEW.case_id AND r.kind = 'remediated' AND r.actor_id = NEW.actor_id) THEN
      RAISE EXCEPTION 'reinstatement needs a separate validator' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_model_use_event_rules BEFORE INSERT ON domain_model_use_events
  FOR EACH ROW EXECUTE FUNCTION gefi_model_use_event_rules();
--> statement-breakpoint
CREATE FUNCTION gefi_model_use_release_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM domain_run_outputs o JOIN domain_model_uses u ON u.organization_id = o.organization_id
      WHERE o.organization_id = NEW.organization_id AND o.project_id = NEW.project_id AND o.id = NEW.receipt_id AND u.id = NEW.use_id
      AND NEW.project_id || ':' || (o.receipt->>'modelVersionId') = u.version_id) THEN
    RAISE EXCEPTION 'model use release needs an output of the same model version' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_model_use_release_rules BEFORE INSERT ON domain_model_use_releases
  FOR EACH ROW EXECUTE FUNCTION gefi_model_use_release_rules();
--> statement-breakpoint
CREATE FUNCTION gefi_model_use_release_outcome_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE release domain_model_use_releases;
BEGIN
  SELECT * INTO release FROM domain_model_use_releases WHERE id = NEW.release_id;
  PERFORM 1 FROM domain_model_uses WHERE id = release.use_id FOR UPDATE;
  IF NEW.outcome = 'released' AND (NEW.created_at < release.scheduled_for
      OR NOT EXISTS (SELECT 1 FROM domain_model_use_events v WHERE v.use_id = release.use_id AND v.kind = 'validated')
      OR EXISTS (SELECT 1 FROM domain_model_use_events s WHERE s.use_id = release.use_id AND s.kind = 'suspended'
        AND (s.id = gefi_model_use_open_case(release.use_id) OR s.created_at >= release.created_at))) THEN
    RAISE EXCEPTION 'model use release is not due or its model use was suspended' USING ERRCODE = '23514';
  END IF;
  IF NEW.outcome = 'invalidated' AND NOT EXISTS (SELECT 1 FROM domain_model_use_events s
      WHERE s.id = NEW.case_id AND s.use_id = release.use_id AND s.kind = 'suspended') THEN
    RAISE EXCEPTION 'model use release is invalidated by a case of its own use' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_model_use_release_outcome_rules BEFORE INSERT ON domain_model_use_release_outcomes
  FOR EACH ROW EXECUTE FUNCTION gefi_model_use_release_outcome_rules();
--> statement-breakpoint
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['domain_model_use_thresholds','domain_model_uses','domain_model_use_observations',
      'domain_model_use_events','domain_model_use_releases','domain_model_use_release_outcomes'] LOOP
    EXECUTE format('CREATE TRIGGER domain_model_use_owner BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope()', t);
    EXECUTE format('CREATE TRIGGER domain_model_use_history BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt()', t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY gefi_tenant_isolation ON %I USING (organization_id = nullif(current_setting(''gefi.organization_id'', true), '''')::uuid) WITH CHECK (organization_id = nullif(current_setting(''gefi.organization_id'', true), '''')::uuid)', t);
  END LOOP;
END $$;
