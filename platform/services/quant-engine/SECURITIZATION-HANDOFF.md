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
