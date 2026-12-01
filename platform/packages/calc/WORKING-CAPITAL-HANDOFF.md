# GF-M49 / #161 — deterministic operating-cycle baseline

Algorithm: `working-capital-1.0.0`. Python owns the quantitative/reference
implementation in `gefi_quant.working_capital`; TS preview functions are
`workingCapitalPeriod`, `forecastWorkingCapital`, `ratioDays` and
`scheduleCollections`. This numerical component is not a trained seasonal
forecaster. Full GF-M49 remains `not_run`; no forecast-accuracy, MAE, coverage,
industry benchmark, investment utility or workload-proof result is supplied.

## Explicit accounting and ratio conventions

Inputs require one currency/exponent and canonical integer-string minor units
under the #65 money rules. Periods are `[startDate,endExclusive)` with the
actual Gregorian calendar day count, from 1 through 366 days. Forecasts chain
1..120 adjacent periods, carrying their computed AR/inventory/AP balances.
Unknown or omitted fields fail. An explicit null flow in a roll-forward raises
`MISSING_OBSERVATION`; it never becomes zero or sample data.

Supported accounting scope is credit sales, inventory purchases, collections,
inventory cost of sales/write-downs, receivable write-offs, and inventory-related
supplier credit/payments. No VAT/tax, cash sales, returns, prepayments, accruals,
credit-note balances, foreign exchange or other working-capital accounts are
inferred. All period flows and component balances must be nonnegative; impossible
negative closing balances fail rather than being clipped. Credit inventory
purchases cannot exceed total inventory purchases. Remaining purchases are cash.

```text
AR close        = AR open + credit sales - collections - write-offs
Inventory close = Inventory open + purchases - cost of sales - write-downs
AP close        = AP open + credit purchases - supplier payments
NWC             = AR + Inventory - AP
Cash generated  = collections - supplier payments - cash inventory purchases
Operating income before other expenses
                = credit sales - cost of sales - write-offs - write-downs
Cash generated  = operating income before other expenses - change in NWC
```

The last identity is calculated as an actual reconciliation residual. It does
not turn write-offs into cash or treat changes in NWC as a complete cash-flow
statement. `fundingGapLevelMinor` is `max(0, closing NWC)` for these accounts;
`incrementalFundingNeedMinor` is `max(0, change NWC)`. These are working-capital
requirements, not a company's bank shortfall or an approved facility draw.

| Metric | Explicit basis |
| --- | --- |
| DSO | Average opening/closing AR / period credit sales × actual period days |
| DIO | Average opening/closing inventory / period cost of sales × actual period days |
| DPO | Average opening/closing AP / period **credit inventory purchases** × actual period days |
| Cash conversion cycle | DSO + DIO − DPO; negative cycles are retained |

These are declared average-balance, same-period ratios. [SAP's average-balance
working-capital reference](https://help.sap.com/docs/SAP_DATASPHERE/6eb1eff34e4c4b1f90adfbfba1334240/a88a78dc6bfc1014a79e69594ccc91ad.html)
provides context for ratio bases and day counts. DPO is specifically the purchase
basis here; [Oracle's reference distinguishes purchase-basis and cost-of-revenue
DPO](https://docs.oracle.com/en/cloud/saas/analytics/26r4/faiae/reference-fusion-erp-analytics.pdf).
This component does not equate those alternatives or use revenue for every ratio.
The output records each denominator name. Ratios are reduced exact rational
strings in days, not rounded binary-float metrics; their integer intermediates
are not money and may exceed int64. Missing observations return `unavailable`;
zero denominators return `undefined`, not zero or Infinity. A cycle with an
undefined component is also undefined.

## Receivable timing baseline

`scheduleCollections` requires currency, an as-of/horizon, explicit delay in
calendar days (0..3660), and invoice IDs, outstanding amounts and due dates
(explicit null for missing dates). Its assumed collection date is due date plus
delay; it is an assumption, not an observed payment or estimated probability.
Only dates in `[asOfDate,endExclusive)` are scheduled cash. Earlier assumed
dates remain `overdue_unresolved`, later dates are `deferred`, missing dates
remain `missing_due_date`, and zero outstanding balances are `settled`.
It reports amounts by status, observed ageing days, assumed dates and an ageing
reconciliation residual. No overdue amount is silently treated as paid.

The ledger returns one aggregate cash event at period close for coupling to
the cash projection. Use it only when those collections and supplier purchases
are not already included in the projection's recurring/detailed flows; otherwise
they would double-count. Detailed invoice schedules are an alternative timing
source. No dated bank/invoice ingestion or shared ledger is created here.

## Actual numerical evidence and integration

`fixtures/working-capital-v1.json` has hand-reconciled 30-day and leap-February
periods, zero-denominator cases, and a negative-cycle case. Tests use independent
Fraction values and check the cash/income/NWC identity, linked-period continuity,
31/30/29-day conversions, missing observations, impossible balances and delayed,
overdue, deferred and undated receivables. Full TS/Python result conformance is
executed; money tolerance is zero and ratios are exact rational comparisons.

Reproduce with `pnpm --filter @gefi/calc typecheck` and
`pnpm --filter @gefi/calc test`; the calc suite collects the Python reference
suite as well. `GEFI_PYTHON` selects an interpreter and `GEFI_WC_REPORT` records
the actual expected/observed results, source and environment.

Sessions 02/01/05 retain shared registry/result schemas, authorized run/provenance
and UI integration. This is a numerical domain interface, not a competing
service contract. Model experiment and full proof acceptance stay unimplemented;
proof-required attempts must be blocked by the capability/policy adapter.
Issues #81/#73/#67 remain completion gates. Use `Refs #161`, not closure based
on this deterministic fixture baseline.
