# GF-M50 numerical handoff — securitization-1.0.0

Refs #162. Session 08. `gefi_quant.securitization.model_securitization` applies the
versioned waterfall `sequential_pay_oc_ic_turbo_v1` (actual/365 fixed) to a pool
path. `stress_securitization` reruns the same deal under caller-declared joint
default/prepayment/recovery shocks. Pool assumptions are **supplied, not fitted**.

**Pool.** `explicit_schedule` validates dated collections: strictly increasing
dates (1–366 days apart), balance roll-forward (scheduled + prepaid + defaulted ≤
opening balance), no interest on a zero pool, recoveries only after their default
period and cumulative recovery ≤ that period's default (no double recovery).
`constant_rate_projection` is a deterministic per-period MDR/amortisation/SMM path
with a fixed recovery rate and lag; recoveries past the horizon are reported, not
booked. Money is int64 minor-unit strings, half-even rounding per accrual.

**Waterfall each date.** Interest funds pay senior servicing/trustee fees (arrears
carry), then tranche interest in strict priority (unique priorities required).
Shortfalls draw the reserve. OC = pool ending balance / opening balance of the
tested tranche and all seniors; IC = interest after fees / interest due on the
same set. A ratio equal to the threshold passes; a zero denominator is
`not_applicable`. If any test fails, the most senior failed test's tranche is the
cut: junior interest is not paid (it accrues as arrears, no interest-on-interest)
and all remaining interest funds turbo-pay principal; otherwise excess refills
the reserve to its target. The reserve is released at the final date. Principal
funds pay tranches sequentially. Leftover cash pays interest arrears, then
reimburses written-down principal, by priority; only then the residual holder.
Notes exceeding the pool ending balance are written down junior-first. Each date
raises `WATERFALL_CONSERVATION` unless inflow + reserve draw/release equals every
outflow exactly and the reserve stays within [0, target].

**Outputs.** Per date: pool cash, fee/interest/principal/arrears/reimbursement by
tranche, every trigger test with numerator/denominator/ratio/state, the exact test
that caused a diversion and the amount diverted, reserve movements, credit
enhancement (pool + reserve − cumulative notes) / pool. Per tranche: totals,
write-down, shortfalls, WAL in years (exact ratio, includes reimbursed principal;
`null` when nothing is repaid) and cash multiple. **Promised coupon is not realised
yield:** `realisedYield` is `unavailable` until a price and dated-IRR policy exist.

**Evidence.** Three hand-reconciled deals (OC breach turbo + write-down + delayed
recovery; reserve draw covering interest; total loss then senior reimbursement)
and 7 collected methods, including the OC boundary (equal passes, one minor unit
fails), IC diversion, 10 rejected malformed terms, `proof_required` →
`blocked/UNSUPPORTED_CAPABILITY`, 100 seeded random deals checking conservation,
sequential priority, reserve limits and principal identity, and monotone
write-downs under increasing default stress. `securitization-observed.json`
records full outputs, source and Python with zero minor-unit tolerance.

Partial numerical evidence only: GF-M50 stays `not_run`; complete-workload proof
unsupported. Not implemented: pro-rata/hybrid waterfalls, cumulative-loss or
delinquency triggers, swaps, clean-up calls, write-up policies other than the
declared reimbursement order, and any fitted or correlated pool credit model.
Session 01 API/persistence, Session 02 registry/results and Session 05 UI own
integration; #81/#73/#67 remain gates.

## Slice 2 — securitization-1.1.0 (Session 08)

Additive: every v1.0 configuration is accepted unchanged and produces the same
cash results. Three additions:

- **`pro_rata_until_trigger_v1`.** Principal funds pay tranches pro rata to
  their outstanding balances, using largest-remainder rounding in minor units
  (shared with GF-M35). The first failed test of any kind locks principal to
  sequential for the rest of the deal, even if the test later recovers. Each date
  reports `principalMode`. Interest priority, diversion, reserve, write-down and
  reimbursement rules are the same as in v1.
- **`cumulative_net_loss` trigger.** Cumulative defaults minus cumulative
  recoveries through the date, divided by the original pool balance. Unlike
  coverage tests, it fails only **above** its threshold; equality passes.
- **Optional `investorPricing`.** Takes a settlement date (on or after
  closing, before any tranche cash) and purchase prices for named tranches.
  `realisedYield` is the ACT/365F dated IRR (existing `dated_returns.dated_irr`)
  of −price at settlement plus realised interest, principal, arrears and
  reimbursement. It is `unavailable / OUTSTANDING_CLAIM_AT_HORIZON` while any
  balance or interest arrears remain. Non-conventional sign patterns keep the
  component's `unavailable` status. The basis is labelled
  `realised_path_cash_not_promised_coupon`. Unknown tranches, zero prices and
  cash on or before settlement fail.

Evidence: a fourth hand deal (pro-rata 200/100 split, a 15% cumulative-loss
breach locking sequential, a junior write-down later reimbursed, both tranches
returning exactly par for a 0 realised yield) and 3 new methods. The methods
cover 60 seeded pro-rata deals checking proportional shares within one minor
unit and a permanent lock after the first failure, the cumulative-loss
equality boundary, unchanged v1 output, a closed-form yield (900 → 1000 over
365 days = 1/9), outstanding-claim unavailability and bad pricing terms.
Floating IRRs use the component's 1e-12 tolerance; money tolerance is zero.
GF-M50 stays `not_run`.

## Priority, losses, reserves and realised-yield explanation (S09, 15 Dec 2026)

Evidence only; `securitization-1.1.0` and its declarations, fixtures and frozen attempts are unchanged.
`tests/test_securitization_priority_losses_reserves.py` (standard library; yield states in
`evaluation/tests/test_securitization_realised_yield_states.py`, with the declared schema) checks 240 seeded three-tranche deals (both waterfall
versions, fees, a funded reserve and random OC/IC/cumulative-loss triggers) against the declared order on every
date, and asserts that each checked branch is actually reached:

- fees before any tranche interest; tranche interest strictly by priority; a short tranche means nothing junior
  is paid and the reserve was emptied;
- a failed test: the most senior failed tranche is the cut, nothing junior to it receives current interest and
  no reserve deposit is made;
- reserve: exact roll-forward, deposit only when fees and all interest were paid in full and no test failed,
  never above the target, never a draw and a deposit on one date, release only on the final date (closing 0);
- sequential principal senior-first; leftover cash pays arrears by priority, then earlier write-downs by
  priority, then the residual;
- the date's note loss equals the note excess over the pool ending balance and is written down junior-first;
  per tranche, opening = principal paid + closing + write-down and principal shortfall = closing + write-down −
  reimbursed.

**Finding (declared behaviour, not changed): same-date loss ordering.** Leftover cash reaches the residual holder
*before* that date's write-down. Without a coverage trigger, excess spread on a loss date is released (hand case:
pool 1000 → 900 after a 100 default, 50 interest, zero coupons: residual 50, B written down 100). An OC test at
100% on B turbo-pays the 50 to A and halves the write-down to 50. Deal terms that should trap spread must declare a
coverage trigger.

**Realised-yield states.** The promised coupon is never reported as a yield. Every reachable state is checked
against the declared output schema:

| `status` / `reason` | When | Meaning |
|---|---|---|
| `unavailable` / `PRICE_AND_DATED_IRR_POLICY_REQUIRED` | no `investorPricing`, **or** the tranche has no price in a priced deal | No price, so no IRR. In 1.1.0 the dated-IRR policy exists; for an unpriced tranche the code over-states what is missing (only the price is). A rename needs a new model version. |
| `unavailable` / `OUTSTANDING_CLAIM_AT_HORIZON` | priced, balance or interest arrears outstanding at the last date | No terminal value policy for the open claim. |
| `unique` | priced, no outstanding claim | ACT/365F IRR of −price plus realised cash; with a write-down it is below the coupon (hand case: 5% coupon, 300 written down, 15 interest received → −95%). |
| `undefined` / `no_opposite_sign_cashflows` | priced, total loss with no cash at all | Economically −100%, which has no finite root on the log(1+r) scale. Read as total loss, not as missing data. |
| `inconclusive` / `root_outside_declared_log_rate_bounds` | priced, near-total loss over a very short time | Root outside log(1+r) ∈ [−32, 32] (hand case: 1 recovered of 10^15 after one day). |
| `unavailable` / `nonconventional_cashflows_require_all_root_method` | declared, not reachable | Tranche cash after settlement is never negative, so there is at most one sign change. |
