# ENG-02 returned evidence — session 01

Tested on 1 December 2026, based on source revision
`84f437f82a0e183519dc1dee4d695db40ce4cd3d`, with the implementation in the
`codex/issue-59-session-01` branch. The tested implementation and migration
bytes are identified in [issue-59-source.sha256](issue-59-source.sha256), relative
to `platform/`. This is local validation, not a claim of remote CI or deployment.

Environment: Node 24.22.3, pnpm 10.33.3, PostgreSQL **17.12**
(`Debian 17.12-1.pgdg13+1`, x86_64). Isolated source database: `gefi_test`;
restored database: `gefi_restored_test`. API process ports: 18871 and 18872.
The disposable container and fixture dump were removed after validation.

| Check | Outcome |
|---|---|
| Workspace `pnpm test` | 12 actual unit tests passed; 4 database tests intentionally skipped without database URLs; placeholder/no-test packages are not counted |
| Workspace `pnpm typecheck` | Passed |
| API `pnpm --filter @gefi/api build` | Passed (TypeScript check, per package build script) |
| `bash scripts/test-persistence.sh` | Passed: 3 live PostgreSQL integration tests plus 1 restored snapshot test |
| Prior-schema migration / repeat application | Passed with existing organization, model and zero-spend budget; migrations recorded exactly once |
| Two independent API processes | Shared new/existing models with mixed-case tenant UUIDs and a REPEATABLE READ database default; concurrent aggregate requests returned 200 and 409; exactly one receipt and 0.75 expenditure |
| API process restart | Completed round, 3 contribution receipts, proof URI, audit entry and 0.75 expenditure retained |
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
