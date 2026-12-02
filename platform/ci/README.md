# Session 02 canonical CI (#67)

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

Manual tier `genuine` (also required by `release`) runs the actual Session 04
builder/test/fixture when present in the selected candidate. It uses the separate
upstream Python 3.11.14 / Rust 1.85.1 / uv 0.9.11 / maturin 1.8.3 CPU profile, not
GeFi's newer Rust profile. Missing implementation/wheel, zero tests, skips or
unavailable backend fail. No fixture bytes or keys are replaced by mocks. Only a
normalized native summary is uploaded; private data/witness/key material is not.

A local dependency validation against Session 04's exact PR216 candidate 8d95acb
built a Linux wheel, passed its actual notice checker, 11 native adapter tests and
a genuine public proof/tampering fixture. That result explicitly has
sameCandidateCheckout=false. It cannot satisfy this application's release gate.
The record is compliance/evidence/linux-native-2026-12-01.json; no production,
private-round, DP, durable replay or financial approval follows. The initial
read-only uv-cache installation failure is retained separately, not hidden.
# Session 04 public research jobs

The schedule and manual `contributions` tier run the published held-out
contribution adapter with CPython 3.11.14. Locally, run
`python ci/research_components.py contributions` from `platform/` after the
frozen Node install. The normalized report includes the adapter's collected
test counts and requires passing source-bound evidence with proof and privacy
both `not_run`.

The manual `transport` tier first generates and verifies a public numeric
proof with the existing genuine native gate. It passes that job's exact proof
and report to `python ci/research_components.py transport --fixture PATH
--native-report ci-results/native.json`. The transport report records the
policy tests, live mTLS case count, proof digest and the blocked protected pilot.

The manual `privacy-accounting` tier installs the accepted #217 wheel lock into
a fresh CPython 3.11.14 environment. From `platform/`, run
`python ci/privacy_accountant.py --adapter /absolute/accountant-reference.py`
with the original adapter from Session 01 commit `0905e70`. The runner verifies
its SHA-256, counts the accountant's unit tests, and invokes the owner handoff
against the public synthetic corpus. The handoff must also observe a blocked
result when the actual dependency is absent, even for an empty history.
The published report contains counts and digests. Sampler and release gates
continue to require their own evidence.
