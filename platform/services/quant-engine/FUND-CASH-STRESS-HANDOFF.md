# GF-M39 slice 3 handoff — fund-cash-stress-1.0.0

Refs #151. `gefi_quant.fund_cash_stress` adds `fund_cash_stress` and
`fund_cash_reconciliation` around the unchanged `fund_cash.fund_cash_flow`
(`fund-cash-1.0.0`, Session 03). It reuses the bundle key sets of
`fund_cash_scenarios` (`fund-cash-scenarios-1.0.0`). No existing module, test,
fixture, receipt or handoff is modified.

**Named stresses.** The base plan is validated by slice 1 and reported as `baseline`.
Each of 1–20 stresses `{id, advanceInvestmentPeriods 0..119, delayExitPeriods 0..120,
recyclingLimitMinor (null = unchanged), fulfillmentOverrides [{lpId, callFulfillmentPpm}]}`
applies one or more axes: `accelerated_deployment`, `delayed_exits`, `recycling_limit` and
`defaulting_participants`. A stress with no active axis fails `EMPTY_STRESS`. Overrides
must name declared LPs (`UNKNOWN_LP`, `DUPLICATE_LP`). Ids must be unique (`DUPLICATE_STRESS`).
Bundles are the same as in slice 2 and move whole, so subset relations hold. Fees and
expenses never move. An investment/call bundle advanced before period 0 is clamped to
period 0 and counted (`clampedToFirstPeriodItems`). An exit bundle delayed to or past the
period count is dropped, and its receipt and LP-distribution amounts are reported. This
is deterministic. Seeded delays remain in slice 2, and acceleration is only available here.

**Outcomes.** Each stressed config reruns slice 1 unchanged. If slice 1 rejects it
(e.g. `RECYCLING_SOURCE_EXHAUSTED`, `RECYCLING_LIMIT`, `CALL_CAPACITY_EXCEEDED`,
`INVESTMENT_PERIOD_EXCEEDED`), the stress is kept as `infeasible_stressed_plan` with the code and
null metrics. Computed stresses report plan status, max funding gap, first gap period,
gap period count, min and ending cash, requested, paid and unpaid calls, LP distributions,
ending unfunded and recallable commitment, cumulative recycling and headroom against the
(stressed) limit. They also report per-period `pacing` (called, paid, distributed, closing
cash, gap) and exact `deltas` (stressed minus baseline). `liquidityRequirement` is the
largest funding gap over the baseline and computed stresses, with the ids that attain it.
Infeasible stress ids are excluded and listed.

**Reconciliation audit.** Applied to the baseline and every computed stress, and available
on its own for a caller-supplied fund-cash-1.0.0 output (`fund_cash_reconciliation`). The
config is validated by slice 1 but the supplied plan is audited as given. Shape mismatches
fail `PLAN_STRUCTURE`. The audit recomputes nine identities from the config and the plan rows.
Each is reported as `passed` or `failed` with a summed absolute residual in minor units:
call, distribution and contribution allocation conservation; the per-LP fulfilment rule
(round half to even of the call times PPM); cash roll-forward; called minus paid equals
unpaid; uncalled and unfunded commitment; fund-level recallable capacity; and recycling
counted once (cumulative recycled, reserve, subset of investment, at most the retained
amount and the limit). A failed check is reported, not raised.

**Units.** Money is integer minor units of `base.currency`, as decimal strings. Shifts are
whole slice-1 periods. Fulfilment is in PPM. Outputs carry `callNotices: 'not_issued_forecast_only'`.

**Not claimed.** GF-M39 stays `not_run`. Stress sizes are caller assumptions, not calibrated
scenarios. No probability is attached, and a funding gap is not a financing recommendation.
There is no predictive or investment utility, LPA compliance, default-cure or penalty policy,
or notice issuance. Complete-workload proof is unsupported (`proof_required` returns
`blocked`/`UNSUPPORTED_CAPABILITY`). The audit checks arithmetic consistency only. Gates
#81 contracts, #73 result schema/evidence and #67 CI tiers remain.

**Evidence.** `tests/test_fund_cash_stress.py` has 13 methods: hand cash tables for each
axis and the combined stress; infeasible retention; beyond-term drops; reconciliation of
the three Session 03 fixtures; tampered outputs failing named checks; validation; immutability;
and the reference-study spec. Inputs only, receipts are left to the integrator:
`tests/reference_studies/fund-cash-stress-2026-12-04-inputs.json` (8 hand-referenced cases).
Full quant suite observed (pytest): 961 passed before, 974 after.

## Declarations

`declarations/fund-cash-stress-reconciliation-1.0.0.json` declares `fund_cash_reconciliation`. The version `fund-cash-stress-1.0.0` also covers `fund_cash_stress`, which this declaration does not cover.

`evaluation/tests/test_evaluator_declarations_b.py` replays each example, checks its values by hand arithmetic and runs seeded input changes. No accountable owner is recorded yet (#1255). GF-M39 stays `not_run`. The retained conformance study ran the same nine checks inside `fund_cash_stress`. It did not call this entry.

The declaration records what `passed` leaves out. The audit does not check currency, period end dates, the funding gap, the plan status or the ending totals. It checks calls and distributions in total, not per LP. The producer is unchanged.

### Corrected checks, version 1.1.0

`gefi_quant/fund_cash_checks.py` calls the 1.0.0 functions unchanged and adds what they leave out:

- `fund-cash-reconciliation-1.1.0` compares every plan field with the plan recomputed from the config, and lists each difference. `passed` now means that the two plans are equal.
- `fund-cash-forecast-error-1.1.0` refuses a supplied plan whose periods repeat, overlap or leave a gap (`PERIOD_BOUNDARY`).

For input that 1.0.0 handled correctly, the results are the same. GF-M39 stays `not_run`.
