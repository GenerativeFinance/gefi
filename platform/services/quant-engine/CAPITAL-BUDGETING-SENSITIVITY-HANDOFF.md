# GF-M41 follow-up handoff — capital-budgeting-sensitivity-1.0.0

Refs #153. `gefi_quant.capital_budgeting_sensitivity.capital_budgeting_sensitivity`
adds discount-rate ranking sensitivity, Fisher crossover rates and explicit
nominal/real restatement on top of Session 03's `capital-budgeting-1.0.0`, which
is called unchanged and not modified. GF-M41 stays `not_run`.

Input: the unchanged slice-1 config plus `rateGridPpm` (1–50 strictly increasing
integer PPM per period, slice-1 domain -999999..10000000), `inflation`
`{basis, inflationPpm, convertTo}` and `requestedAssurance`. Slice-1
`cashFlowBasis` is read as the basis of the discount rate and every grid rate
(slice 1 requires flows and rate on one basis); `inflation.basis` declares the
supplied flows' basis. `proof_required` returns `blocked`/`UNSUPPORTED_CAPABILITY`.

Decision rules:
- Each grid rate is a full `capital_budget` rerun with only the rate (and, after a
  conversion, the matching `cashFlowBasis`) replaced, always on the supplied
  integer flows. Rows report exact NPV, PI, competition ranks by exact NPV and by
  finite PI (ties share a rank; undefined PI has `piRank: null`), the selected
  set, its exact objective, committed and unused capital.
- Consecutive rows report per-project NPV/PI rank changes and whether the selected
  set changed; `selectedSetChanges` lists the bracketing rate pairs. A change is
  located only between grid rates, not interpolated.
- Crossovers: for every project pair, slice-1 `appraise` on `a - b` flows; status
  `unique`/`multiple`/`none`/`undefined` and certified brackets are slice 1's own.
  All slice-1 flows share the validated valuation-date grid, so unequal-length
  pairs are aligned; trailing absent observations contribute zero to NPV, which
  keeps the root exactly the NPV-profile crossover (labelled in `alignment`).
- Basis: flows restated exactly by `(1+i)^t` on the period index; rates by
  `(1+n) = (1+r)(1+i)`. Flow basis differing from rate basis with
  `convertTo: null` raises `BASIS_MISMATCH`. A grid rate whose exact converted
  value on the flow basis is not an integer PPM (e.g. nominal 15%, inflation 10%
  gives real 1/22) is retained as `unavailable_converted_rate_not_integer_ppm`,
  never rounded; comparisons touching it are `unavailable_row`.
- Fisher identity: nominal flows at the nominal base rate versus real flows at the
  real base rate, exact residual per project and maximum; each computed row also
  reports the residual between slice-1 NPV and the other basis' NPV.

Units: integer minor units with exact `{numerator, denominator}` ratios, PPM and
ratio rates per explicit period, dimensionless PI, competition ranks.
Invalid inputs: `RATE_GRID_LIMIT`, `RATE_GRID_ORDER`, `INFLATION_BASIS`,
`INVALID_INTEGER`, `BASIS_MISMATCH`, `SENSITIVITY_WORK_LIMIT` (grid size times
2^projects above 2^21) plus every slice-1 code.

Not claimed: taxes, currency conversion and the inflation forecast are inputs,
not inferred; payback and project IRRs are not restated across bases; no
universal ranking criterion, predictive or investment utility. Complete-workload
proof is unsupported. Gates #81 (contracts), #73 (result schema/evidence) and
#67 (CI tiers) remain open.

Evidence: `tests/test_capital_budgeting_sensitivity.py` collects 12 methods with
hand references (A/B crossover at exactly 20% flipping ranks and the selection
between 10% and 21%; double crossover at 10%/20%; Fisher residual 0 with real
flows 1000/1000 and NPV 89000/121). Reference-study inputs
`capital-budgeting-s04-2026-12-04` (7 cases, slice 1) and
`capital-budgeting-sensitivity-2026-12-04` (8 cases) are unrecorded; receipts
are for the integrator. Full quant suite observed: 398 methods before, 410 after.
