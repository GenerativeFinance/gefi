-- #1274 PR 1: forced row-level security on every table with organization_id at this migration (58 tables).
-- The tenant is the transaction-local setting gefi.organization_id (repository.ts sets it per transaction with
-- set_config(..., true)); on a pooled connection it reads '' afterwards, which nullif() turns into NULL, so a
-- role without BYPASSRLS sees no rows and can write none when no tenant is set. FORCE binds table owners too: the
-- migration owner and operator roles carry BYPASSRLS (scripts/setup-database-roles.sql). Number 0035 is the slot
-- #1250 claims for #1274 if #1050 keeps 0030; it is renumbered if the order changes.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['artifacts','audit_events','billing_events','billing_ledger','billing_observations','billing_operations','billing_products','billing_subscriptions','domain_cash_policies','domain_cash_replays','domain_cash_review_decisions','domain_cash_reviews','domain_cash_runs','domain_dataset_artifact_handling','domain_dataset_policies','domain_dataset_provider_grants','domain_dataset_snapshot_sources','domain_dataset_snapshots','domain_datasets','domain_experiment_plans','domain_experiment_results','domain_job_attempt_bindings','domain_job_events','domain_job_observations','domain_jobs','domain_model_activation_revocations','domain_model_activations','domain_model_versions','domain_project_grants','domain_project_names','domain_projects','domain_run_attempts','domain_run_manifests','domain_run_output_artifacts','domain_run_outputs','exposure_events','governance_events','governance_reviews','grounded_records','memberships','model_privacy_policies','models','numeric_verifications','participants','privacy_release_events','privacy_releases','protected_privacy_scopes','release_authorizations','release_executions','round_effects','round_events','round_operations','tool_changes','transport_dispatch_attempts','transport_dispatch_grants','transport_dispatch_outcomes','verifier_admissions','verifier_revocations'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY gefi_tenant_isolation ON %I USING (organization_id = nullif(current_setting(''gefi.organization_id'', true), '''')::uuid) WITH CHECK (organization_id = nullif(current_setting(''gefi.organization_id'', true), '''')::uuid)', t);
 END LOOP;
END $$;
