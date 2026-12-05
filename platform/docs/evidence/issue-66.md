# Session 01 financial tool returned evidence

Tested implementation: `d4610c58e0e914f07199ac58717813f7d8b7149b`.
The branch stacks #59/#58/#63 and preserves the existing deterministic finance
engine. No Cloudflare authentication, native crypto or frontend implementation was
rewritten. All results are local, with injected identity-verifier fixtures and
real PostgreSQL 17.12.

- `pnpm --filter '@gefi/api...' typecheck`: passed.
- `pnpm test`: **204 actual tests passed** (130 schemas, 2 database schema, 2 calc,
  23 tool, 47 API). Unconfigured integration/service tests were skipped there.
- `bash scripts/test-persistence.sh`: **42 actual PostgreSQL tests passed**:
  3 persistence/concurrency, 21 authorization, 5 signed contribution, 11 tool
  lifecycle, 1 base restored-state comparison and 1 tool restored-state comparison.
  The script also typechecks cross-package integration code, restarts PostgreSQL
  and prints all 6 migration hashes. Node 24.22.3, pnpm 10.33.3, Vitest 4.1.12.

The tool fixture uses two tenants and independent writer/reviewer identities. It
checks concurrent idempotent proposal/application, review separation, changed input,
model-version CAS, reviewer membership removal, persisted cancellation, actual JSON
retrieval/digest/byte length, cross-tenant denial, malformed/adversarial/unsupported
external-action input, resource rejection telemetry, immutable artifact/proposal
history and database digest enforcement. A repository reconnect verifies reload;
database restart and dump/restore retain the accepted history and exact bytes.

Initial fixture failures were diagnosed: the unsupported tool correctly returned
404 rather than the fixture's expected 403. The assertion was corrected to the
closed-enum route contract and the complete gate passed. No authorization check or
validation assertion was disabled.

[Types](issue-66-types.txt) · [Full suite](issue-66-unit.txt) ·
[PostgreSQL/migrations/recovery](issue-66-postgres.txt).

[Remaining integration requirements](../financial-tool-lifecycle.md) include #65's
financial semantics, Session 02's authoritative contracts, the private #210/#69
identity/runtime bridge, real verification context and production recovery/quota
policy. No live OAuth, genuine proof, Parquet bytes, external payment or deployment
was tested or claimed. Refs #66; no issue closure.

Participant credential follow-up `1164404b5a1a11fb977df372c93baee1f0eaf4a6`
backports #63's signature-before-expiry and non-enumerating missing-round behavior,
plus the 16-KiB federation transport cap. API dependency typechecks passed, 47 focused
API tests passed (1 optional live Rust check skipped), and all 42 PostgreSQL tests
passed again. Logs are `issue-66-api-followup.txt` and `issue-66-postgres-followup.txt`.
Merge `8b05c9b` brings in parent evidence only, with no source differences from this
follow-up. The 204-test full-suite checkpoint above remains separately identified.

## Canonical Node and PostgreSQL rerun

The reconciled #63 stack passed API and DB typechecks, 56 API tests
and 48 PostgreSQL 17.12 checks, including 12 tool lifecycle and restored-artifact
checks. The separate Rust HTTP case was reserved. The full tested source SHA,
commands and all six journal rows are in
[the retained transcript](issue-66-canonical-postgres.txt).

## S16: project boundary, lifecycle through the API process, restore

**Question.** Can an organization member without access to Project B retrieve or
change a Project B financial artifact? On `main` at `bffe5235` **yes**: the tool,
change, artifact and model routes checked organization membership and role only,
and financial models had no project. An analyst granted only Project A listed,
read, exported, proposed against and (after an admin's approval) applied a change
to a model bound to Project B, moving it to v2. A user whose grants were all revoked
kept reading and re-exporting their artifacts.
[Probe](issue-66-s16/probe-on-main-bffe5235.test.ts.txt) ·
[results](issue-66-s16/probe-on-main-bffe5235.json).

**Fix.** `models.project_id` (migration 0022) plus one shared check,
`financialProjectAllowed` beside `resolveProjectGrants`, applied to every financial
route. Details in [the lifecycle doc](../financial-tool-lifecycle.md#project-boundary-s16).
`add_assumption` now rejects non-numeric values for the engine's numeric inputs.

**Evidence** for tested commit `9418247a` from `scripts/test-persistence.sh`, run
against a disposable PostgreSQL 16 with the commands in [run.txt](issue-66-s16/run.txt).
All 17 suite phases passed: 6 + 1 restore in the new `tests/tool-projects.test.ts`,
the 11 + 1 existing tool checks, and every other phase unchanged. The run's
recorded decisions are in [tool-projects.json](issue-66-s16/tool-projects.json)
and [tool-projects-restored.json](issue-66-s16/tool-projects-restored.json).

- Matrix: Project A and B members are authorized. 36 same-organization,
  different-project probes (analyst, Project A owner, organization owner without
  grants) and 5 foreign-organization probes, one of which reuses the project id,
  return 404. Forged role/tenant headers against the victim tenant return 403.
  Six probes by a user revoked after creating an artifact return 404. Durable state
  is byte-for-byte unchanged after each group. A revoked reviewer blocks
  application with 409 `reviewer_authority_changed`.
- Lifecycle: an analyst proposes a `monthly_burn` change with a source reference.
  An owner approves it (self-approval is 403). Two concurrent applies return one
  identical result, one model version and one audit event. The API process is then
  restarted with a new PID. The change reopens with actor, reviewer, reason,
  source, expected version and result. Version snapshot and export bytes hash to
  the receipt and to the stored digest.
- Stale: a proposal approved against v3 after another change produced v4 returns
  409 `stale_model_version`. It stays `approved`, the value is unchanged, and no
  state changes.
- Invalid numeric input (missing, text, negative, overflow to Infinity, non-JSON)
  returns 400. Rejections are audited without the body, and no state changes.
  `calculate_runway` is refused earlier, with 409 `exact_cash_context_required`.
- A retrieved document asking to approve, escalate, move projects, exfiltrate or
  pay is stored and returned as data. Acting on it returns 403/404/400, the named
  change stays `proposed`, the role stays analyst, and no state changes.
- Restore: after a PostgreSQL restart and a `pg_dump`/`pg_restore` into a new
  database, a new API process serves the same applied change and identical export
  bytes. Project B and revoked readers still get 404.

Not tested here: Docker `postgres:17` (CI runs it), the deployed identity Worker
(a socket relay supplied fixture identities), and `test-privacy-ledger.sh`, which
needs the external accountant checkout.
