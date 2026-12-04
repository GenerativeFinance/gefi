ALTER TABLE artifacts DROP CONSTRAINT artifact_bytes_digest;
ALTER TABLE artifacts ADD CONSTRAINT artifact_bytes_digest CHECK (
  sha256 = encode(sha256(convert_to(content, 'UTF8')), 'hex')
  AND octet_length(content) <= 4194304 AND model_version > 0
  AND media_type = 'application/json' AND kind IN ('export', 'version_snapshot', 'cash_flow_v1')
);
--> statement-breakpoint
CREATE TABLE domain_cash_runs (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id),
  project_id text NOT NULL,
  model_id uuid NOT NULL REFERENCES models(id),
  scenario_id uuid NOT NULL REFERENCES scenarios(id),
  registry_version_id text NOT NULL,
  manifest_id text NOT NULL,
  attempt_id text NOT NULL,
  result_id text NOT NULL,
  receipt_id text,
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9:_-]{1,128}$'),
  input_hash text NOT NULL CHECK (input_hash ~ '^[a-f0-9]{64}$'),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamp with time zone NOT NULL,
  CONSTRAINT domain_cash_idempotency UNIQUE (organization_id, created_by, idempotency_key),
  CONSTRAINT domain_cash_manifest FOREIGN KEY (organization_id, project_id, manifest_id)
    REFERENCES domain_run_manifests(organization_id, project_id, id),
  CONSTRAINT domain_cash_attempt FOREIGN KEY (organization_id, attempt_id)
    REFERENCES domain_run_attempts(organization_id, id),
  CONSTRAINT domain_cash_result FOREIGN KEY (organization_id, result_id)
    REFERENCES domain_experiment_results(organization_id, id),
  CONSTRAINT domain_cash_receipt FOREIGN KEY (organization_id, receipt_id)
    REFERENCES domain_run_outputs(organization_id, id),
  CONSTRAINT domain_cash_version FOREIGN KEY (organization_id, registry_version_id)
    REFERENCES domain_model_versions(organization_id, id)
);
--> statement-breakpoint
CREATE FUNCTION gefi_cash_run_bindings() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM models m
    JOIN scenarios s ON s.id = NEW.scenario_id AND s.model_id = m.id
    JOIN domain_run_manifests rm ON rm.organization_id = NEW.organization_id AND rm.id = NEW.manifest_id
    JOIN domain_model_versions v ON v.organization_id = NEW.organization_id AND v.id = NEW.registry_version_id AND v.project_id = NEW.project_id
    JOIN domain_run_attempts a ON a.organization_id = NEW.organization_id AND a.id = NEW.attempt_id
    JOIN domain_experiment_results r ON r.organization_id = NEW.organization_id AND r.id = NEW.result_id AND r.attempt_id = a.id
    LEFT JOIN domain_run_outputs o ON o.organization_id = NEW.organization_id AND o.id = NEW.receipt_id
    LEFT JOIN artifacts art ON art.organization_id = NEW.organization_id AND art.id::text = o.receipt->'artifact'->>'id'
    WHERE m.id = NEW.model_id AND m.organization_id = NEW.organization_id
      AND rm.manifest->'body'->'parameters'->>'modelId' = m.id::text
      AND rm.manifest->'body'->'parameters'->>'scenarioId' = s.id::text
      AND rm.manifest->'body'->>'modelVersionId' = v.body->>'id'
      AND rm.manifest->'body'->>'modelDefinitionId' = v.definition_id
      AND a.project_id = NEW.project_id AND a.manifest_id = rm.id AND a.run_id = NEW.id::text
      AND r.manifest_id = rm.id AND r.run_id = a.run_id AND r.project_id = a.project_id
      AND (
        (r.result->'wire'->>'status' IN ('blocked', 'failed') AND NEW.receipt_id IS NULL)
        OR (r.result->'wire'->>'status' = 'passed'
          AND o.attempt_id = a.id AND o.manifest_id = rm.id AND o.run_id = a.run_id
          AND art.kind = 'cash_flow_v1' AND art.model_id = m.id
          AND art.model_version::text = rm.manifest->'body'->'parameters'->>'modelVersion'
          AND art.sha256 = o.receipt->'artifact'->>'sha256'
          AND octet_length(art.content)::text = o.receipt->'artifact'->>'bytes')
      )
  ) THEN
    RAISE EXCEPTION 'cash run binding mismatch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER domain_cash_owner BEFORE INSERT ON domain_cash_runs
  FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
CREATE TRIGGER domain_cash_bound BEFORE INSERT ON domain_cash_runs
  FOR EACH ROW EXECUTE FUNCTION gefi_cash_run_bindings();
--> statement-breakpoint
CREATE TRIGGER domain_cash_history BEFORE UPDATE OR DELETE ON domain_cash_runs
  FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
