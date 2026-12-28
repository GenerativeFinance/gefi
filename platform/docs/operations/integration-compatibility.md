# Combining changes safely (#1514)

Two pull requests can each pass and still break together. This page names the files where that happens, gives the compatibility check to run before a schema change is released, and records what waiting for CI costs today.

## Files that several changes edit

Counts are merges to `main` that touched the file between 13 and 23 December 2026. The owner column is the role that settles a conflict, not a person.

| File | Merges | Owner | After a conflict or a new entry |
|---|---|---|---|
| `ci/run.py`, `ci/aggregate.py` | 15, 7 | CI maintainers | Keep both suites. Run `ci/tests`. |
| `.github/workflows/platform-ci.yml`, `ci/merge-contract.json`, `ci/workflow-parity.json` | 7, 1, 0 | CI maintainers | A new job or step needs a row in the contract and, for the listed jobs, in the parity file. |
| `ci/browser/inventory.json` | 17 | Browser CI | Every `*browser*.mjs` needs one row. Run `ci/tests/test_browser_inventory.py`. |
| `docs/financial/model-evidence-register.json` | 9 | Financial validation | Regenerate it on the combined branch. Do not merge it by hand. |
| `ci/declared-version-replays.json` | 0 | Financial validation | A new declared version needs a row. |
| `packages/db/drizzle/` and its `_journal.json` | 4 | Database | Numbers are used once. The second change to merge takes the next number and updates the journal. |
| `apps/web/package.json`, `infra/docker/Dockerfile.web` | 14, 8 | Web | Keep both scripts, then rebuild. |
| `apps/web/src/lib/m8/template-coverage.ts` | 13 | Web | Keep both entries. |

**Rules**

1. One change at a time writes a shared file. Use a separate checkout for each branch.
2. Results apply to the exact commit they ran on. A merge from `main` or a new commit invalidates them.
3. Before merging several pull requests that touch these files, merge them into a disposable branch and run every test group there. Record the base, each head, the combined commit and the tool versions.
   `scripts/rehearse_combination.py` does the merge and the record, and names every test or inventory entry that the combination loses:

   ```bash
   python3 platform/scripts/rehearse_combination.py --base origin/main --head <branch> --head <branch> --out record.json
   ```
4. An inventory failure on the combined branch is fixed on the pull request that added the unregistered item. Never relax the expected list to pass.

The missing-owner case has a permanent test (#1712).

## Compatibility of a saved result

```bash
TEST_CASH_PYTHON=<reviewed python> platform/scripts/compatibility-rehearsal.sh <old platform/> <new platform/> <empty directory>
```

It creates cash results with the old API, applies the new migrations, reads the results with both versions, lets the old API write on the new schema, and returns to the new API. Each step is that version's own suite, which compares exact bytes, units, manifests and refusal codes. It takes under a minute. It exits 1 when the first step fails or an audit chain is broken. Read the list of failed tests yourself: a schema may refuse an old writer on purpose.

**Run of 24 December 2026.** Old: `main` at `a81d26931`. New: the branch of #1864 at `018c8e758`, with migration `0038_audit_chain`.

| Step | Result |
|---|---|
| 1. Old API creates results | 16 of 16 pass |
| 2. New API reads them after the migration | 10 of 11 pass |
| 3. Old API reads them after the migration | 7 of 10 pass |
| 4. Old API writes on the new schema | Refused: 15 of 16 fail, mostly with 503 |
| 5. New API returns after that rollback | 10 of 11 pass, 3 new events chained |
| Audit chain after steps 4 and 5 | Intact |

- Steps 2 and 5 have the same one failure. That test expects a chain that the new API wrote from the start. Events from the old API are sealed as history instead, and the verifier accepts them.
- **What a rollback means after migration 0038.** The old API still shows results. The database refuses its audit events, so every action that records one fails: runs, reviews, activations and exports. Nothing is lost and the chain stays whole, but customers cannot work until the new version is back. Undo a release with a forward fix, or restore the database copy taken before the migration.
- An earlier version of the migration let the old API write. All 16 write tests passed, and the audit chain of that organisation was broken for good. The refusal replaces that.

## What waiting costs

The last ten pull requests merged to `main` by 23 December 2026: #1776, #1403, #1402, #1842, #1790, #1840, #1800, #1792, #1485 and #837. "Run" is one `platform-ci` run.

| Measure | Median | Range |
|---|---|---|
| Runs per pull request | 5.5 | 1–16 |
| Final run, start to finish | 2.7 h | 0.2–3.7 h |
| Longest wait of one job for a runner in that run | 87 min | 0–174 min |
| Work in that run, all jobs added up | 39 min | 36–48 min |
| Longest single job | 15 min | 11–17 min |
| Finished green run to merge | 1.5 h | 0–11.6 h |

Of 74 runs, 30 passed, 11 failed and 33 were cancelled because a newer commit was pushed. One run was started again by hand.

The time goes to waiting for a runner, not to the checks. Fewer pushes help more than faster tests: collect fixes and push once. This sample does not support a change to the concurrency rule, which already cancels superseded runs.

## Not done

- **Staging.** Matching Pages, API, image and schema to a manifest, and interrupting a release, need the staging environment of #1283 and #1284.
- **The web client.** The rehearsal uses the API routes directly. It does not run an older web build against a newer API.
