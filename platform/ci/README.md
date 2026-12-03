# Session 02 canonical CI (#67)

Current delivery starts from main `cc735f8`, including the accepted v1 service
contract, runtime configuration, fail-closed verifier and public simulation
boundary. `Platform / Required` compares each report to its own clean checkout
and requires the named test and command checks. Python reports the runner,
wire-contract and simulation-boundary suites separately. The existing security
and service-contract workflows retain their own triggers and checks.

Base: `1d24c7c4984c12434f51b5373958fff15a27c764`. Reconciled merged
#209 dependency remediation and #211 service contracts; inspected open #212.
The existing dependency-security and service-contracts workflows are preserved.
No maintained dependency lockfile, service-wire validator, API composition, DB
schema, financial implementation or runtime/layout configuration was replaced.

## Stable checks

- Platform / TypeScript: counted schemas, DB, API, calc and tool suites; unit run
  excludes the explicitly separate live HTTP integration; typecheck, lint, build.
- Platform / Python: CI-runner/service tests and the existing #211 conformance suite.
- Platform / Rust: locked SecAgg, verifier and service-contract tests plus clippy.
- Platform / Live contracts: builds/starts the real Rust verifier on an ephemeral
  local port, waits for readiness, runs the existing TypeScript HTTP integration,
  and terminates only the process it started. Simulation is not a genuine proof.
- Platform / Required: rejects failed/skipped jobs, missing/stale reports, mismatched
  source identities, zero/all-skipped tests or missing implemented security suites.
- Platform / Scheduled synthetic research: bounded ten-seed synthetic reference.
- Platform / Exact artifact release gate: fails with explicit missing-capability
  requirements; it cannot substitute a stub for genuine exact-artifact evidence.

All PRs run the canonical workflow so path-filtered required checks never remain
pending. Node 24.22.3 / pnpm 10.33.3 / Python 3.12.14 / Rust 1.91.1 are pinned.
Actions use verified commit SHAs, pnpm/Cargo use frozen/locked installs, and Python
uses fully pinned hash-verified wheels. Existing security/contract checks remain
independent requirements; the new summary does not claim to replace their results.

From platform/: `python ci/run.py <typescript|python|rust|contracts|research|release>`.
Install `ci/requirements.lock` with `pip install --require-hashes --only-binary=:all:`.
Reports in ignored ci-results/ contain source/runtime identity and actual counts;
only named normalized JSON summaries are uploaded for seven days. Raw test output,
private records/witnesses, credentials and application stores are not artifacts.
No shared cache, paid API or infrastructure is introduced.

## Handoff / external requirements

Session 01 owns the unmerged authentication, persistence, participant and atomic
acceptance suites. gates.json keeps them blocked until actual executable regressions
land. #211 owns gefi.contracts.v1; its adapters/vectors are consumed unchanged.
Full genuine proof acceptance remains with Session 04 and #75.

Local validation currently exposes two environment/product blockers: Google Fonts
is denied by the Cloud network policy; the merged service-contract BigInt literals
fail the web app's ES2017 typecheck target. Session 05 should align the web target
with the canonical platform runtime (ES2020 or later). These checks stay red; no
mock-font build, hidden skip or typecheck override is used.

GitHub API access is denied, so claims, PR creation and actual workflow run URLs
remain unavailable. Local executable reports and focused branches are supplied;
branch-protection activation must wait for observed real check names and outcomes.
The CI runner tests include a passing aggregate fixture and deliberate failures for
nonzero exit, missing executable/report, stale revision/source, absent named suite,
zero/skip-only collection and unavailable genuine-proof capability.

## Reconciled continuation and genuine native gate

Main 16a759a includes the web ES2020 target fix; the earlier ES2017 failure above
is historical and must not be carried forward as a current failed result without
rerunning it. #212 and #214 remain open; their dependency/runtime work is preserved.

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

A local dependency validation against Session 04's exact PR216 candidate 8d95acb
built a Linux wheel, passed its actual notice checker, 11 native adapter tests and
a genuine public proof/tampering fixture. That result explicitly has
sameCandidateCheckout=false. It cannot satisfy this application's release gate.
The record is compliance/evidence/linux-native-2026-12-01.json; no production,
private-round, DP, durable replay or financial approval follows. The initial
read-only uv-cache installation failure is retained separately, not hidden.
# Financial numerical conformance

The manual `financial` tier runs the available Session 03 stack's counted
TypeScript and Python suites, then writes all 17 owner fixture reports. To run
the same adapter from `platform/` after a frozen install:

```sh
GEFI_PYTHON=python3 pnpm --filter @gefi/api exec tsx ../../ci/financial-conformance.mts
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
