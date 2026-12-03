# Session 01 authorization / verifier guard evidence

Tested implementation: `76e854ba29728e356f47365fea4c2de70e8dc119`, stacked on
#59 branch head `bd655c0`, itself based on current main `1d24c7c` (#209/#211).
All results are local. No deployed OAuth/private-bridge or native proof claim is made.

- `pnpm --filter '@gefi/api...' typecheck`: passed.
- `pnpm test`: 178 actual tests passed. Service/database tests without configured
  URLs were skipped in that run; placeholders are not counted as tests.
- `bash scripts/test-persistence.sh`: 25 live PostgreSQL tests passed: 3 persistence,
  21 authorization and 1 restored-state comparison. It also separately typechecks
  cross-package integration code, restarts the database, and prints all 4 migration
  hashes. PostgreSQL 17.12, Node 24.22.3, pnpm 10.33.3, Vitest 4.1.12.

Authorization covers 16 anonymous route forms, two-tenant list/detail/audit/export,
forged tenant/role fields, cross-tenant body references, user/participant separation,
membership deletion/demotion, user suspension, expired/malformed/revoked credentials,
and ordinary proof-required aggregation with no approved verifier context. That
last request is 503 with no completed round/proof/spend and a retained reservation.

[Unit log](issue-58-unit.txt) · [Type checks](issue-58-types.txt) ·
[PostgreSQL/migration log](issue-58-postgres.txt).

The [component handoff](../canonical-authorization.md) describes the missing private
runtime binding, project/resource contracts and genuine statement/key policy gates.
Neither #58 nor #75 is closed by this component. No generated artifact/reference
is described as proof of live OAuth or native cryptographic acceptance.

Follow-up implementation `3edab840aca04dd528bfc04de4b09af7bcec16e7` explicitly
preserves denial/rollback HTTP responses and canonicalizes tenant UUID casing.
The focused API suite passed 45 tests (1 optional Rust HTTP service check skipped),
API typecheck passed, and the complete 25-test PostgreSQL/recovery gate passed with
the additional uppercase-tenant assertion. The isolated #75 service-expectation
change is `8e93a8b` for Session 04's #218 integration; it does not claim that the
unconfigured optional live Rust test was executed here.

## Current-main identity composition follow-up

Tested source `e9454c9bb3de95f15b0b1bcaeda69e3269b1c211`, reconciled with main
`16a759ab020c8e6ea9a305fea0384097fe40a248` while retaining original commits.
All workspace typechecks passed, including main's accepted ES2022 web target.
181 actual unit/schema tests and 30 actual PostgreSQL tests passed. Five new
cases compose the actual merged #210 auth Worker source, private binding adapter
and canonical PostgreSQL memberships for two users/organizations. GitHub HTTP
is mocked: revocation, expiry, foreign OAuth app, outage and missing configuration
fail closed; caller role/tenant headers cannot escalate; membership/role changes
are reloaded. The first fixture assumed an array list and 403 foreign-resource
response; it now asserts the existing `{items}` and non-enumerating 404 contract.
No security assertion or production fallback was relaxed.

This is Node/source composition, not a new workerd or live OAuth result. #61
retains its operator/live identity acceptance gate even though PR #210 merged.
[Types](issue-58-merged-types.txt), [unit](issue-58-merged-unit.txt),
[PostgreSQL](issue-58-merged-postgres.txt).

## Authenticated Node runtime refresh

Tested `ced4e25`, based on the #59 foundation at `2d97478`. The canonical
`src/serve.ts` process connected to PostgreSQL 17.12 and the private `gefi-auth`
Worker's HTTP contract through a temporary Unix socket. The test invoked the
merged #210 Worker code through that relay and substituted only GitHub's remote
token-check response. It observed anonymous 401, foreign-tenant 403, access to
owned rows, ignored caller scope/role headers, identity-outage 503 and accurate
storage and identity readiness. The separate two-tenant tests checked current
membership, revoked tokens, wrong application, and nonenumerating object reads.

API/DB typechecks, 54 API tests and 31 PostgreSQL-facing checks passed through
`pnpm --dir platform --filter @gefi/api --filter @gefi/db typecheck`,
`pnpm --dir platform --filter @gefi/api test`, and `bash platform/scripts/test-persistence.sh`.
The latter includes prior-schema upgrade, process/database restart and restore.
[Transcript](issue-58-canonical-runtime.txt).

Unconfigured durable startup stays closed. Live OAuth credentials and deployment
of a private relay are operator-owned gates. The authenticated entry runs locally
with production readiness false, and numeric proofs remain a separate capability.
