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
