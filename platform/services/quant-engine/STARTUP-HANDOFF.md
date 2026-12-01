# GF-M31 numerical handoff — startup-1.0.0

Refs #144. Pure Python entry point: `gefi_quant.startup.startup_model`.
The bounded slice is explicit `monthly_postpaid_no_deferred_revenue` contracts
and `equity_only_no_debt` financing. Each driver and policy is required. It
reuses the exact cash ledger, hiring proration and collection/receivable engines
from #224/#225/#228. The debt engine in #230 remains a separate supported
component; this slice does not infer a debt schedule from an equity plan.

## Numerical contract

Currency, precision, canonical int64 minor-unit money, date validation and
half-even rounding follow #65. One to 120 adjacent calendar months start on the
first day. Opening customers are billed in month one without an opening churn
charge. Each later month retains each existing cohort separately using the
explicit monthly churn PPM; half-even rounding produces whole customers. Leads
times conversion PPM creates that month's new cohort, billed immediately for
the full month. All cohorts use the explicit constant monthly price. One-month
bookings equal new customers times price; recognized revenue includes retained
customers. These bookings are not annual contract value.

Revenue is invoiced at month end. Receipts follow explicit calendar-day delay;
receipts after the horizon remain receivables. Opening invoices use the same
collection engine: missing due dates and unresolved overdue amounts remain
receivables rather than becoming cash. Cost of revenue is rounded from revenue
and gross margin; it and explicit operating expenses are paid at month end.
Hiring uses actual active days divided by actual month length, including leap
years. Equity receipts are explicit dated positive events. Expenses exclude
the separately listed hires. There are no taxes, inventory, payables, capex,
deferred revenue, debt, or other assets/liabilities in this supported policy.
Opening equity is therefore opening cash plus opening receivables.

Each month reconciles income, AR, cash and equity. Residuals are calculated from
the resulting values. The cash chart uses `projection.points`; the threshold
and zero-cash crossings refer to indices in that identical series. Threshold
equality is not a breach. Static runway uses the first projected month's net
operating cash burn, excluding equity, and is explicitly distinct from a dated
crossing. `additionalFundingToThresholdMinor` is the amount needed at forecast
start to keep this scenario's cash observations at the threshold; it is not a
promised financing transaction. Scenario labels carry no probability.

## Evidence and integration

Three hand-reconciled cases cover connected cohorts/delayed receipts/mid-month
hiring/equity, zero revenue, and equality before breach. Four collected startup
test methods also verify opening unresolved invoices, input immutability and
invalid/missing policies. Full expected/observed output is in
`tests/startup-observed.json`, with source revision, Python environment and exact
zero minor-unit tolerance. The complete stack collects 25 Python test methods.
No actual observations are supplied; forecast error is unavailable and GF-M31
remains `not_run`. Complete-workload assurance is unsupported.

These are domain inputs/results, not a replacement shared schema. Session 01
owns API/persistence, Session 02 owns registry/manifest/results and Session 05
owns the UI. Adapters must preserve exact money strings, unsupported policy
errors, unavailable accuracy and the single cash series. #81/#73/#67 remain
integration/completion gates. Legacy demo execution remains a separate migration
identified in #65; this pure component supplies no sample defaults.
