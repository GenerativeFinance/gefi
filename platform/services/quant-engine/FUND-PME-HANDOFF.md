# GF-M40 public-market-equivalent follow-up — fund-pme-1.0.0

Refs #152. `gefi_quant.fund_pme.fund_pme` adds Kaplan–Schoar PME and direct alpha
against one caller-supplied index. It calls the unchanged Session 03
`fund_performance` (fund-performance-1.0.0) and embeds its full output under
`fundPerformance`. That module, its tests, fixtures and receipts are not modified.

Config: `{performance, index, requestedAssurance}`. `performance` is the unchanged
slice-1 config and is validated by slice 1. `index` = `{indexId, sourceId, levels:
[{date, level}], returnBasis}`. Levels are decimal strings > 0. Dates must be
strictly increasing. At most 10,000 levels are allowed. `returnBasis` is
`total_return` or `price_return`. It is reported, not converted. Levels dated
after `asOfDate` are validated but ignored and listed in
`index.ignoredAfterAsOfDates`. `proof_required` returns `blocked` /
`UNSUPPORTED_CAPABILITY`.

Decision rules (gross and net computed separately from their own flows, never mixed):
- Valuation date T = `asOfDate`. The NAV mark is carried to T as in slice 1. It
  is not index-adjusted, and its freshness is passed through as `markFreshness`.
- Exact date alignment: every flow-record date and T must have a level on exactly
  that date. If any is missing, both measures are `unavailable_missing_index_level`
  with `missingDates`. There is no interpolation and no carry of the last level.
- KS-PME = (Σ D_t·I_T/I_t + NAV_T) / (Σ C_t·I_T/I_t). It uses unnetted
  contributions and distributions in exact Fractions. Future-valued components are
  reported. Zero contributions give `unavailable_zero_contributions`, never 0 or ∞.
- Direct alpha (Gredil, Griffiths & Stucke 2014): flows (D_t − C_t)·I_T/I_t plus
  NAV at T go to the existing `dated_returns.dated_irr`. That helper is ACT/365F,
  single sign change, bounded bisection with NPV residual ≤ 1e-8. Exact fractions
  are converted to Decimal at precision 70 first. `directAlphaAnnual` is the
  reported discrete annual rate. `directAlphaContinuous` = log(1 + annual) is the
  continuous form. Helper states map to the following:
  - unique → `computed_provisional`.
  - undefined → `undefined`.
  - inconclusive → `inconclusive`.
  - more than one sign change → `unavailable_multiple_roots`.
  The last state means uniqueness is not established. It does not prove that two
  or more roots exist. The raw helper output is kept under `directAlpha.irr`.
- Coverage: required vs covered dates, `missingDates`, `returnBasis`, and
  `periodAlignment` (first flow date vs first index date, valuation-date coverage).
- `benchmarkScope: caller_supplied_single_index`. No pooled, cohort or federated
  benchmark is constructed or claimed.

Units: PME is an exact ratio. Future-valued money is in exact-fraction minor units.
Rates are annual decimals (ACT/365F) or continuously compounded. Index levels are
in index points.

Not claimed: index provenance, currency match and total-return construction are
caller-declared and not registry-verified. Index quality and benchmark
appropriateness are not assessed. No predictive or investment utility is claimed.
GF-M40 stays `not_run`. Complete-workload proof is unsupported.

Evidence: `tests/test_fund_pme.py` has 11 methods with hand-computed references:
- KS-PME 13/18 gross and 170/297 net, from two contributions, one distribution
  and NAV.
- A flat index gives PME = TVPI and direct alpha = IRR.
- One-year alpha is 0.1 / ln 1.1. Two-year alpha is √1.1 − 1.
- Covered failure cases: missing levels, multiple roots, zero contributions,
  invalid inputs, immutability and the proof block.

Unrecorded reference-study inputs:
- `fund-performance-s04-2026-12-04` has 6 cases.
- `fund-pme-2026-12-04` has 8 cases.

The integrator records receipts. Full quant suite: 409 methods OK, up from 398
before. Gates #81 (contracts), #73 (result schema/evidence) and #67 (CI tiers)
remain open.
