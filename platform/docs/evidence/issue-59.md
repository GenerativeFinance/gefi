# ENG-02 returned evidence — session 01

Tested on 1 December 2026 at implementation revision
`8bf4449a8ef3683bb2a9c7729377bc3326c3bc74`, based on current main
`1d24c7c4984c12434f51b5373958fff15a27c764` (merged #209 and #211), in isolated
worktree `/workspace/gefi-s01-59`, branch `codex/s01/59-durable-persistence`.
The tested implementation bytes are identified in [issue-59-source.sha256](issue-59-source.sha256),
relative to `platform/`. This is local validation, not remote CI or deployment.

Environment: Node 24.22.3, pnpm 10.33.3, PostgreSQL **17.12**
(`Debian 17.12-1.pgdg13+1`, x86_64). Isolated source database: `gefi_test`;
restored database: `gefi_restored_test`. API process ports: 18871 and 18872.
The disposable container and fixture dump were removed after validation.

| Check | Outcome |
|---|---|
| Workspace `pnpm test` | 161 actual tests passed; 4 database integration tests and 1 Rust HTTP test skipped without service URLs; placeholders are not counted |
| API dependency `pnpm --filter '@gefi/api...' typecheck` | Passed |
| Workspace `pnpm typecheck` | Failed in frontend: ES2017 target with shared-contract BigInt literals from #211; no frontend edits in this slice |
| API `pnpm --filter @gefi/api build` | Passed (TypeScript check, per package build script) |
| `bash scripts/test-persistence.sh` | Passed: 3 live PostgreSQL integration tests plus 1 restored snapshot test |
| Prior-schema migration / repeat application | Passed with existing organization, model and zero-spend budget; migrations recorded exactly once |
| Two independent API processes | Shared new/existing models with mixed-case tenant UUIDs and a REPEATABLE READ database default; concurrent aggregate requests returned 200 and 409; exactly one receipt and 0.75 expenditure |
| API process and PostgreSQL database restart | Completed round, 3 contribution receipts, proof URI, audit entry and 0.75 expenditure retained |
| Concurrent reservations | One 2-epsilon reservation accepted; competing reservation refused; persisted spent=0.75, reserved=2 |
| Ownership/constraint negatives | Cross-tenant writes/contributions and attempted ID-collision takeover, duplicate contributions, mismatched ledger, evidence mutation and incomplete acceptance rejected |
| Failure recovery | Handler verification failure retains pre-acceptance state; thrown work and SQL constraint failure roll back prior changes |
| Dump/restore fixture | Every tenant row and artifact reference equals source; all 3 migration records retained |

The [PostgreSQL log](issue-59-persistence.txt) contains the actual version,
migration identifiers/hashes and test-run results. Unit/type-check logs are also
retained alongside this report.

The acceptance test uses the existing `deterministic_stub` verifier with illustrative
artifact URIs. It does not establish genuine proof verification, DP mechanism
correctness, external object availability, authenticated tenancy, production restore
operations, RPO/RTO, failover or a public deployment. The complete recovery and
prior-schema limitations are in [persistence.md](../persistence.md).

GitHub API operations returned `Forbidden` in this environment. The requested
`state:in-progress` and `session 01` label update was attempted but not confirmed;
no remote slot claim, PR, merge, or issue closure is asserted by this evidence.

Integration handoffs for #69, #210 and Session 04 are in
[s01-integration-handoff.md](../s01-integration-handoff.md). The initial database-restart
harness exposed Docker reassigning an ephemeral port; the harness now rediscovers
the port after restart and the complete gate passed. No data loss was inferred
from that connection failure.

Follow-up implementation `8828356bbdf83d425aff3fbb125afcfeed0ca437` canonicalizes
configured tenant UUIDs and explicitly replaces finalized handler responses when
a database transaction rolls back. `pnpm --filter @gefi/api test` passed 28 tests
(with 1 optional Rust HTTP test skipped); API typecheck passed. The 3 new
commit-failure cases verify a handler's stale 201 cannot escape as success after
unique/ownership/ledger failures. Original live migration/recovery evidence above
remains identified by its original exact tested revision.

## Canonical Node runtime refresh

Source `1931db2` merges `main` at `cc735f82daeb22eb16e7181bf07be351a0ebb198`.
Node 24.22.3 and pnpm 10.33.3 passed frozen installation and API/DB typechecks.
The API ran 40 tests with one live-verifier case reserved for the verifier job.
`bash platform/scripts/test-persistence.sh` passed five distinct checks with
PostgreSQL 17.12 across its primary and restore phases. The runner applies
migrations 0000–0002 to a populated prior schema, refuses startup for an unknown
organization, checks the selected storage through `/ready`, and compares durable
state after two-instance concurrency, process/database restart and dump/restore.
[PostgreSQL transcript](issue-59-canonical-postgres.txt).

The PostgreSQL runtime is loopback-only in this foundation PR. The existing
container demo uses the DB URL for readiness when an organization is absent.
Production startup remains blocked pending trusted identity and genuine
application verification. The run used disposable tenants and explicit demo proofs.
