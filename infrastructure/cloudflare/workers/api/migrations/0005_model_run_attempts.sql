-- #91: replay attempts are their own immutable records, linked to the run they re-execute.
-- Evidence retrieval reads model_runs and writes nothing. Exact replays and approximate reruns each append one row,
-- including blocked ones, so a later attempt never replaces an earlier outcome.
CREATE TABLE model_run_attempts (
  id                    TEXT PRIMARY KEY,
  parent_run_id         TEXT NOT NULL REFERENCES model_runs(id),
  tenant_id             TEXT NOT NULL,
  requested_by          TEXT,
  mode                  TEXT NOT NULL CHECK (mode IN ('exact_replay','approximate_rerun')),
  status                TEXT NOT NULL CHECK (status IN ('blocked','failed','passed','inconclusive')),
  reason                TEXT NOT NULL CHECK (length(reason) > 0),
  original_provider     TEXT NOT NULL,
  original_model_string TEXT NOT NULL,
  runner_provider       TEXT,
  runner_model_string   TEXT,
  input_sha             TEXT NOT NULL CHECK (length(input_sha) = 64),
  original_output_sha   TEXT NOT NULL CHECK (length(original_output_sha) = 64),
  output_sha            TEXT CHECK (output_sha IS NULL OR length(output_sha) = 64),
  output_json           TEXT,
  created_at            INTEGER NOT NULL,
  -- An exact replay can pass only through the original provider and model string.
  CHECK (status <> 'passed' OR (mode = 'exact_replay' AND runner_provider = original_provider
    AND runner_model_string = original_model_string AND output_sha = original_output_sha)),
  -- An approximate rerun never claims reproduction.
  CHECK (mode <> 'approximate_rerun' OR status <> 'passed'),
  CHECK (status <> 'blocked' OR (output_sha IS NULL AND output_json IS NULL)),
  CHECK (status NOT IN ('passed','inconclusive') OR output_sha IS NOT NULL)
);
CREATE INDEX idx_model_run_attempts_parent ON model_run_attempts(parent_run_id, created_at);

-- The parent link must reference the run as recorded: the attempt copies its identity and digests.
CREATE TRIGGER model_run_attempt_matches_parent BEFORE INSERT ON model_run_attempts
WHEN NOT EXISTS (SELECT 1 FROM model_runs r WHERE r.id = NEW.parent_run_id AND r.tenant_id = NEW.tenant_id
  AND r.provider = NEW.original_provider AND r.model_string = NEW.original_model_string
  AND r.input_sha = NEW.input_sha AND r.output_sha = NEW.original_output_sha)
BEGIN SELECT RAISE(ABORT, 'model_run_attempt_parent_mismatch'); END;
CREATE TRIGGER immutable_model_run_attempt_update BEFORE UPDATE ON model_run_attempts
BEGIN SELECT RAISE(ABORT, 'immutable_model_run_attempt'); END;
CREATE TRIGGER immutable_model_run_attempt_delete BEFORE DELETE ON model_run_attempts
BEGIN SELECT RAISE(ABORT, 'immutable_model_run_attempt'); END;
-- A run's recorded evidence is what its attempts point at; it does not change afterwards.
CREATE TRIGGER immutable_model_run_evidence BEFORE UPDATE OF provider, model_string, input_sha, output_sha, input_json, output_json,
  tenant_id, model_id, version_id ON model_runs
BEGIN SELECT RAISE(ABORT, 'immutable_model_run_evidence'); END;
CREATE TRIGGER retained_replayed_model_run BEFORE DELETE ON model_runs
WHEN EXISTS (SELECT 1 FROM model_run_attempts WHERE parent_run_id = OLD.id)
BEGIN SELECT RAISE(ABORT, 'retained_replayed_model_run'); END;
