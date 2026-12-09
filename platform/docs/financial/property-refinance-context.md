# Retained property refinance context

Refs #158. Authored fixed conformance plan committed before executing the new
controls. No statistical evaluation/holdout. No producer, debt engine, dated
comparables or base/downside display changes. Keep original GF-M46 attempts.

Supported source: original `real-estate-observed.json` explicit-refinancing-actions,
re-underwriting-1.0.0, supplied USD minor-unit synthetic acquisition. New reader
is a narrow child of the existing model workspace, separate from comparables.

Population/expected mechanics (zero money tolerance, no tuning):

- Retained: acquisition2026-01-01, modeled periods2026→2027→2028, final exit at
 2028-01-01. Original debt600,10% ACT/365F. New refi600 draws2027-01-01 with explicit
 zero rate and maturity2030-01-01. Old debt accrues60 during the overlap year and
 pays principal600 plus interest60 at2028-01-01. Second NOI100 excludes all draws,
 principal, interest, fees and capex. Distribution40 is separate; cash-on-cash
 remains−7/5, not a positive refinancing-derived operating yield. Exit next-year
 NOI100 / cap100000PPM yields1000 gross,0 selling costs, debt600 and equity400.
- Missing refi.ratePath: kernel must refuse INPUT_FIELDS. Do not supply zero,
 reuse an older output, infer a rate or show a successful refinance result.
- After horizon: new proposal date2028-02-01; all new-facility draws in the modeled
 input are0. Same property economics/exits, no in-horizon financing from a future
 proposal. Year-two cash100 pays interest60/principal40, distribution0, mandatory
 funding gap560; remaining debt560, equity exit requirement440. Investor IRR
 stays unavailable because mandatory service was missed, even if sale proceeds
 later suffice. Do not silently move the future refinancing into the period.

The core has no dated atomic refinance operation. Draws occur at period start;
service at period end on adjacent365-day grids. Display both dates and the full
supplied financing terms. An arbitrary within-period effective date requires a
reviewed finer-grid/atomic-settlement adapter, not a relabelled annual receipt.
Future-proposal annotations are explicitly synthetic and bound with that variant
input; they are not original lender-approved terms or generated financing offers.

Bind selected case/source digest, complete input/plan context, original facilities,
rate-path dates/PPM/day count, principal, effective/settlement dates, horizon and
exit assumptions in the readback/download. Use accepted shared configuration
hash/immutability primitives. Retain original output amounts. Separate property
operating NOI/capex, financing draws/service, distributions and exit payoff.

Tests: current/future/missing term readback; wrong selected case/source, changed
principal/date/terms/exit context; all monetary fields exact; no stale async
selection/download; unknown case recovery, URL Back, keyboard,1440/1024/390.
Existing model page retains genuine unavailable activation. No invented public
production receipt, API execution, data rights, comparables coverage, predictive
valuation, loan approval, investment utility or FZKML result.

Remaining owners: approved source/registry/runtime/current rights/durable artifacts
(S01); canonical CI/shared admission(S02); dated comps/base-downside presentations
remain their owners. Approved debt/exit/cost assumptions, actual financing and
permitted empirical validation remain original #158 acceptance gates.
