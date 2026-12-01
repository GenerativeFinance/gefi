# Accepted owner handoff — #64 and #77

Session 04 reviewed Session 01's `privacyExposureLedger` and
`pythonReferenceAccountant` implementation, private stdin adapter, frozen policy
mapping and actual PostgreSQL test evidence. The adapter preserves this PR's
`GaussianPolicy` / `Exposure` fields and calls its actual pinned Python backend.
It does not infer epsilon from a request flag or partition protected scope by
model. The accountant remains a pure conditional calculation; no second ledger
or sampler is introduced here.

The owner branch `codex/s01/64-durable-privacy-ledger` at `0905e70` supplies:

| Owner operation | Accounting meaning |
| --- | --- |
| `readCompleteProtectedScope` | Frozen scope/delta, all possible/disclosed exposures, all outstanding reservations and retained cancellation IDs |
| `reserve` | Quote actual history + reservations + proposed release before atomic scope-revision admission; identical operation keys reuse the original reservation |
| `markPossible` | Persist possible exposure **before** first external dispatch; only `newlyMarked:true` permits first send |
| `markDisclosed` | Confirm delivery without creating another exposure |
| `cancelBeforeDispatch` | Cancel only untouched reservations; never refund a possible/disclosed exposure |

Changed identity/policy/artifact conflicts; a genuinely new independent release
composes another exposure even if bytes coincide. Different models share the
same protected-unit scope and fixed delta. After delivery/uncertain acknowledgement,
an aborted job, failed response or crash cannot erase cost. Reconciliation must
reuse the previous dispatch rather than resend. Conservatively marking possible
before dispatch can charge a delivery that never happened; it must not undercount
an actual possible disclosure. Pure recomputation cannot itself establish that
history is complete; authenticated owner storage and atomic reservations do that.

The supported conditional mechanism stays `gefi.central-gaussian.zero-out.v1`:
fixed public roster/dimensions/denominator, zero out one participant slot, q=1,
L2 clipping bound C, Gaussian noise standard deviation sigma*C before optional
fixed-n mean scaling. The owner cannot broaden adjacency, sampling or a noise
mechanism through the adapter. DP privacy still depends on the actual enforced
sampler, protected-unit enrollment and observer boundary; a ledger is not proof
that clipping/noise ran. `productionRelease:blocked_sampler_unavailable` remains
required, and this package's production guard remains unavailable.

## Inspected actual evidence

Owner-executed source `8186b6799b76753395315a8eda47938f4e2587c5` passed eleven primary
PostgreSQL checks plus one real restart/dump/restore check with PostgreSQL17.12,
CPython3.11.14, dp-accounting0.6.0 and the unchanged accountant checkout
`aca8f3e20f7296ed446cc7986c1511138308be68`. In two new cases a separate dispatch
process delivered the exact staged public synthetic bytes before either SIGKILL
or a receiver's HTTP502 response. A fresh process reconciled without another
send; persisted history retained one charge across models. Primary/restore
filters report complementary skipped cases; all twelve distinct checks actually
ran across the two phases. Those skips are not counted as passing executions.

- [Owner source and runtime report](https://github.com/GenerativeFinance/gefi/blob/0905e70/platform/docs/evidence/issue-64.md)
- [Actual named dispatch and restore transcript](https://github.com/GenerativeFinance/gefi/blob/0905e70/platform/docs/evidence/issue-64-dispatch-process-postgres.txt)
- [Owned durable integration contract and commands](https://github.com/GenerativeFinance/gefi/blob/0905e70/platform/docs/privacy-ledger-integration.md)

Session 04 independently reran all fourteen accountant tests after reconciling
main427e319. They validate semantics and reference arithmetic; they do not repeat
or claim the owner's PostgreSQL execution on this Mac, which has no Docker or
PostgreSQL runtime. Exact local and inspected-owner source/transcript hashes are
retained in `evidence/refresh-2026-12-01.json`.

## #77 capability handoff

Consume merged PR220 rather than recreating it. Session 01's
`codex/s01/68-immutable-contributions` at `68bfe02e` consumes the existing
`requireReferenceAssurance` guard before artifact collection/execution. Private
aggregation, DP and hardware requirements fail with503; masked input cannot enter
plaintext aggregation. Public synthetic work requires trusted dev/reference mode,
with private/DP requirements disabled. Session 04 reviewed this handoff and its
retained actual workerd/D1/R2 evidence; the owner reports33runtime checks.

[Owner capability boundary and actual evidence](https://github.com/GenerativeFinance/gefi/blob/68bfe02e/infrastructure/cloudflare/ARTIFACT-INTEGRITY.md)

The real numeric verifier is a separate PR231 capability. Its
`numeric_statement_only` / `applicationBinding:not_proven` result must not upgrade
these private, DP or hardware states. #64/#77 stay open for remaining production
mechanism/deployment requirements and owner integration; no private release or
vendor hardware verification has occurred here.
