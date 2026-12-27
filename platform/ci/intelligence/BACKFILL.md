# Historical backfill checkpoints (#1613)

Contract `gefi.ci-intel.backfill-checkpoint.v2`. Code: `platform/ci/intelligence/backfill.py`, which is stdlib only. Parent: #1594.

## Purpose

A backfill walks historical CI artifacts and passes each one to a processor, for example the trusted collector from #1614 or #1664. The walk can stop at any point (a crash, a cancellation or a `limit`). When it resumes, it does not:
- process anything twice;
- count a refusal as done;
- trust a checkpoint that was edited, belongs to another repository or was written by another ingester revision.

This module makes no network call and creates no schedule or workflow. The caller supplies the descriptors and the processor.

## Inputs

**Descriptors**: `{repository, run_id, run_attempt, sha, created_at (YYYY-MM-DDTHH:MM:SSZ), artifact_id, artifact_digest (sha256:<hex>)}`. `repository`, `sha`, `run_id` and `run_attempt` follow the #1609 attribution (`intelligence/manifest.py`): `sha` is 40 lower-case hex, `run_id` a decimal string with no leading zero, and `run_attempt` an integer from 1 to 1000. A descriptor that fails validation goes to `rejected`, keyed by its own digest, with a reason. It is never processed.

The rejection reasons are:
- `descriptor_not_object`
- `repository_mismatch`
- `run_id_invalid`
- `run_attempt_invalid`
- `sha_invalid`
- `created_at_invalid`
- `artifact_id_invalid`
- `artifact_digest_invalid`

**`Binding(repository, ingester_revision, process_contract)`**: this is stored in the checkpoint. A resume with any of the three changed is refused (`checkpoint_binding_mismatch`, naming the fields that changed). Either restore the matching revision, or start a new checkpoint file on purpose.

## Behaviour

| Concern | Rule |
|---|---|
| Order | Items run by `(created_at, run_id, run_attempt, artifact_id)`, whatever order the input arrives in. `run_id` is compared as a number, so run 9 comes before run 10, and `cursor` stores it as a number. `cursor` records the largest key that is done. An item that arrives later, behind the cursor, is still processed. |
| Idempotency | The key is `run_id/run_attempt/artifact_id`. A key already done with the same digest is a `duplicate`. A changed digest or commit conflicts with the first one in any retained state, including failed and dead-lettered items. The replacement never reaches the processor. |
| Outcomes | Only a processor `status` of `collected` or `duplicate` marks an item `done`. Failed items retain their attempt count and a stable code. The checkpoint accepts reason codes from the collector vocabulary and omits arbitrary diagnostics and exception text. |
| Retries | A failed item is retried on a later run, also when it is listed twice in one run. After `max_attempts` (default 3) it moves to `dead_letter` and is not retried automatically. The attempt is saved before the processor runs, so an item that kills the process is dead-lettered as `process_lost`. |
| Completeness | `complete` is true only when at least one valid descriptor was listed and nothing is failed, dead-lettered, rejected, in conflict or remaining. |
| Crash safety | The checkpoint is saved after every item: written to a temporary file in the same directory, fsynced, then moved into place with `os.replace`. If the write fails, the previous file stays intact and no temporary file is left behind. |
| Integrity | `checkpoint_sha256` covers the rest of the body. An edited file is refused (`checkpoint_tampered`), and so is a resealed file with the wrong shape (`checkpoint_shape_invalid`). `checkpoint_not_json` and `checkpoint_contract_mismatch` are also refused before anything is processed. |
| Completeness | `summary.complete` is true only with no failed, dead-letter, conflict, rejected or remaining items. |

## Checkpoint document

The checkpoint is a JSON object with these keys:

```
{contract, binding{repository, ingester_revision, process_contract}, max_attempts, cursor, runs,
 done{key: {artifact_digest, sha, created_at, status}}, failed{key: {artifact_digest, sha, attempts, reason}},
 dead_letter{...}, conflicts{key: {kept, seen}}, rejected{sha256:<descriptor digest>: reason}, checkpoint_sha256}
```

## Tests

Run from `platform/ci`:

```bash
python3 -m unittest tests.test_intelligence_backfill
```

The 24 tests cover:
- order and tie-breaking, including run 9 before run 10;
- resuming after a simulated crash, without reprocessing;
- limits;
- late items;
- duplicates in one input and across runs;
- a digest conflict that keeps the original;
- refusal, quarantine and missing outcomes not counting as done;
- retry, then dead letter;
- rejected descriptors, and agreement with the #1609 attribution rules;
- tampering, a stale ingester revision, a repository change and a processor-contract change;
- malformed checkpoints;
- an atomic write that fails partway.

The tests are in `platform/ci/tests/test_intelligence_backfill.py`, so the existing hosted `python-ci-tests` check discovers them. No workflow, check name or aggregate changes.

## Rollback

The change adds new files only, and nothing imports them. To roll back, delete `backfill.py`, `BACKFILL.md` and `platform/ci/tests/test_intelligence_backfill.py`. Checkpoint files live wherever a caller chose to put them. This change creates none in the repository.

## Limitations

- `done` grows with the history it covers. A real deployment should bound each checkpoint to a time window. There is no compaction yet.
- One writer per checkpoint file is assumed. There is no file lock, so concurrent backfills need separate files or an external lock.
- v2 aligned the descriptor with #1609: `head_sha` became `sha`, `run_id` became a decimal string, and `run_attempt` is capped at 1000. A v1 checkpoint is refused with `checkpoint_contract_mismatch`; none was written outside tests.
- The only run against real history is the one below. It wrote to a scratch folder and stored nothing.

## Run against real history (24 December 2026)

A driver outside the repository passed GitHub's artifact listings to `backfill.run`, with `collector.collect` as the
processor. It sent no credential of its own and read only `platform-intelligence-*` records.

| Set | Listed | Collected and verified | Not reachable |
|---|---|---|---|
| Latest 100 records of each lane | 400 | 33 | the rest |
| Records of the last 70 failed runs | 279 | 52 | 227 |

- "Not reachable" means a storage host that the machine's network policy blocks. The driver did not contact those hosts. The items stayed
  `failed`, and those tried three times moved to `dead_letter`. The backfill reported `complete: false`.
- The first set was killed in the middle of an item and resumed. That item counted as `process_lost`. No collected
  artifact was downloaded again.
- In 81 of 85 records the manifest names a temporary merge commit and GitHub's metadata names the branch head. A direct
  comparison refuses them. `built_commit.expected_sha` states the only accepted relation. With it, every manifest was
  `verified`.
- 13 of the 52 records from failed runs hold a failure. They have two fingerprints: one test failed in 9 runs and another in 4.
  Recomputed fingerprints match the published ones.
- The second one's message was only `|-`, the marker of a multi-line error. `failures.tap_failure` now keeps the text,
  so multi-line Node errors get a new fingerprint from this change on. Old records keep theirs.
