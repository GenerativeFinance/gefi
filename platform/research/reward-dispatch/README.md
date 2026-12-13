# Reward dispatch, handoff cases 8 and 9 (#90): test-only reference

[`REWARD-APPROVAL-HANDOFF.md`](../../services/fl-coordinator/contribution-evaluation/REWARD-APPROVAL-HANDOFF.md)
leaves two cases open:
- **8:** crash before dispatch, versus an uncertain or confirmed dispatch;
- **9:** a protected holdout used by evaluation.

This folder makes both executable without a payment.

Nothing imports these files. They add no rail, Worker route, migration, schema or CI lane. They do not change #1087's
reward lifecycle or #1091's enrolment matrix. The dispatch gate is a plain input that stands in for the #1087
receipt's `dispatchable` result.

| File | What it is |
| --- | --- |
| `reference.mts` | `DispatchReference`: a dispatch operation with a durable effect identity, plus `StubRail`, which cannot move money. The stub has no I/O and only an in-memory list, and it accepts only the unit `FIXTURE-UNIT`. |
| `matrix.test.mts` | Case 8, rows D1–D11 (13 node:test cases). |
| `case9_holdout_refusal_test.py` | Case 9: a read-only probe of the current refusal, using `experiment.py` unchanged. |

Run from the repository root:

```bash
pnpm --dir platform --filter @gefi/api exec tsx --test ../../research/reward-dispatch/matrix.test.mts
```

```bash
python3 -I platform/research/reward-dispatch/case9_holdout_refusal_test.py
```

## Case 8: at most one dispatch, and unknown never dispatches again

The effect identity is derived from the reviewed decision and its exact record digest. The intent is journaled as
`prepared` before any rail call. Only `prepared` may be submitted, through a compare-and-set to `submitting`.

| Row | Situation | Result |
| --- | --- | --- |
| D1 | Normal dispatch, then an identical retry | `prepared → submitting → confirmed`. The retry returns the frozen original with no new submission. |
| D2 | Crash before the rail call | Stays `prepared`. The retry submits once, under the same effect id. |
| D3 | Timeout after or before the rail accepted | `unknown`. Retries return `unknown`; three retries and a later hold give 1 submission in total. Reconcile is by lookup of the same effect: accepted becomes `confirmed`. **`not_found` stays `unknown`**, because a late arrival is possible. |
| D4 | Lookup unavailable | Stays `unknown`. A later lookup resolves it with no new submission. |
| D5 | Rail rejects definitively | Terminal `rejected`. A retry never creates a new transfer. |
| D6 | Three concurrent dispatches | One submission; the others are refused with `dispatch_in_progress`. |
| D7 | Changed amount or recipient under the same decision | `dispatch_conflict`, with no submission. A new record digest gives a new effect id. |
| D8 | Not dispatchable (held or expired) | Refused before `prepared`. A hold that arrives after `prepared` and before submission gives `cancelled_before_dispatch`. |
| D9 | Restart from the journal | A row left at `submitting` restarts as `unknown`. No restored effect is submitted again. A forged row is refused with `restore_integrity`. |
| D9b | Process lost after the rail accepted | The journal row stays `submitting`, restarts as `unknown`, and reconciles to `confirmed`. 1 submission. |
| D10 | The stub cannot move money | `reference.mts` imports only `node:crypto` and has no fetch, URL, account or key. Non-fixture units and non-positive or fractional amounts are refused. |
| D11 | Negative controls | Each built-in mutation adds a second submission or loses the conflict: redispatching `unknown`, no compare-and-set, no `prepared` journal before the call, ignoring content, treating `not_found` as failure. |

External mutations were all caught (7 of 7):
- restore keeps `submitting`;
- a crash before the call recorded as `unknown`;
- `rejected` resubmitting;
- a hold ignored on `prepared`;
- restore without its integrity check;
- a timeout treated as not sent;
- the live row returned instead of a frozen copy.

The same "uncertain, never replay" pattern already exists on main, but for other effects:
- `apps/api/src/acceptance.ts`, with `postgres-acceptance`;
- `apps/api/src/billing.ts`, with `postgres-billing`.

## Case 9: the holdout refusal is fail-closed today

The probe uses an authorizer that says yes to everyone. Admission still refuses each of nine non-public modes, among
them `private`, `protected`, `dp`, an empty mode and case or whitespace variants. Each refusal happens before the loader
runs: 0 loads and 0 counted reads, including after 25 repeated refusals. A public-synthetic evaluation reports
`private_epsilon: None` and `private_release: unavailable`.

Removing the mode check from `PublicHoldout.read` fails 11 subtests. The existing `python-contribution-evaluation-tests`
suite passes 12/12 on main. Nothing here turns on private evaluation, a disclosure mechanism or a ledger policy.

## Owner decisions (not made here)

- **S01 and the repository owner:** the durable reward payment operation, its effect identity, and whether it reuses
  the acceptance and billing `inflight`/`uncertain` state machine.
- **The rail's finality source:** when, if ever, `not_found` may become final. The reference never lets it trigger a
  new dispatch, and never creates a new transfer for the same decision.
- What a possible but unconfirmed payment shows to the participant and the operator.
- **#64 and S01:** whether each coalition or subset evaluation and each bootstrap resample is a ledger exposure, and in
  which protected scope. Also the approved disclosure mechanism for evaluation, and an approved protected evaluation
  dataset and model.
