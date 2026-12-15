-- #1218: read-only exception query. Passed exact replays stored without a runner identity.
-- Such rows can exist only in a D1 database that had 0005_model_run_attempts.sql applied before
-- 0006_exact_replay_runner_identity.sql. The table is append-only, so a row found here is reported, never corrected or
-- reclassified by this query. See README.md in this directory for when and how to run it and what to record.
SELECT id, parent_run_id, tenant_id, mode, status, original_provider, original_model_string,
       runner_provider, runner_model_string, output_sha = original_output_sha AS output_matches_original, created_at
FROM model_run_attempts
WHERE status = 'passed'
  AND (runner_provider IS NULL OR trim(runner_provider) = ''
       OR runner_model_string IS NULL OR trim(runner_model_string) = '')
ORDER BY created_at, id;
