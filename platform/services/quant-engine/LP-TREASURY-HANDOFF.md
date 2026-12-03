# Bounded LP treasury and proposed sweep feasibility

Refs #202 / GF-M90. Producer: `gefi_quant.lp_treasury.lp_treasury`, version
`lp-treasury-1.0.0`. This is a deterministic numerical slice. It neither
executes transfers nor claims completion of the full registered GF-M90 study.

## Supported contract and units

The complete model-local input is illustrated by the versioned reference
fixtures and `tests/treasury_reference_inputs.py`. Session02 owns the shared
production schema and admission; no competing shared schema is introduced.

One root `currency` and `minorDigits` context applies to every amount. Monetary
inputs and posted outputs are signed64-range integer minor-unit **strings**;
opening balances, calls, distributions, subscription amounts and limits must be
nonnegative. Decimal multipliers and scenario weights are exact decimal strings
with at most12 fractional digits. Ratio outputs have string numerator/denominator.
Use the accepted exact cash/calendar primitives. Never coerce money to JS Number.

Root fields are currency/minorDigits, asOfDate/horizonEndExclusive, the four
explicit policies, counterparties, accounts, commitments, calls, distributions,
instruments, positions, cashFloors, proposals, scenarios and requestedAssurance.
Unknown/missing fields fail. Dates are actual ISO calendar dates; the forecast is
start-inclusive/end-exclusive, bounded to366days. Identity references must resolve.

- Accounts identify their counterparty and opening free/restricted balances.
  Restricted funds stay restricted; this slice supports no release instruction.
- Commitments identify opening uncalled principal. Dated calls and distributions
  identify a commitment, cash account, amount and caller-declared source.
  Distributions do not recycle commitments. Calls are indivisible and use only
  their specified payment account; no implicit account transfer or borrowing.
- Instruments identify counterparty, eligibility, subscription min/max, calendar
  settlement lag, fixed maturity and a supplied fixed maturity payoff multiplier
  in[0,2]. There is no inferred market yield, early sale, floating-rate reset,
  fee/tax assumption or mark-to-market pricing. Before maturity exposure is cost
  principal; after maturity the explicit payoff claim is used. Opening positions
  specify principal and maturity cash account; new proposals use the same account
  for funding and eventual maturity proceeds.
- Piecewise cash floors start at asOfDate and apply at opening, after each event
  and at closing, including settlement ordering. Counterparty caps include free,
  restricted and reserved bank cash, instrument principal and matured receivables.
  A cap breach in the supplied opening book remains a reported infeasibility.
- Scenario IDs/owner/source/effective dates, weights summing exactly to1,
  distribution haircut/delay, explicit call-date overrides and nonoverlapping
  dated counterparty outages are caller supplied. Outages preserve holdings and
  contractual obligations; they remove availability and defer receipts. They do
  not erase principal, calls or payable liabilities.

Policies are explicit: `reserve_unscheduled_and_after_horizon_calls`,
`defer_receipts_keep_obligations`, `input_order_all_scenarios`, and either
`inflows_before_outflows` or `outflows_before_inflows`. All supplied scenarios,
including zero-weight ones, are required for proposal feasibility.

## Accounting and decision semantics

For every day, exact asset reconciliation is:

`opening assets + received distributions + posted maturity yield - paid calls = closing assets`.

Assets include free/restricted/reserved cash, locked principal and matured unpaid
receivables. Subscription reservation and settlement are internal reclassifications.
Each commitment separately reconciles opening uncalled = remaining uncalled +
called, and called = paid + payable. A failed call remains payable; later payment
does not rewrite the missed deadline into success. Every residual must be zero.

Unscheduled uncalled commitments and calls outside the represented horizon stay
fully reserved against available free cash. Policy liquidity subtracts that
reserve and unpaid calls before testing the floor. Scheduled within-horizon calls
are protected by the complete dated look-ahead. A proposal must mature strictly
after settlement and before forecast end; missing future coverage cannot be
replaced with an assumption about a sale or future funding.

Caller-sized proposals are examined in supplied order. A trade reserves cash
immediately; those funds cannot fund another proposal or call before settlement.
Each candidate prefix is independently replayed against every required scenario.
Only a prefix with no floor, deadline, settlement or counterparty violation is
accepted. A rejected candidate does not change previously accepted allocations.
This is a feasibility filter, not a global allocation/yield optimum. The output
includes baseline/final ladders, accepted IDs, per-scenario rejection reasons,
first missed obligation, peak unpaid calls, maximum routed funding gap, floor-gap
severity, commitment bridges, pending events and maturity exposure.

Contract distribution shocks and maturity payoffs round half-even per cash event.
Maturity events retain exact raw payoff and rounding-adjustment ratios. Restricted
and reserved cash are never included in available free cash. Receipt/call order
is explicit; calls/distributions tie by date then lexical ID. Proposals follow
input order and simultaneous maturity positions follow input order. The latter
can affect an intraday cap/floor, so it is part of the recorded configuration.

Weighted shortfall share is a weighted result over supplied scenarios, **not a
calibrated probability**. A separate weighted constraint-violation share includes
counterparty violations. Opportunity cost and call-correlation sensitivity remain
unavailable without a comparable benchmark or calibrated joint call process.

Work is bounded: at most16proposals,8scenarios,366days,256calls,256distributions,
16accounts,32instruments and64opening positions. A conservative composite work
estimate must not exceed5,000,000. No solver iterate is normalized into feasibility.

## Independent references and evidence

The19-case study uses documented inputs and hand formulas, with no model-produced
expected answers. Examples:100-20subscription-60call+22maturity=42; a40sweep would
leave0against floor20 and is rejected;20free plus80locked cannot pay50before
maturity; a bank outage leaves100assets but cannot settle a60call;5×1.1=5.5 posts6
while15×1.1=16.5 posts16. Fixtures include leap dates, same-day ordering, delayed
distributions, reservations, restricted cash, unforecast commitments, caps,
eligibility, zero cash, overcalled commitments, malformed dates, overflow and
unsupported assurance. Eight collected model test methods also check every
monetary bridge, input immutability, stress weights, settlement outage and work limits.

The recorder retains complete inputs/checks/observations, exact command, source,
module/input/log hashes, Python/OS identity and collected count. The existing
154/39 and194/44 profiles, workbook builders and historical receipts are unchanged.
This model's study is separate: `treasury-2026-12-03`.

## Owner adoption and remaining gates

Session02: root input/output unit contexts; preserve exact strings/ratios, scenario
source identities, proposed/accepted/rejected states, reserves and payable bridges.
Register the new study separately; do not add it to either frozen historical study.
Session01: Python3.11+ standard library only, deterministic JSON input/output,
bounded work, no network or transfer side effects. The normal authorized runtime
must bind actual input/producer/version/artifact bytes before availability claims.
Session05: display gaps/dates, locked/unavailable assets, rejected reasons and
weighted-scenario labels; an accepted proposal is never an executed payment.

Full GF-M90 remains `not_run`. Calibrated capital-call probabilities, empirical
correlations, opportunity cost, legal instrument eligibility and professional
treasury approval require their separate data/policy/study evidence. Complete
treasury proof is unsupported; proof-required attempts return blocked with
`UNSUPPORTED_CAPABILITY`. No regulatory or investment-utility acceptance is inferred.
