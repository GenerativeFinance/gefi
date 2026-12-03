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
