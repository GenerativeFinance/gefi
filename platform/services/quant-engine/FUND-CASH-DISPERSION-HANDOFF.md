# GF-M39 slice 4 handoff — fund-cash-dispersion-1.0.0

## Lossless JSON input for new runs

The versioned entry `gefi_quant.fund_cash_dispersion_text_seed.fund_cash_dispersion_text_seed`
has registry ID `fund-cash-dispersion-1_1_0`. It accepts `timing.seed` and returns
`generator.seed` as the same canonical decimal string. Its domain is exactly
`"0"` through `"9223372036854775807"`. The entry hashes the submitted wire
configuration before converting the seed to an integer for the unchanged
scenario generator. For example, `"9007199254740992"` and
`"9007199254740993"` retain distinct configuration hashes after JSON transport.
Keep the seed as text when displaying or sending it from JavaScript.

The [v1.1 declaration](declarations/fund-cash-dispersion-1.1.0.json) binds the
original implementation and retained public synthetic study. Historical
inputs and observations keep their numeric seed and their v1.0.0 identity.
S01's execution path must select the v1.1 entry for string-seed requests and
bind the exact submitted configuration and retrieved bytes. S03 can use the
same seed text from request through presentation.

## Historical numeric model

Refs #151. `gefi_quant.fund_cash_dispersion.fund_cash_dispersion` adds the check the
closing comment listed as missing: call-date distributions and scenario dispersion across
the seeded timing scenarios. It calls `fund_cash_scenarios` (`fund-cash-scenarios-1.0.0`)
and `fund_cash.fund_cash_flow` (`fund-cash-1.0.0`) unchanged. No existing module, test,
fixture, receipt or handoff is modified.

**Input.** `{requestedAssurance, base, timing}`. `base` is a slice-1 plan and `timing` is
the slice-2 `seeded_timing` block (seed, scenarioCount 1..1000, investment and distribution
delay distributions, quantiles). Slice 2 validates both and raises its own codes
(e.g. `WEIGHTS_SUM`, `QUANTILES`). The mode is always `seeded_timing`, because a single
deterministic plan has no distribution.

**Method.** Slice 2 draws the delays (64-bit LCG, echoed as `generator`). For each scenario
this module rebuilds the shifted plan from the reported `timingItems` and
`sampledDelayPeriods`, using the same whole-bundle rule, and re-runs slice 1 to get the
per-period path. `consistencyCheck` compares each rebuilt scenario's status, error code
and five summary metrics with slice 2's own row. Any mismatch is listed by index and sets
`computationStatus: failed_consistency_with_scenarios`. The same seed gives identical output.

**Outputs.**
- `callDateDistributions`: one entry per planned call bundle. The call date is the
  `startDate` of the slice-1 period the bundle lands in. It is period-level, not a notice
  date. A bundle pushed past the last period is `beyond_term` and sorts after every
  in-term date. Counts and exact frequencies (count/N) cover **all** sampled scenarios,
  with `feasibleCount` per date, because timing is drawn whether or not the plan is
  feasible. Quantiles are nearest-rank order statistics.
- `periodDispersion`: for each period, over **feasible scenarios only**, the requested
  calls (ordinary + recall), paid calls, closing cash and funding gap. Each reports min,
  max, range, exact mean, the count of non-zero values and nearest-rank quantiles.
- `firstFundingGapDateDistribution`: counts and frequencies of the first period with a
  funding gap, or `no_funding_gap`, over feasible scenarios.
- `scenarios`: per scenario status, error code, call dates and first funding-gap date.

**Quantile rule.** rank = ceil(p·N) over ascending values, with p an exact decimal in (0, 1].
The value is always an observed scenario value and is never interpolated.

**Failure states.** Infeasible shifted plans are kept as `infeasible_shifted_plan` with the
slice-1 code. They stay in the call-date counts and are excluded from dispersion. If no
scenario is feasible, `computationStatus`, `periodDispersion` and the first-gap
distribution are `unavailable_no_feasible_scenarios`, and the call-date counts are still
reported. `proof_required` returns `blocked`/`UNSUPPORTED_CAPABILITY`.

**Units.** Money is integer minor units of `base.currency` as strings. Means and frequencies
are exact ratios. Dates are slice-1 period starts. Outputs carry
`callNotices: 'not_issued_forecast_only'`.

**Not claimed.** GF-M39 stays `not_run`. Delay distributions are caller assumptions, not
calibrated. Empirical frequencies describe the N sampled scenarios only. They are not
probabilities of real call timing, and the quantiles are not predictive intervals.
No intraperiod notice dates, no predictive or investment utility, and no LPA compliance.
Complete-workload proof is unsupported. Gates #81 contracts, #73 result schema/evidence
and #67 CI tiers remain.

**Evidence.** `tests/test_fund_cash_dispersion.py` has 13 methods. They cover hand LCG
landings, counts, frequencies and ranks for N=4 and N=3, per-period cash and gap tables,
two call bundles with partial LP fulfilment, zero dispersion under a one-point delay,
beyond-term ordering, infeasible retention, the unavailable state, a tampered slice-2 row
failing the consistency check, seed reproducibility, validation, immutability and the
reference-study spec. Inputs only, receipts are left to the integrator:
`tests/reference_studies/fund-cash-dispersion-2026-12-04-inputs.json` (8 hand-referenced
cases). Full quant suite observed (pytest): 1206 passed before, 1219 after.
