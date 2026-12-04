# GF-M70 financing, trading cost and stress concentration (follow-up)

`gefi_quant.risk_parity_costs.risk_parity_costs`, version `risk-parity-costs-1.0.0`. Session 04 follow-up to
Session 03's `risk-parity-1.0.1` (#342, see RISK-PARITY-HANDOFF.md). The base module, its tests and its
versioned receipts are unchanged; this layer calls it and embeds its complete output under `base`.
Full GF-M70 remains `not_run`; this is synthetic numerical conformance only.

## Input

`{allocation, borrowingTerms, transactionCostRate, stressCovariance, requestedAssurance}`. `allocation` is an
unchanged risk-parity configuration and must itself request assurance `none`.

- `borrowingTerms`: `null` or `{annualRate, dayCount: "ACT/365F", start, endExclusive, sourceId}`. The
  interval must equal the allocation's `market.period` exactly (`FINANCING_PERIOD_CONTEXT`), so cost and
  risk refer to one holding period. Rate in [0, 1]; other day counts are refused (`DAY_COUNT_POLICY`).
- `transactionCostRate`: `null` or a proportional rate in [0, 0.1] applied to traded notional.
- `stressCovariance`: `null` or `{covariance, sourceId, scenarioId}`, same asset order, validated with the
  base market's exact rule (symmetric, every principal minor ≥ 0, tolerance 0; no PSD projection).

## Decision rules

- Base weights `null` (infeasible, unavailable, solver failure): status `not_applicable_<base status>`;
  financing, turnover and stress stay `null`. Nothing is inferred for weights that were not proposed.
- Financing = borrowed minor × annual rate × days/365, exact rational. Borrowing without terms stays
  `unavailable_borrowing_terms_required`; zero borrowing is `computed_no_borrowing` with cost 0.
- Traded notional = Σ |gross weight − current weight| × capital (gross weights may sum above 1 under
  leverage). Trading cost = notional × rate, charged once. Needs `limits.currentWeights` and a rate.
- Total cost = financing + trading only when both are known; otherwise `partial_costs_unavailable`.
- Stress: exact variance, variance contributions, risk shares, maximum share and share Herfindahl of the
  proposed gross weights under the supplied stress covariance. Zero stressed variance leaves shares
  unavailable. Shares can be negative under negative covariance; the Herfindahl is then only descriptive.
- Same-input equal-weight and constrained-minimum-variance baselines report the same stress measures on
  their own (budget-normalised) weights. Shares are scale-invariant; variances are not directly comparable
  with levered gross weights. They are distinct decision rules, not substitute risk-budget results.

## Evidence

11 test methods in `tests/test_risk_parity_costs.py`, all passing; full quant-engine suite 254 tests, all
passing (Linux, Python 3). Independent hand references: leverage .2/√.0288 with 31-day ACT/365F financing;
.6/.4 against .5/.5 gives 2000 minor traded and 2 minor at 10 bp; stressed diagonal .04/.36 gives shares
.2/.8 (HHI .68), equal weight .1/.9 (HHI 41/50), minimum variance 9/13, 4/13 gives exact share 9/25.
No versioned reference-study receipt is recorded yet for this version.

## Not claimed

Borrowing terms are caller-declared, not approved or sourced from a registry. No realised risk, historical
financing cost, net performance or superiority over the baselines is measured; that needs permitted data,
a registered split and held-out evaluation. Complete-workload proof is unsupported; `proof_required`
returns `blocked`/`UNSUPPORTED_CAPABILITY`. Shared contracts (#81), result envelope/evidence (#73) and CI
tiers (#67) remain integration gates.
