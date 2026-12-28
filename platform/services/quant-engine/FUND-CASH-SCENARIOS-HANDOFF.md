# GF-M39 follow-up handoff — fund-cash-scenarios-1.0.0

Refs #151. `gefi_quant.fund_cash_scenarios` adds `fund_cash_scenarios` and
`fund_cash_forecast_error` around Session 03's unchanged `fund_cash.fund_cash_flow`
(`fund-cash-1.0.0`). Slice 1, its tests, fixtures, receipts and handoff are not modified.

**Modes are explicit.** `mode: 'deterministic'` (with `timing: null`) runs slice 1 once
and returns its full output as `plan`. `mode: 'seeded_timing'` requires `timing` with
`seed` (0..2^63-1), `scenarioCount` (1..1000, the declared compute bound),
`investmentDelays`, `distributionDelays` (1–20 entries of `{delayPeriods 0..120,
weight}`; weights are exact positive decimals summing exactly to 1) and `quantiles`
(exact decimals in (0, 1]). The base plan is always validated by slice 1 first and
reported as `baseline`.

**Timing items.** Each base period with any non-zero call/investment field forms one
`investment_call` bundle (ordinary call, recall call, investments, recycled subset);
each with any non-zero receipt/distribution field forms one `distribution_exit` bundle
(portfolio receipts, LP distributions, recallable subset, retained-for-recycling).
Bundles move whole, so subset relations are preserved. Fees and expenses never move.
Delays are non-negative whole periods; acceleration is not supported. A bundle whose
target index is at or beyond the last period is `beyond_term`: dropped from that
scenario, with item counts and dropped call, investment, portfolio-receipt and
LP-distribution amounts reported. Shifted plans rerun slice 1 unchanged; if slice 1
rejects one (e.g. `INVESTMENT_PERIOD_EXCEEDED`, `RECYCLING_SOURCE_EXHAUSTED`,
`CALL_CAPACITY_EXCEEDED`) the scenario is retained as `infeasible_shifted_plan` with the
code and null metrics, never silently dropped.

**Generator.** Self-contained 64-bit LCG, `s' = (6364136223846793005 s +
1442695040888963407) mod 2^64`, initial state = seed. Each draw advances once and picks
the first delay whose cumulative weight exceeds `s'/2^64`, compared exactly. Draw order:
scenario, then `timingItems` order. Per-scenario `sampledDelayPeriods` are reported, so
identical seeds give identical outputs. No `random` module, no parametric fit.

**Per-scenario outputs** (integer minor units as strings): max funding gap, min closing
cash, total requested calls (ordinary + recall), total LP distributions, ending
unfunded original commitment, and slice-1 plan status. Dispersion over feasible
scenarios only: min, max and nearest-rank quantiles (rank = ceil(p·N)). No feasible
scenario gives `unavailable_no_feasible_scenarios`.

**Forecast error.** Forecast is `{kind: 'plan_config'}` (recomputed by slice 1) or
`{kind: 'plan_output'}` (caller-supplied `fund-cash-1.0.0` output, structure-checked,
not recomputed). Observations `{period, calledMinor, distributedMinor, sourceRef}` match
a forecast period by `startDate`. Forecast called = requested ordinary + recall calls;
distributed = LP distributions. Errors are realised minus forecast, exact, with running
cumulative error and MAE as exact ratios. Unmatched forecast periods (`no_realised_observation`
or `not_observable_before_cutoff`) and unmatched realised periods are listed, not imputed.
An observation starting on/after `observationCutoffExclusive`, or matching a period
that ends after it, fails `LOOK_AHEAD`. Currency/minor digits must match. Every output
carries `callNotices: 'not_issued_forecast_only'`.

**Not claimed.** GF-M39 stays `not_run`; delay distributions are caller assumptions,
not calibrated; dispersion is not a predictive interval; no investment utility, LPA
compliance or notice issuance. Complete-workload proof unsupported (`proof_required`
returns `blocked`/`UNSUPPORTED_CAPABILITY`). Gates #81 contracts, #73 result
schema/evidence and #67 CI tiers remain.

**Evidence.** `tests/test_fund_cash_scenarios.py`: 12 methods (hand LCG derivation,
two-point delays, nearest-rank, beyond-term, infeasible retention, error arithmetic,
look-ahead, immutability, reference-study specs). Inputs only, receipts left to the
integrator: `tests/reference_studies/fund-cash-s04-2026-12-04-inputs.json` (6 slice-1
cases) and `fund-cash-scenarios-2026-12-04-inputs.json` (6 cases). Full quant suite
observed: 398 methods before, 410 after, all passing.

## Declarations

`declarations/fund-cash-scenarios-forecast-error-1.0.0.json` declares `fund_cash_forecast_error`. The version `fund-cash-scenarios-1.0.0` also covers `fund_cash_scenarios`, which this declaration does not cover.

`evaluation/tests/test_evaluator_declarations_b.py` replays each example, checks its values by hand arithmetic and runs seeded input changes. No accountable owner is recorded yet (#1255). GF-M39 stays `not_run`. The retained conformance study did not run this entry. It lists forecast error as unavailable.

One limit is recorded in the declaration. A supplied `plan_output` can repeat a period start date. One observation is then scored once per repeat, and `LOOK_AHEAD` checks only the end date of the last repeat. A `plan_config` forecast refuses such periods. The producer is unchanged.
