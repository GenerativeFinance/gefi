-- #1218: a passed exact replay must name the runner that reproduced it.
-- 0005's CHECK compares runner_provider and runner_model_string with the original identity, but a comparison with NULL
-- is NULL and a CHECK rejects a row only when its expression is false, so a passed attempt with a NULL runner field was
-- stored. 0005 stays unchanged: applied migrations are immutable, and rebuilding the table would drop its immutability
-- triggers. 0005 already refuses updates, so refusing the insert is sufficient. Rows written before this migration are
-- not touched; find them with workers/api/queries/exact_replay_identity_exceptions.sql.
CREATE TRIGGER exact_replay_identity_required BEFORE INSERT ON model_run_attempts
WHEN NEW.status = 'passed' AND (NEW.runner_provider IS NULL OR trim(NEW.runner_provider) = ''
  OR NEW.runner_model_string IS NULL OR trim(NEW.runner_model_string) = '')
BEGIN SELECT RAISE(ABORT, 'exact_replay_identity_required'); END;
