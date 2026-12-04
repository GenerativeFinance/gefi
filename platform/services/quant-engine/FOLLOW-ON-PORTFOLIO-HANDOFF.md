# GF-M37 slice 3 — follow-on-portfolio-1.0.0

Refs #150. `gefi_quant.follow_on_portfolio.portfolio_follow_on(c)` lets up to four
companies with preferred next rounds compete for one fund reserve. It calls the
unchanged `preferred_follow_on` (follow-on-preferred-1.0.0) once per company, which
itself calls the unchanged waterfall-1.0.0 and follow-on-1.0.0. No existing file is
modified. Full GF-M37 stays `not_run`; `proof_required` returns
`blocked`/`UNSUPPORTED_CAPABILITY`.

Input: fund {reservesMinor, fundNavMinor, maxPositionNavPpm}; 1–5 scenarios
{id, scenarioWeightPpm} (the reference weights); 0–4 `preferenceProfiles`
{id, scenarioWeightsPpm aligned to the scenarios}; 1–4 companies with the slice-2
class/round terms, their own mark and cost basis, and `exits` aligned by
scenario id (each company has its own exit date and proceeds per scenario).

Decision rules:
- Every none/half/full combination across companies is enumerated (at most 81),
  in input order. Spend and per-company concentration come from slice 2 unchanged.
  An allocation is feasible if total spend ≤ reserves and no chosen option breaks
  its company's concentration limit. Infeasible allocations are kept with reasons
  (`exceeds_reserves`, `exceeds_concentration_limit:<companyId>`), shortfall and
  values, but get no regret or constrained rank. All-`none` is always feasible.
  NAV must cover reserves plus the sum of all marks.
- Incremental proceeds = Σ over companies (option proceeds − that company's `none`
  proceeds) from the slice-2 waterfall output. Incremental net = that − spend. MOIC =
  incremental proceeds / spend. IRR uses `sparse_dated_irrs` on −spend at the
  decision date and each company's incremental proceeds at its own exit date,
  posted half-even to minor units (as slice 1 does). Zero spend gives
  `unavailable_zero_investment`, not a number.
- Regret per scenario = best feasible incremental net in that scenario − allocation
  net. Rankings (competition ranks, ties shared): weighted net under the reference
  weights, constrained and unconstrained; minimax regret; and weighted net under
  each declared profile. Each ranking reports `topAllocationIds`,
  `sameRanksAsReference` and `sameTopAsReference`, so you can see which
  constraint or preference changes the ordering.
- Preference sensitivity: along weights (1 − t)·reference + t·profile, the smallest
  t in (0, 1] at which a feasible allocation outside the reference top set ties or
  beats every reference top allocation. The t value is exact. Otherwise
  `reference_top_not_overtaken`.
- If any company's waterfall is `unavailable_waterfall` in a scenario, that scenario
  is unavailable for every allocation, including its regret. A weighted value is
  only unavailable if that scenario has positive weight in the profile. Status
  becomes `computed_partial_unavailable_scenarios`.
- No allocation is selected. Each company's slice-2 `decisionDigest` is passed
  through so the team can record its own decision with `record_reserve_decision`.

Units: money in integer minor units, `*ExactMinor` exact ratios; depletion and
concentration fractions; IRR annual ACT/365F; weights in ppm, **not probabilities**.

Not claimed: no predictive or investment utility, no exit probabilities, no
optimiser or recommendation, no fund-level discounting, no cross-company
concentration (e.g. sector), no legal interpretation of terms. The no-unique-election
waterfall outcome could not be produced with real class terms in a search. It is
therefore tested with a patched waterfall.

Tests: `tests/test_follow_on_portfolio.py`, 13 methods (11 subtests) with hand
arithmetic. They also cover slice 2's previously untested `unavailable_waterfall` path.
Reference-study inputs (no receipts recorded): `follow-on-portfolio-2026-12-04`,
8 cases. Observed full quant suite: 961 passed before, 974 after. Gates #81
contracts, #73 result schema/evidence and #67 CI tiers remain open.
