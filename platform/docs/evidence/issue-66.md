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
