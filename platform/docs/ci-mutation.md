# CI mutation check (#1235): runner, proposed job and open decisions

Status: **informational and proposed**. The runner and its seed list are in the repository. No workflow runs
them yet, and nothing here is part of `Platform / Required` or any ruleset. The seed list is a **proposed**
default, not an agreed one: #1235 leaves the choice of assertions and their owners to the owner.

## What is in the repository

- `platform/ci/ci_mutation.py`: a standard-library runner. For each seed it copies the paths the seed list names
  into a scratch directory, applies one exact textual edit there (never in the checkout), runs only that seed's
  test command with a per-mutant timeout inside an overall budget, and classifies the result.
- `platform/ci/ci-mutation-seeds.json`: the seed list (`"status": "proposed"`). Each entry names its file, the
  exact text it replaces, its test command and group, the tests expected to fail, an owner (currently
  `unassigned`) and what it is expected to do (`killed`, or `survived` with an `accepted_reason`). Changes to this
  file are reviewed like code.
- `platform/ci/tests/test_ci_mutation.py`: fixture tests for the runner, collected by `python-ci-tests`. They
  include a check that every seed in the real list still applies exactly once.

### Outcomes

| Outcome | Meaning |
|---|---|
| `killed` | The test command failed on the mutant and every expected test was reported failing by exact name. |
| `survived` | The test command passed on the mutant. An entry with an `accepted_reason` is listed as an accepted survivor in every report. |
| `not_run` | Nothing was measured. Reasons: `budget_exhausted`, `prerequisite_missing` (with what is missing), `mutant_did_not_apply:occurrences=N` or `:file_missing`, `baseline_failed`, `prior_restore_failed`. |
| `error` | The runner could not verify the result: `timeout` (per-mutant limit reached), `restore_failed`, `infra_exit_code:N` (for example unittest's 5, "no tests ran"), `runner_exception:...`, or `expected_test_failures_unverified` (nonzero exit without every named failure). |

`not_run` and `error` are counted separately per cache state and in the totals. They are never counted as
`killed` (#967: absent evidence is not a pass). A run is `completed` only if every result is `killed` or
`survived` and the source checkout is unchanged.

The unmutated baseline runs first for each test command and cache state. If it fails or times out, every mutant
using that command is `not_run` with reason `baseline_failed`.

### Clean and warm

- `clean`: a fresh scratch copy per mutant, and a fresh one for the baseline, with no Python bytecode written.
- `warm`: one scratch copy for the baseline and all mutants. After each mutant the file is restored byte for byte
  with its original mtime, and its sha256 is checked. A failed restore is an `error` for that mutant, and every
  later mutant in that copy is `not_run` with `prior_restore_failed`.

Each mutant is written with an mtime that no earlier write in the copy used. Without this, two mutants of the same
size written in the same second let Python's bytecode cache run the first mutant's `.pyc` for the second. The
fixture tests caught this: a surviving mutant was reported `killed` in the warm state.

These are the runner's own clean and warm states: they cover the scratch tree and Python bytecode. They do not
yet decide what a warm *dependency* cache means for Platform CI (open decision 2 below). Installed dependencies
named under `link` are symlinked into the copy, not copied, and never mutated.

### Exit status

The runner always exits 0, including when the seed list cannot be read. `--strict` exits 1 when the run is
incomplete, an outcome differs from what the seed expects, or the source changed. `--strict` is for local use; it
must not be wired into `Platform / Required`.

### Usage

```
cd platform
python3 ci/ci_mutation.py --output /tmp/ci-mutation.json            # both cache states, budget 600 s, timeout 120 s
python3 ci/ci_mutation.py --cache warm --seed provenance:recovery-receipt-phase-binding
python3 ci/ci_mutation.py --previous last-report.json                # carries the age of the last successful run
```

## Measured run (local, 2026-12-14)

Base commit `7ea8ec5531817c3022e870ff180d952d09533ff6`, both cache states, budget 300 s, timeout 60 s. The whole
run took 8.4 s. The source checkout was unchanged afterwards (`source_unchanged: true`). Node dependencies were
not installed locally.

| Seed (all `proposed`) | Kind | clean | warm | Expected |
|---|---|---|---|---|
| `boundary:gfm-report-detail-count-upper-bound` | boundary | not_run (prerequisite_missing: `apps/api/node_modules/.bin/tsx`) | not_run (same) | killed |
| `authorization:pages-preview-pr-trailer-binding` | authorization | killed (named test failed) | killed (named test failed) | killed |
| `authorization:pages-decide-pr-trailer-duplicate` | authorization | survived | survived | survived (proposed acceptance) |
| `provenance:recovery-receipt-phase-binding` | provenance | killed (both named tests failed) | killed (both named tests failed) | killed |
| `control:comment-only-edit` | control | survived | survived | survived |

| Cache | killed | survived | not_run | error |
|---|---|---|---|---|
| clean | 2 | 2 | 1 | 0 |
| warm | 2 | 2 | 1 | 0 |
| total | 4 | 4 | 2 | 0 |

No seed differed between the cache states. The run is not `completed` because the boundary seed was not run.

Finding: the issue suggested "a mirror's `GeFi-Preview-PR` trailer must equal the PR" as the authorization seed.
That binding exists twice in `verify_preview.py`. Removing it from `verify()` is killed by
`test_receipt_staged_for_another_pr_is_ignored`. Removing only the copy in `decide()` survives
`test_pages_verify.py`, because `verify()` already refused the receipt before calling `decide()`. The seed list
records this as a survivor with a *proposed* reason. The owner decides whether to accept it or to add a test that
calls `decide()` directly.

## Required's own assertions (S02, 2026-12-15)

Nine seeds were added for the assertions `Platform / Required` rests on. Each names an `assertion` area:
`lane-gate` (`lane_gate.py`), `aggregate-decision` (`aggregate.py`) or `evidence-check` (`run.valid_counts` and
`aggregate.classify`). Their commands run one module, or named tests in it with unittest's `-k`, so they do not
depend on parts of the checkout the seed list does not copy. The tests in `test_ci_mutation.py` now also check that
every Python command passes unmutated in a scratch copy of the seed list, and that every named failing test and
every `-k` filter exists in the module its command runs.

The same run found that the copy list left out `platform/packages/db/drizzle`, which
`test_contradictory_evidence.py` reads. Every seed on that command, including the no-op control, was `not_run`
(`baseline_failed`). It is now copied.

Measured locally on base `49803a8932c1f57b92a8af2047cb36ede35c4fba`, both cache states, 14.1 s, source unchanged:

| Seed | clean | warm | Expected |
|---|---|---|---|
| `provenance:lane-report-run-attempt-binding` | killed | killed | killed |
| `authorization:lane-changes-recomputed` | killed | killed | killed |
| `evidence:lane-absent-evidence-named` | killed | killed | killed |
| `equivalent:lane-applicable-failed-job` | survived | survived | survived (proposed: equivalent mutant) |
| `provenance:aggregate-dirty-report` | killed | killed | killed |
| `evidence:aggregate-measured-checks-present` | killed | killed | killed |
| `boundary:aggregate-containers-not-affected-reason` | killed | killed | killed |
| `boundary:evidence-skipped-tests-are-not-a-pass` | killed | killed | killed |
| `evidence:classify-absent-prefixes` | killed | killed | killed |
| `provenance:recovery-receipt-phase-binding` | killed | killed | killed (was not_run: copy list) |
| `control:comment-only-edit` | survived | survived | survived (was not_run: copy list) |

Totals over both cache states: 20 killed, 6 survived, 2 not run, 0 errors. The 2 not run are the TypeScript
boundary seed: its baseline needs a full checkout and installed packages, which this local run did not have. Nothing
differed between the cache states. `evidence:lane-absent-evidence-named` is killed only by
`LeafReportTests.test_an_applicable_missing_result_is_absent_evidence_not_a_failure`; the `assess` tests alone do not
pin the absent-evidence branch.

For a reader who wants three words: `killed` is caught, `survived` is not caught, and `not_run` or `error` is
uncertain. Uncertain is never counted as caught.

## Proposed workflow job (not added)

This is a proposal only. No file under `.github/workflows` is changed by this work. A separate workflow keeps the
job clear of `Platform / Required`'s aggregation (#1235 owner decision 3).

```yaml
# .github/workflows/ci-mutation.yml  (PROPOSED, not committed)
name: CI mutation check (informational)
on:
  schedule:
    - cron: "OPEN: see decision 5 below"     # #1235 proposes weekly
  workflow_dispatch: {}
permissions:
  contents: read
concurrency:
  group: ci-mutation
  cancel-in-progress: false
jobs:
  mutation:
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@<pinned sha>    # pin as in action_pins.py
        with:
          persist-credentials: false
      - uses: actions/setup-python@<pinned sha>
        with:
          python-version: "3.12.14"
      # Needed only for the TypeScript boundary seed; without it that seed is reported not_run.
      - uses: actions/setup-node@<pinned sha>
        with:
          node-version: "24.22.3"
      # Install pnpm the way platform-ci.yml does, then:
      - run: pnpm install --frozen-lockfile
        working-directory: platform
      - name: Run seeded mutants (informational, never fails the job)
        working-directory: platform
        run: python3 ci/ci_mutation.py --cache both --budget 1200 --timeout 300 --output "$RUNNER_TEMP/ci-mutation.json"
      - name: Check the checkout is byte-identical to the base commit
        run: git diff --exit-code && test -z "$(git status --porcelain)"
      - uses: actions/upload-artifact@<pinned sha>
        with:
          name: ci-mutation-report
          path: ${{ runner.temp }}/ci-mutation.json
          retention-days: OPEN   # see decision 4; not retained evidence, not an uploaded lane result
```

Not in this proposal: `--strict`, any `needs:` from or to `Platform / Required`, any ruleset entry, any write
permission, any deployment.

## Open decisions for the owner

Retention and schedule policy are tracked under #970 and #971. Nothing below is decided here.

1. **Seeds and owners** (#1235 decision 1). The list is `proposed`. Which entries to keep, who owns each, and
   whether `authorization:pages-decide-pr-trailer-duplicate` is an accepted survivor or needs a test.
2. **What "warm" means for Platform CI** (#1235 decision 2). The runner's warm state reuses one scratch tree and
   its bytecode. Whether warm should also mean a restored pnpm store or `actions/cache` (options a, b or c in
   #1235) is open. Platform CI's own caching is unchanged either way.
3. **Where the job lives** (#1235 decision 3): a separate workflow (as proposed above) or a job in the weekly
   scheduled research run of `platform-ci.yml`.
4. **Artifact retention** (#970). Whether the report is uploaded at all, for how many days, and whether a run's
   report is kept so the next run can pass it as `--previous` (which is how the age of the last successful run is
   shown). The report must not be written under retained evidence or uploaded lane results.
5. **Schedule and its reliability** (#971). Weekly is proposed by #1235, but the day and time, and how a schedule
   that silently stops is noticed (the report's `last_successful_run_at` and
   `previous_successful_run_age_seconds` need a previous report to compare against), are open.
6. **Follow-ups** (#1235 decision 4): an issue per surviving entry, a line on #971, or a comment on the owning
   issue. The runner only reports; it files nothing.
7. **Gating** (#1235 decision 5). None is proposed. `--strict` exists for local use only.
