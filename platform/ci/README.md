# Session 02 canonical CI (#67)

`Platform / Required` compares each report to its clean checkout and requires
the named test and command checks. Dependency-security and service-contract
workflows retain their own triggers and checks.

## Stable checks

- Platform / TypeScript: counted schemas, DB, API, calc, tools, web fixtures and
  real PostgreSQL checks, plus typecheck, lint and build. A PostgreSQL report
  listed in `POSTGRES_LIVE_CASES` (`run.py`) must name its database case as
  passed; the input check beside it does not count for it.
- Platform / Python: counted CI-runner, wire-contract, simulation-boundary,
  secure-aggregation transport (isolated and Packet strict mTLS), verifier
  wire-measurement and evaluation suites. The privacy accountant and its
  OpenDP mechanism run under their own CPython 3.11 hash-locked environments,
  named by `CI_ACCOUNTANT_PYTHON` and `CI_MECHANISM_PYTHON`; without them
  those two suites are blocked and the lane fails.
- Platform / Rust: locked SecAgg, verifier and service-contract tests plus clippy.
  Each test target in `rust_targets.py` must report a passing case of its own; a
  crate total does not cover a target that ran nothing.
- Platform / Live contracts: builds/starts the real Rust verifier on an ephemeral
  local port, waits for readiness, runs the existing TypeScript HTTP integration,
  and terminates only the process it started. Simulation is not a genuine proof.
- Platform / Required: rejects failed or skipped required jobs, missing or stale
  reports, mismatched source identities, incomplete collection, or missing
  named suites. Pull requests and pushes to main also require the financial
  receipt. Scheduled runs require the research receipt. Manual runs require
  receipts for the selected research, financial, genuine or release tier; a
  manual `pr` run requires the financial receipt as a pull request does.
- Platform / Financial fixture conformance: the financial tier below, on every
  pull request, push to main and manual `pr` or `financial` run.
- Platform / Scheduled synthetic research: bounded ten-seed synthetic reference,
  required on the schedule and manual `research` tier.
- Platform / Exact artifact release gate: fails with explicit missing-capability
  requirements; it cannot substitute a stub for genuine exact-artifact evidence.

All PRs run the canonical workflow so path-filtered required checks never remain
pending. Node 24.22.3 / pnpm 10.33.3 / Python 3.12.14 / Rust 1.91.1 are pinned.
Actions use verified commit SHAs, pnpm/Cargo use frozen/locked installs, and Python
uses fully pinned hash-verified wheels. Existing security/contract checks remain
independent requirements; the new summary does not claim to replace their results.

From platform/: `python ci/run.py <typescript|python|rust|contracts|research|financial|release>`.
Install `ci/requirements.lock` with `pip install --require-hashes --only-binary=:all:`.
Reports in ignored ci-results/ contain source/runtime identity and actual counts;
only named normalized JSON summaries are uploaded for seven days. Raw test output,
private records/witnesses, credentials and application stores are not artifacts.
No shared cache, paid API or infrastructure is introduced.

## Unique Vitest titles (enforced; owner decision open)

The full name of every Vitest test (its `describe` titles and its own) must be unique
within its file. Vitest allows a repeat, for example `it.each([1, 2])("works", ...)`,
but the reader in `run.py` then refuses the whole package and names the file and title:

    vitest_report_rejected: ambiguous Vitest assertion: <file> has a blank or repeated test name 'works'

To fix it, put a placeholder in the title (`"works for %s"`). The rule exists because a
row copied over a missing one looks the same as two tests that share a title. This
describes what CI does today. Whether to keep the rule is an owner decision in #1213;
allowing repeats would change `tests/test_vitest_evidence.py` and this section together.

## Test inventory difference (informational)

A lane report holds counts, so a deleted test lowers `collected` and `passed`
together and stays green. `python ci/suite_inventory.py diff <base> <head>`
lists, per measured group, the test files a change removes, renames or stops
collecting and the declared tests it removes; each side is a git revision, a
checkout directory or a saved inventory. It reads test declarations and each
revision's own `ci/run.py` statically, runs nothing, always exits 0 and is not
read by `Platform / Required`. There is no checked-in list of test names to
keep in step. It also inventories the suites `financial-conformance.mts`
selects for itself (`financial-typescript`, `financial-python`) and lists each
`research/` test file that no measured group collects, with the manual command
its README documents.

Five research test files are on that list. The four under
`research/cloudflare-*` are local trials that start `workerd`, and people run
them by hand. `research/reward-dispatch/case9_holdout_refusal_test.py` is a
read-only probe of `contribution-evaluation` for #90 that is also run by hand.
Everything else in `research/` is started by `RESEARCH_REFERENCE_SUITES`, which
the inventory reads as the groups `research-<name>-tests`.

Data-driven cases that only exist at run time are listed only on request:
`collect <checkout> --runtime` uses collection-only commands (`vitest list
--json` with the lane's excludes, unittest loader enumeration) and runs no test;
`--vitest-list GROUP=FILE` reads a saved listing. Every other group, and every
group of a git revision (the workflow step), is recorded as `not_enumerated`
with its reason, and cases are compared only where both sides were listed in
the same kind of environment (a test registered only with `DATABASE_URL` is
listed only where it is set). Listing the base tree on every change needs an
install and is left to the owner decision in #1224; the module docstring states
the limits.

## Optional GF-M66 host benchmark (#178)

The separate `Optional HFT benchmark` workflow is manual-only and defaults to
disabled. It uses the existing canonical runner and pinned #815 benchmark:

```sh
python ci/run.py benchmark --profile gfm66-exact-clock-benchmark-v1
python ci/run.py benchmark --profile gfm66-exact-clock-benchmark-v1 --enable-benchmark
```

The first command writes `not_run` / `skipped` / `unmeasured`, null performance
and no native artifact, without invoking a benchmark process. The second runs
the registered 432-event synthetic workload (three timing children, one separate
RSS child) and verifies the newly retained bytes with the existing readback.
Run and verification each have a 30-second process bound; each child has the
original 5-second bound. No throughput or memory performance threshold exists.

Each invocation retains its summary and any native artifact under a fresh
`ci-results/benchmarks/<profile>/<invocation>/`; `ci-results/benchmark.json` is
only the latest index. File checksums, exact source identity, workload/clock
profile, native environment and all original observations stay inspectable.
The manual job uploads both paths for seven days even when skipped or failed,
and labels measurement state in the job summary. Its five-minute timeout is
independent of required PR checks. No existing Required, PR or research-tier
lane depends on this benchmark. Ordinary collected tests use fixed contract
fixtures, not host timing. See [scope, reproduction and actual results](../evaluation/GFM66-BENCHMARK-LANE.md).

## Handoff / external requirements

The required PostgreSQL fixtures exercise authorization, identity,
contribution, persistence, native verification and acceptance. See
`gates.json` for the remaining application and exact-release requirements.
Repository enforcement of the observed check identities is tracked separately
under #89.

Runner tests cover passing receipts and deliberate failures for missing or
failed jobs, omitted reports and suites, stale source identities, empty or
skipped collection, and unavailable genuine-proof capability.

## Reconciled continuation and genuine native gate

The manual `genuine` and `release` tiers require four same-commit native jobs
in Platform / Required. The Python wheel gate uses pinned upstream Rust 1.85.1.
The service gates use Linux and Rust 1.91.1 to exercise kernel resource limits,
PostgreSQL-authorized artifact consumption, and durable job fencing, cancellation
and recovery. The PR and scheduled profiles retain their existing job sets.
The independent focused service workflows remain available.

The required check uses the jobs' actual conclusions, observed counts, source
revisions and retained proof and receipt digests. The normal service and the
feature-only workload fixture are built separately. The release tier also
requires an inspection of the actual normal service package and runs its
tamper tests. Inspection currently records blocked software rights. Separate
release assessment still requires exact-candidate authorization, runtime
configuration and restore and rollback evidence.

The `genuine` job also counts the upstream aggregate reference fixture (#78)
with `ci/aggregate_fixture_gate.py`. It builds `fzkml-aggregate-demo` with
`--locked` from the same pinned upstream checkout and runs
`services/secure-aggregation/research/run_fixture.py`. This is a
single-process fixture: every role runs in one native process on the public
synthetic inputs, and the independent reference is 36/4 = 9. A missing binary,
a failed native run or any field that differs from the reference fails the job,
and the report names each differing field with its expected and observed value.
The result is uploaded as `aggregate-fixture-<sha>`. It is not a network,
separated-process, privacy or production result.

The evidence readers (`ci/native_profiles.py`, `ci/recovery_profile.py` and
`ci/aggregate_fixture_gate.py`) refuse a record that contradicts itself and put
the refused fact in the check's `reason`, for example
`phase_step_mismatch:2-rollout-and-recovery`, `binary_sha256_mismatch` or
`package_python_cases_missing:<case>`. Expected case IDs are read from the
candidate's own suites: `services/zk-verifier/distribution/test_package.py`
and `candidate.test.mts` for the distribution inspection, the admitted-artifact
consumer for its own cases, and the drill suite for the four procedure
receipts. A case added to a suite is therefore required of the next record
without a second list to update. The recovery reader rechecks the saved
revisions, restored-state digests, access outcomes, controlled fault status and
audit continuity. The aggregate gate hashes the binary and the native report
itself. The admitted-artifact reader requires one verifier dispatch per case
that reaches native verification. The distribution inspection still has to
record blocked software rights to be counted.

A local dependency validation against Session 04's exact PR216 candidate 8d95acb
built a Linux wheel, passed its actual notice checker, 11 native adapter tests and
a genuine public proof/tampering fixture. That result explicitly has
sameCandidateCheckout=false. It cannot satisfy this application's release gate.
The record is compliance/evidence/linux-native-2026-12-01.json; no production,
private-round, DP, durable replay or financial approval follows. The initial
read-only uv-cache installation failure is retained separately, not hidden.
# Financial numerical conformance

The `financial` tier (every pull request and push to main, or a manual
`financial` dispatch) counts the Python owner-evidence tests and both
TypeScript admission suites individually (after regenerating the ENG-28
snapshot handoff, whose suite reads it), then runs the calc and quant
conformance suites and writes their owner fixture reports. The normalized
receipt records all five counts and the candidate identity. Run the same
gate from `platform/` after a frozen install:

```sh
python ci/run.py financial
```

The runner requires a clean candidate and a fresh output directory. The default
is `ci-results/financial-conformance`. Supply an absolute directory as an
optional argument to retain multiple attempts. Missing model source or fixtures,
zero tests, failures, skipped tests, wrong source/algorithm identities or
inconsistent currency precision fail the lane. The TypeScript suite includes
the owner's Python parity assertion. The published summary reports the two
suite counts individually.

The manifest records the original fixture digest, source tree, runtime and
approved component ID. The existing #73 envelope records synthetic fixture
evidence by receipt. Its metric counts fixture cases. The original reports
preserve minor-unit strings, exact ratios and unavailable states and remain in
the run directory. The financed startup and sparse dated IRR profiles have
distinct algorithm IDs and declared nested currency/precision fields. Their
reports retain accrued and paid liabilities, default-truncated horizons, all
root alternatives, tagged IRR states and decimal-only rates. CI publishes only
the manifests, evidence and receipt metadata in `summary.json`. Catalogue experiments and proof/privacy remain
`not_run`. API migration and model-specific experiment acceptance have their
own gates.

The financial tier retains the 17 component receipts and adds a separate
receipt for the complete Session 03 owner queue (39 components, 154 fresh
full-observation replays). It checks the historical publication, execution SHA
and retained fixture bytes and runs the current candidate's replay driver.
Monetary units, missing values and unavailable outputs remain in their
original observation bytes. The full GF-M experiments remain `not_run`.

The financial tier verifies the delivered workbook and historical provenance.
For a fresh independent spreadsheet run, use a clean checkout, the recorded
LibreOffice executable, and a Node modules directory containing the spreadsheet
builder. This optional command recalculates all ten input variants, checks the
formula digest, and retains the recalculated files beside the JSON receipt.

```sh
python ci/financial_owner_evidence.py --out /tmp/owner-financial-run/receipt.json \
  --soffice /path/to/soffice --node-modules /path/to/node_modules
```


The financial tier registers separate evidence plans and receipts for the
published 154-output, 39-component study and the extended 194-output,
44-component study. The extended receipt retains complete input and result
observations, including unavailable results and blocked sensitivity cells.
Both runs use the candidate's actual replay implementation and check the
versioned owner receipt. Retained workbook comparisons carry their original
LibreOffice and source identity. The extended job does not run LibreOffice.
The published study's optional fresh workbook command remains separate.

## CI mutation check (informational, #1235)

`ci_mutation.py` applies each seed in `ci-mutation-seeds.json` to a scratch copy, runs only that seed's test
command on a clean and a warm copy, and reports `killed`, `survived`, `not_run` and `error` separately; `not_run`
and `error` never count as killed. The seed list is **proposed**, not agreed. It exits 0 unless `--strict` is
given, and it is not part of `Platform / Required`. The proposed workflow job and the open retention and schedule
decisions (#970, #971) are in `../docs/ci-mutation.md`.
