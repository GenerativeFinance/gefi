# Session 01 signed-admission returned evidence

Implementation tested: `bc858fb3b33b99d20c9e0b3fa0a5f981f66b5a07`.
Merge checkpoint `402b9e4f78ba26f4cfeb40eae0fc36cad902b43a` incorporates the latest
#58/#59 fix history with **no source-tree differences** from that implementation.
Worktree: `/workspace/gefi-s01-63`; branch: `codex/s01/63-signed-contributions`.

- `pnpm --filter '@gefi/api...' typecheck`: passed.
- `pnpm test`: 181 actual tests passed; unconfigured integration/service checks
  were skipped there, rather than counted as passes.
- Final focused `pnpm --filter @gefi/api test`: 45 passed, 1 optional Rust HTTP
  integration skipped without its service URL. Session 04 owns the Rust service.
- `bash scripts/test-persistence.sh`: **30 actual PostgreSQL tests passed**:
  3 persistence/process-concurrency, 21 authorization, 5 signed contribution,
  1 restored-state comparison. The script also separately typechecks integration
  code, restarts PostgreSQL and verifies 5 migration records and artifact references.

Real PostgreSQL 17.12 and Node's Ed25519 implementation were used. Contribution
cases cover invalid quorum/config, duplicate identities/signing keys, missing
models/enrollment, altered signing context, expired signatures, audience separation,
concurrent identical submissions, conflicting re-submission, revoked enrollment,
immutable roster/denominator and completed-round receipt replay. Completion in that
last case is an explicit simulation fixture, never an ordinary verified result.

The tests also exposed a Hono finalized-response issue: transaction failure could
leave a stale handler success. The fix assigns the rollback response explicitly;
3 focused commit-failure tests were applied to #59 and #58 as well. Earlier 500
responses for expected contribution denials were fixed and the complete gate rerun.

[Types](issue-63-types.txt) · [Full suite](issue-63-unit.txt) ·
[Focused API suite](issue-63-api.txt) · [PostgreSQL/migrations](issue-63-postgres.txt).

[Remaining integration requirements](../signed-contributions.md) include project
contracts, authoritative enrollment, masked-byte integrity and genuine verifier/key
policy. No live OAuth, production signing-key provisioning or native proof
verification is claimed by this evidence. Refs #63; no issue closure.

Security follow-up `33824377c95cb453777e01777cdcacb93feebdb8` verifies the signature
before classifying an expired credential and returns the same untrusted failure
for missing/existing round context. The federation namespace is capped at 16 KiB
before taking its tenant transaction. New regression assertions cover forged-expiry
and unknown-round probes plus the byte cap. API dependency types passed, the focused
API suite passed 45 tests (1 optional live Rust test skipped), and the 30-test real
PostgreSQL/recovery gate passed again. See `issue-63-api-followup.txt` and
`issue-63-postgres-followup.txt`. No new production verification capability is claimed.

## Canonical Node and PostgreSQL rerun

Source `0808fa6` includes the canonical Node startup and #58 private-identity
composition. API and DB typechecks passed. The API suite passed 54 tests, with
the separately configured Rust HTTP test reserved. The PostgreSQL 17.12 gate
passed 36 checks across durable process/concurrency, authorization, signed
contributions, identity composition and a restored snapshot. The signed cases
include Ed25519 context substitution, identical/conflicting duplicates and
revocation against a frozen roster. [Command transcript](issue-63-canonical-postgres.txt)
retains the full source SHA and all five migration records.
