# GF-M37 follow-up slice — follow-on-preferred-1.0.0

Refs #150. `gefi_quant.follow_on_preferred` adds two pure entry points next to the
unchanged Session 03 `follow_on` (follow-on-1.0.0) and calls it and the unchanged
GF-M35 `distribute_waterfall` (waterfall-1.0.0). Neither is modified. Full GF-M37
stays `not_run`; complete-workload proof is unsupported (`proof_required` → blocked).

`preferred_follow_on(c)`: one company, existing holdings by class (waterfall class
terms plus `fundHeldShares`), a new preferred round with declared kind
(non_participating / participating), preference multiple, optional cap, conversion
right and seniority (0 is paid first, as in the waterfall), and 1–5 dated exit
scenarios with `scenarioWeightPpm` summing to 1,000,000. The weights are
user-supplied and **not probabilities** (`scenarioWeightsAreProbabilities: false`).

Decision rules:
- Options are slice 1's none/half/full of the explicit contractual maximum, spend
  rounded half-even to a minor unit. Price = pre-money / pre-round shares; the round
  total is fixed (it does not shrink when the fund passes), so the class-level
  post-round cap table is identical across options and only the fund's holdings
  differ. The fund owns spend/roundTotal of the new class.
- The waterfall is called once per scenario with all classes; share counts are
  scaled by one common integer (`waterfallShareScale`) because the waterfall needs
  integer shares and depends only on share ratios. Class elections are class-wide.
- Fund proceeds = Σ exact class payout × fund share of class. Net = proceeds − new
  cash. Position MOIC = proceeds / (existingCostBasisMinor + spend); incremental MOIC
  = (proceeds − none's proceeds) / spend, unavailable for zero spend. Weighted values
  are Σ weight × value / 10^6, undiscounted.
- Reserve (spend ≤ reserves) and concentration ((mark + spend)/NAV ≤ limit, zero
  spend always passes; NAV must cover reserves + mark) are re-checked identically
  to slice 1. Infeasible options are retained with reasons, proceeds still reported,
  but regret and constrained ranks are null.
- Regret per scenario = best feasible net in that scenario − option net. Ranks are
  competition ranks (ties share a rank) under weighted net (constrained and
  unconstrained), weighted position MOIC, common-equity weighted net and each
  scenario's net; `sameRanksAsReference` flags which constraint/objective changes
  the ordering relative to constrained weighted net. No option is selected.
- Common-equity comparison: slice 1 is called on the same as-converted holdings;
  per option/scenario its proceeds, the preference effect (preferred − common), its
  rank and `preferenceChangesRanking` are reported. If slice 1 rejects the input
  (e.g. ids with '.'), the comparison is `unavailable_follow_on_rejected_input`
  with its code, never guessed.
- A scenario where the waterfall finds no unique stable election is retained as
  `unavailable_waterfall`; weighted values then become null and the status is
  `computed_partial_unavailable_scenarios`. This path is not exercised by a test.

`record_reserve_decision(c)`: takes the result's `decisionDigest` (sha256-checked
for consistency, not authenticity), the team decision {optionId, decidedBy,
decidedAt, rationale} and a ledger {fundId, reservesMinor, commitments}. Unknown
options, digest mismatch, decisions dated before the analysis, blank rationale and
an already over-committed ledger raise. The entry is appended with status
`recorded_team_decision`, `rejected_insufficient_reserves` or
`rejected_concentration_limit` (rejections retained, reserves unchanged).
Concentration also counts earlier recorded commitments to the same company. The
rationale is stored verbatim; output always has `recommendation:
none_team_decision_recorded`; the function never ranks or recommends.

Units: money in integer minor units, `*ExactMinor` as exact ratios; ownership as
fraction of post-round as-converted shares; MOIC dimensionless ratio.

Not claimed: no predictive or investment utility, no exit probabilities, no legal
interpretation of term sheets (anti-dilution, pay-to-play, dividends, option pools
are out of scope), no discounting/IRR (slice 1 keeps its IRR), no persistence.

Tests: `tests/test_follow_on_preferred.py`, 14 methods with hand arithmetic
(1x non-participating with conversion, 2x-capped participating, seniority, regret
and weighted MOIC, exclusions, scaling, ledger). Reference-study inputs (no
receipts recorded): `follow-on-s04-2026-12-04` (7 cases, slice 1) and
`follow-on-preferred-2026-12-04` (8 cases). Observed full quant suite: 398 before,
412 after. Gates #81 contracts, #73 result schema/evidence and #67 CI tiers remain open.

## Reserve-bound decisions for new use

`gefi_quant.follow_on_reserve_binding.preferred_follow_on_bound` accepts the
same analysis inputs as the 1.0.0 entry. It preserves the scenario economics
and produces `follow-on-preferred-1.1.0`. The decision digest carries the
opening `reservesMinor` as a canonical minor-unit string, the model version,
and the unchanged 1.0.0 analysis digest. Its SHA-256 covers all three.

`portfolio_follow_on_bound` applies the same handoff to each company in the
existing portfolio input shape. It emits `follow-on-portfolio-1.1.0` with
identical allocation economics and rankings. Use the chosen company's
versioned digest with the bound recording entry.

`record_bound_reserve_decision` accepts the new digest and the existing
decision and ledger input shapes. A different ledger opening reserve raises
`ANALYSIS_RESERVE_MISMATCH` before producing a ledger record. After a change
in opening reserve, run a fresh analysis. Earlier commitments still reduce
the spendable amount separately and retain their original digests. Each new
entry stores the 1.1.0 digest alongside the original analysis configuration
identity. A matching digest checks consistency of these model-local inputs.
S01 must bind and authorize the actual ledger and analysis in the runtime.

With 60 USD minor units supplied to the analysis, a 100-unit full option is
ineligible. Substituting a 100-unit ledger now refuses to record that option.
With a new 100-unit analysis and matching ledger, a 50-unit half option
records and leaves 50. A later 100-unit decision against the same opening
reserve and that commitment is retained as an insufficient-reserve result.
