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

## Portable private-stdin conformance corpus

`conformance/service-handoff.json` supplies15 public input vectors in Session01's
existing private stdin request shape. Seven valid histories cover empty history,
retained possible exposure, identical delivery, distinct release identities with
the same artifact, heterogeneous cross-model composition, fixed delta and mean/sum
scaling. Eight invalid histories test immutable-ID drift, mixed scope, unsupported
sampling/adjacency, unrecognized exposure metadata and a caller epsilon override.

The executable runner `python -m gefi_privacy_accountant.handoff` invokes the
**unchanged owner-authored adapter** and binds returned scope, delta, accountant,
assurance, counts and order grid. It compares actual RDP with the independent
60-digit reference and epsilon with independent Gaussian/classical bounds. It
also runs the real adapter with site packages disabled: even empty history must
fail when the backend is absent. A substituted adapter is rejected by its pinned
SHA256 before execution. No shim is vendored or rewritten here.

Prepare the exact adapter from the already-fetched owner commit, then run with
the existing CPython3.11 accountant environment (use a fresh output directory):

```sh
gefi_handoff_dir=$(mktemp -d)
git show 0905e70a05bffb2b48ae082969ad913f659a4374:platform/apps/api/scripts/accountant-reference.py > "$gefi_handoff_dir/accountant-reference.py"
PYTHONPATH=platform/services/privacy-accountant /absolute/accountant-venv/bin/python -m gefi_privacy_accountant.handoff --adapter "$gefi_handoff_dir/accountant-reference.py" --out /tmp/fresh-accountant-handoff
```

The owner adapter SHA256 is
`7155a082acbe48ec601c9ada6bee10a2b85dfd48fdfda02259202158a53618e1`.
The16 subprocess outcomes include the backend-unavailable negative control.
These are conditional input/output checks, not another ledger implementation or
new durable/crash execution. Session01's actual PostgreSQL/process-crash evidence
above supplies that distinct boundary. Complete history must still come from the
owner; no pure accountant can discover an omitted disclosure. The actual sampler
and production release remain unavailable.


The wheel-only `requirements.lock` pins the same13 accepted package versions by
SHA256 for CPython3.11 on macOS arm64 and Linux x86_64. Install with
`python -m pip install --require-hashes --only-binary=:all: -r requirements.lock`.
`conformance/wheel-provenance.json` records the actual downloaded wheel hashes.
The local clean-install gate executes macOS arm64 wheels; downloading Linux
wheels does not establish Linux runtime conformance. Session02 owns CI wiring.

## Session 01 conformance cases → executed durable tests

Three conformance cases come from the #64 assignment. Each one maps to an existing test in `packages/db/tests/privacy-ledger.test.ts` (Session 01's ledger) and to a vector in the pure corpus. Session 04 adds no second ledger and no new encoding.

| Required behaviour | Durable test (PostgreSQL) | Pure corpus vector |
| --- | --- | --- |
| An identical retry does not spend twice | `returns original identical reservation and does not spend again on disclosure redelivery`; `serializes two-model concurrent quota admission across independent repositories` | `identical_delivery_retry` (`duplicate_deliveries: 1`, one cost) |
| A changed release cannot reuse the same identity | `rejects changed artifact identity and missing/unapproved accountant backends without new reservations`; `enforces immutable scope/delta/mechanism/history …` | `same_identity_changed_{artifact_digest,model_id,policy}` → rejected. A genuinely new release with identical bytes is a new exposure: `new_release_identity_same_artifact` |
| A failure after disclosure does not erase exposure | `retains possible exposure after an aborted job, acknowledgement loss and repository restart`; `retains one charge … after an actual process-crash` / `… failed-response`; three transport kill cases | `possible_exposure_survives_failed_response` |

Capability reporting keeps three layers separate:
- **Numerical accountant:** `dp-accounting/0.6.0:RdpAccountant`, assurance `conditional_accounting_only`.
- **Randomized mechanism:** not executed. `productionRelease: blocked_sampler_unavailable`.
- **Durable release enforcement:** Session 01's reservation, `markPossible`, `markDisclosed` and transport grants.

A pass at one layer never implies another.

### Linux x86_64 refresh — 2026-12-05

`evidence/linux-refresh-2026-12-05/` records a run on main `a9c6f8c45c902b4b55c557787f0d60fa256e4a9e`. Runtime: Linux x86_64, CPython 3.11.18, and dp-accounting 0.6.0 installed with `--require-hashes --only-binary=:all:` from `requirements.lock`. PostgreSQL was 16.15 on loopback, not the script's Docker PostgreSQL 17, because this host has no Docker.

| Run | Result |
| --- | --- |
| Durable suite | 16/16 |
| After a PostgreSQL server restart, `pg_dump -Fc` and `pg_restore`, the restored-scope suite | 1/1 |
| Accountant unit tests | 18/18 |
| Private-stdin conformance runner with the owner adapter (SHA256 `7155a082…18e1`, unchanged on main) | 16/16 outcomes, including the backend-unavailable control |

This run establishes Linux runtime conformance for the conditional accountant and ledger only. No sampler ran and no private data was released.
