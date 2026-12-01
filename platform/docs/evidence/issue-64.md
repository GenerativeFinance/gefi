# Issue 64 conditional accounting integration evidence

Tested source `a94ef47ed122409d56eab002afd1710cb8bc6ac1`, based on verifier-v2 integration `8a4e83f45f612d148a41d19a4e0b299ddf434883`.

All platform types pass. Platform unit/schema suites: 288 actual passing tests; database integration suites are deliberately configured separately. Existing PostgreSQL persistence suites: 110 actual passing tests. Dedicated privacy ledger: 9 actual PostgreSQL tests plus 1 actual restart/dump/restore test, invoking unchanged PR217 at aca8f3e20f7296ed446cc7986c1511138308be68 with CPython3.11.14 and pinned dp-accounting0.6.0. No mocked accountant and no native skip.

Commands: `pnpm --dir platform typecheck`, `pnpm --dir platform test`, `bash platform/scripts/test-persistence.sh`, configured `bash platform/scripts/test-privacy-ledger.sh` (see [integration seam](../privacy-ledger-integration.md)).

The actual-runtime tests cover complete cross-model scope composition, independent-process concurrent reservations and same-key retries, uncertain acknowledgement and aborted-job exposure retention, cancellation only before dispatch, source pinning, staged artifact/membership checks, frozen mechanism revisions and unique protected unit across tenants, plus restore. The SQL transform now maps columns only, preserving opaque JSON keys and hashes.

This is conditional accounting, not a validated sampler or production DP guarantee. Production release remains blocked_sampler_unavailable; protected-unit onboarding and a validated controlled sampler/staging adapter must be integrated by their owners before actual release. Legacy epsilon policy counters remain explicitly unvalidated. No real private inputs or disclosure occurred.

GitHub connector discovery found no operation; branch push is authorized and separately verified. PR creation remains blocked by exact response `Post "https://api.github.com/graphql": Forbidden`; no successful claim, label or PR publication is asserted.
