-- Prior schema has no acceptance ledger: require audited reconciliation for old rounds.
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM training_rounds r LEFT JOIN round_manifests m ON m.round_id=r.id WHERE m.id IS NULL)
 OR EXISTS (SELECT 1 FROM privacy_budgets WHERE epsilon_spent <> 0) THEN
 RAISE EXCEPTION 'Legacy round/expenditure requires audited reconciliation before migration';
 END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX model_version_number ON model_versions(model_id, version);
CREATE UNIQUE INDEX model_version_content ON model_versions(model_id, content_hash);
CREATE UNIQUE INDEX budget_per_model ON privacy_budgets(model_id);
CREATE UNIQUE INDEX contribution_per_participant ON client_updates(round_id, participant_id);
CREATE UNIQUE INDEX commitment_per_participant ON update_commitments(round_id, participant_id);
CREATE UNIQUE INDEX aggregation_per_round ON aggregation_commitments(round_id);
CREATE UNIQUE INDEX aggregation_proof_per_round ON proof_artifacts(round_id) WHERE kind = 'aggregation';
ALTER TABLE scenarios ADD CONSTRAINT scenario_model_owner UNIQUE(id, model_id);
ALTER TABLE calculations ADD CONSTRAINT calculation_scenario_owner FOREIGN KEY(scenario_id,model_id) REFERENCES scenarios(id,model_id);
ALTER TABLE assumptions ADD CONSTRAINT assumption_scenario_owner FOREIGN KEY(scenario_id,model_id) REFERENCES scenarios(id,model_id);
ALTER TABLE training_rounds ADD CONSTRAINT round_model_owner UNIQUE(id, model_id);
ALTER TABLE budget_reservations ADD CONSTRAINT reservation_round_owner FOREIGN KEY(round_id,model_id) REFERENCES training_rounds(id,model_id);
ALTER TABLE training_rounds ADD CONSTRAINT positive_quorum CHECK(min_cohort_size > 0);
ALTER TABLE privacy_budgets ADD CONSTRAINT valid_budget CHECK(epsilon_total > 0 AND epsilon_total < 'Infinity'::float8 AND epsilon_spent >= 0 AND epsilon_spent <= epsilon_total AND delta > 0 AND delta < 1);
ALTER TABLE budget_reservations ADD CONSTRAINT valid_reservation CHECK(epsilon > 0 AND epsilon < 'Infinity'::float8 AND status IN ('reserved','spent','released'));
--> statement-breakpoint
CREATE FUNCTION gefi_check_contribution_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM participants p JOIN training_rounds r ON r.id=NEW.round_id JOIN models m ON m.id=r.model_id WHERE p.id=NEW.participant_id AND p.organization_id=m.organization_id) THEN
 RAISE EXCEPTION 'participant and round must belong to same tenant' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER contribution_owner BEFORE INSERT OR UPDATE ON client_updates FOR EACH ROW EXECUTE FUNCTION gefi_check_contribution_owner();
CREATE TRIGGER commitment_owner BEFORE INSERT OR UPDATE ON update_commitments FOR EACH ROW EXECUTE FUNCTION gefi_check_contribution_owner();
--> statement-breakpoint
CREATE FUNCTION gefi_check_budget_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; spent float8; reserved float8; budget privacy_budgets;
BEGIN
 target := COALESCE(NEW.model_id, OLD.model_id);
 SELECT * INTO budget FROM privacy_budgets WHERE model_id=target;
 SELECT COALESCE(sum(epsilon) FILTER(WHERE status='spent'),0), COALESCE(sum(epsilon) FILTER(WHERE status='reserved'),0)
 INTO spent,reserved FROM budget_reservations WHERE model_id=target;
 IF budget.id IS NULL OR abs(budget.epsilon_spent-spent)>1e-10 OR spent+reserved>budget.epsilon_total+1e-10 THEN
 RAISE EXCEPTION 'privacy ledger inconsistent or exhausted' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER budget_ledger AFTER INSERT OR UPDATE OR DELETE ON privacy_budgets DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gefi_check_budget_ledger();
CREATE CONSTRAINT TRIGGER reservation_ledger AFTER INSERT OR UPDATE OR DELETE ON budget_reservations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gefi_check_budget_ledger();
--> statement-breakpoint
-- Application transactions set scope; maintenance/provisioning uses an admin role.
CREATE FUNCTION gefi_check_write_scope() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_id uuid; scoped text;
BEGIN
 scoped := current_setting('gefi.organization_id',true);
 IF scoped IS NULL OR scoped='' THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='organizations' THEN owner_id := NEW.id;
 ELSIF TG_TABLE_NAME IN ('models','participants','audit_events') THEN owner_id := NEW.organization_id;
 ELSIF TG_TABLE_NAME IN ('scenarios','assumptions','calculations','model_versions','training_rounds','privacy_budgets','budget_reservations') THEN
 SELECT organization_id INTO owner_id FROM models WHERE id=NEW.model_id;
 ELSE
 SELECT m.organization_id INTO owner_id FROM training_rounds r JOIN models m ON m.id=r.model_id WHERE r.id=NEW.round_id;
 END IF;
 IF owner_id IS DISTINCT FROM scoped::uuid THEN RAISE EXCEPTION 'write outside scoped tenant' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['organizations','models','participants','audit_events','scenarios','assumptions','calculations','model_versions','training_rounds','privacy_budgets','budget_reservations','round_manifests','client_updates','update_commitments','aggregation_commitments','proof_artifacts'] LOOP
 EXECUTE format('CREATE TRIGGER tenant_write_scope BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_check_write_scope()',t);
 END LOOP;
END $$;
--> statement-breakpoint
ALTER TABLE training_rounds ADD CONSTRAINT round_version FOREIGN KEY(model_id,model_version_hash) REFERENCES model_versions(model_id,content_hash);
CREATE FUNCTION gefi_immutable_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'accepted evidence is append-only' USING ERRCODE='23514'; END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['model_versions','round_manifests','client_updates','update_commitments','aggregation_commitments','proof_artifacts','audit_events'] LOOP
 EXECUTE format('CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt()',t);
 END LOOP;
END $$;
--> statement-breakpoint
CREATE FUNCTION gefi_check_accepted_round() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='completed' AND (
  NEW.completed_at IS NULL OR
  NOT EXISTS(SELECT 1 FROM round_manifests WHERE round_id=NEW.id) OR
  NOT EXISTS(SELECT 1 FROM budget_reservations WHERE round_id=NEW.id AND status='spent') OR
  NOT EXISTS(SELECT 1 FROM aggregation_commitments WHERE round_id=NEW.id AND model_version_hash=NEW.model_version_hash) OR
  NOT EXISTS(SELECT 1 FROM proof_artifacts WHERE round_id=NEW.id AND kind='aggregation' AND verified=true) OR
  (SELECT count(*) FROM client_updates WHERE round_id=NEW.id) < NEW.min_cohort_size
 ) THEN RAISE EXCEPTION 'incomplete accepted round' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER accepted_round AFTER INSERT OR UPDATE ON training_rounds DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gefi_check_accepted_round();
