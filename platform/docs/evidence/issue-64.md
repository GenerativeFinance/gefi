# Issue 64 conditional accounting integration evidence

Tested source `a94ef47ed122409d56eab002afd1710cb8bc6ac1`, based on verifier-v2 integration `8a4e83f45f612d148a41d19a4e0b299ddf434883`.

All platform types pass. Platform unit/schema suites: 288 actual passing tests; database integration suites are deliberately configured separately. Existing PostgreSQL persistence suites: 110 actual passing tests. Dedicated privacy ledger: 9 actual PostgreSQL tests plus 1 actual restart/dump/restore test, invoking unchanged PR217 at aca8f3e20f7296ed446cc7986c1511138308be68 with CPython3.11.14 and pinned dp-accounting0.6.0. No mocked accountant and no native skip.

Commands: `pnpm --dir platform typecheck`, `pnpm --dir platform test`, `bash platform/scripts/test-persistence.sh`, configured `bash platform/scripts/test-privacy-ledger.sh` (see [integration seam](../privacy-ledger-integration.md)).

The actual-runtime tests cover complete cross-model scope composition, concurrent reservations through independent repository clients and same-key retries, uncertain acknowledgement and aborted-job exposure retention, cancellation only before dispatch, source pinning, staged artifact/membership checks, frozen mechanism revisions and unique protected unit across tenants, plus restore. The SQL transform now maps columns only, preserving opaque JSON keys and hashes.

This is conditional accounting, not a validated sampler or production DP guarantee. Production release remains blocked_sampler_unavailable; protected-unit onboarding and a validated controlled sampler/staging adapter must be integrated by their owners before actual release. Legacy epsilon policy counters remain explicitly unvalidated. No real private inputs or disclosure occurred.

GitHub connector discovery found no operation; branch push is authorized and separately verified. PR creation remains blocked by exact response `Post "https://api.github.com/graphql": Forbidden`; no successful claim, label or PR publication is asserted.

## Separate dispatch process and failed acknowledgement

The expanded runner passed 11 primary checks and one restart/dump/restore check
at `8186b6799b76753395315a8eda47938f4e2587c5`. Both phases ran against PostgreSQL
17.12, CPython 3.11.14 and `dp-accounting` 0.6.0, with the unchanged accountant
checkout `aca8f3e20f7296ed446cc7986c1511138308be68`.
[Named transcript with runtime and source](issue-64-dispatch-process-postgres.txt).
The [original ten-check transcript](issue-64-postgres.txt) remains available.

Two new tests start a separate Node dispatch process with the real ledger and
pinned accountant. A loopback receiver reads the exact staged synthetic bytes
and checks delivery by digest. In one case the test sends SIGKILL to the dispatch
process while the receiver holds the response open. In the other case the
receiver returns 502 after reading all bytes and the dispatch process exits
with failure. A fresh process reconciles the same reservation without a second
send in both cases. PostgreSQL retains one possible exposure, refuses to refund
it and counts it against another model in the same protected scope. The runner
also restarts PostgreSQL and compares the restored ledger with its source.

The first expanded run passed both new cases but hit Vitest's default five-second
limit on an existing multi-call accounting test. The dedicated runner now sets
30-second test and hook bounds. Its primary and restore phases filter each
other's tests, so their reported skip counts are complementary. All 12 distinct
checks ran. The accounting still reports
`productionRelease:blocked_sampler_unavailable`.

## PR #217 Linux handoff refresh

Accountant revision `e780ab03b6529726d7cb94a582537706f6f9591e` passed on
Linux x86_64 with CPython 3.11.14 and hash-locked `dp-accounting` 0.6.0
dependencies. The API adapter was unchanged at owner revision
`0905e70a05bffb2b48ae082969ad913f659a4374`, with SHA-256
`7155a082acbe48ec601c9ada6bee10a2b85dfd48fdfda02259202158a53618e1`.

- `python -m unittest discover -s tests -v` passed 18 checks.
  [Unit transcript](issue-64-pr217-linux-unit.txt)
- `python -m gefi_privacy_accountant.handoff --adapter <accountant-reference.py> --out <fresh-output>`
  passed 16 subprocess cases, including seven accepted fixture histories, eight
  rejected histories and a missing backend with Python site packages disabled.
  [Case report](issue-64-pr217-linux-report.json)
- The [configured privacy ledger runner](../privacy-ledger-integration.md#required-actual-runtime-verification)
  passed 11 PostgreSQL checks and one restart/dump/restore check. Both the killed
  dispatch process and the failed acknowledgement retained one possible exposure
  without a second send. [PostgreSQL transcript](issue-64-pr217-linux-postgres.txt)

The corpus covers supplied histories. The PostgreSQL runner covers owner ledger
retention and recovery. Sampler execution remains `not_run` and production
release remains `blocked_sampler_unavailable`.
