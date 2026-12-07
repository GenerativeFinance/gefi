# GF-M31 contribution margin, CAC and bounded LTV

Refs #144. `gefi_quant.startup_unit_economics.project_startup_unit_economics`
is `startup-unit-economics-1.0.0` (registry ID
`startup-unit-economics-1_0_0`). It embeds the exact `startup-1.0.0`
statements, preserving their cash, receivables and equity. The
[declaration](declarations/startup-unit-economics-1.0.0.json) identifies every
import and the [worked case](declarations/startup-unit-economics-1.0.0-example.json).
The original GF-M31 registered result belongs to `startup-1.0.0`.

Each monthly operating-expense total may be classified into acquisition spend
and other variable operating expense. The caller supplies disjoint buckets
for the exact month. They are included in the existing operating total.
The extension cannot add a second expense posting. Missing classifications are
explicit nulls. A known zero is distinct from a missing value.

- Gross profit is accrued recognized revenue less cost of revenue.
- Contribution before acquisition subtracts explicitly classified other
  variable operating expense from gross profit. The contribution margin divides
  that profit by recognized revenue.
- Blended same-month CAC divides current-period acquisition spend by new
  customers. The calculation does not infer campaign attribution or delays.
- Undiscounted LTV divides current monthly contribution by active customers
  and multiplies by expected active months from a 1–120 month constant-churn
  scenario. Expected active months sum survival factors from month zero through
  the last included month. Zero churn yields the declared horizon. Full
  monthly churn yields one active month. Negative contribution remains negative.

Money is exact minor units. Derived ratios retain exact numerator and
denominator strings. No ratio is a posted cash amount. A missing cost, zero
revenue or missing customer denominator receives an unavailable tag. Zero CAC
does not produce a numeric LTV/CAC multiple. The underlying startup clock and
cash identities remain authoritative.

The public invented two-month case classifies USD 50 and 30 **minor units**
as acquisition spend and 25 and 70 minor units as other variable expense.
It returns contribution `875` and `905`, CAC `25/1` and `15/1`, and
three-month LTV `9485/48` and `49051/260` minor units per customer. Its
expected active months are `271/100`. Six new calculation tests cover exact
fractions, churn and missing-data edges, zero CAC, expense allocation, proof
refusal and unchanged underlying statements. The separate declaration test
reproduces the entire worked result.

The current runtime needs a reviewed project-scoped dispatch and receipt
before exposing a new run. No empirical LTV, realized CAC, a valuation
recommendation or workload proof is inferred from these fixtures.
