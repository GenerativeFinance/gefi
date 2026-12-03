# GF-M47 numerical handoff — lease-buy-1.0.0

Refs #159. `gefi_quant.lease_buy.lease_vs_buy` compares the economic cash costs
of equivalent service over one explicit horizon, with up to 120 dated regular
periods. This supported policy is unlevered and pre-tax, with no accounting
policy pack. ASC/IFRS, depreciation, jurisdictional taxes and financing are
unavailable/excluded explicitly; they do not become zero-cost assumptions inside
an apparently complete accounting result. Flexibility option value is unpriced.

All fixture keys are required. Money follows #65 exact minor-unit strings,
currency/precision and half-even final output rounding. Costs are positive,
refunds/residuals reduce costs. Date zero carries purchase or lease upfront plus
deposit. Each next date equals valuation date + index * explicit periodDays
(1–366), using the same per-period PPM discount rate as the reusable exact NPV
component. This is a fixed-day grid, not implicitly annual or calendar-month.

Every period explicitly supplies lease payment/maintenance, replacement service
and owner maintenance. A declared early termination charges its fee and refunds
the specified deposit at that index. Original lease payments and maintenance
after termination fail. Replacement service costs remain explicit through the
common horizon; the service-equivalence assertion is a caller-reviewed input,
not an estimated flexibility benefit. Without termination, replacement payments
and a termination fee are rejected. Refund cannot exceed the original deposit.
Owner residual sale proceeds occur at the final observation.

Exact present costs use Fraction; the lower-cost label compares unrounded values.
The break-even terminal residual solves buy present cost = lease present cost,
and may be negative (buy already costs less at zero residual). Supplied residual
scenarios use that same base stream, so they do not alter maintenance or timing.
There is no invented accounting reconciliation, tax benefit or choice accuracy.

Three hand cases and three collected methods cover equivalent discounted costs,
residual stress, early termination/replacement, break-even, invalid horizons and
missing policies. `lease-buy-observed.json` records full actual outputs, source
and Python environment with zero minor-unit tolerance. The stack collects 54
methods. Partial evidence only: GF-M47 stays `not_run`, complete proof unsupported.

Session 01 API/persistence, Session 02 registry/results and Session 05 UI own
integration. Preserve the pre-tax/unlevered boundary, per-period rate units,
common service horizon and unavailable accounting states. #81/#73/#67 remain
integration/completion gates; no policy-pack compliance is claimed.
