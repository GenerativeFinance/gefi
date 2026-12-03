# GF-M21 explicit accrual balance-sheet adapter

`merger_accrual_forecast`, version `merger-accrual-1.0.0`, reuses `merger_forecast` and its accepted purchase/debt kernels. It adds a complete classified opening ledger and supplied per-account changes for every forecast period. It does not calculate an unexplained amount to make a statement balance. The original forecast API, unavailable-state policy and all recorded observations remain preserved.

## Local numerical input and posting policy

The strict input has `forecast`, `openingLedger`, `periodBridges`, and `accrualPolicy`. The required policy is `explicit_account_bridges_half_even_postclose_retained_earnings_no_equity_flows`. Units/currency/calendar inherit the forecast: canonical int64 minor-unit strings, one currency, up to120 contiguous reports. Retained earnings adds independently half-even-posted **post-close** net income excluding closing fees already booked in opening cash/equity. Posting differences are disclosed exactly; they are not assigned to a balancing account.

Opening assets/liabilities identify the account, its role, optional acquired allocation item, amount and source ID. Assets distinguish working capital, other accruals, other buyer assets, acquired amortizing/nonamortizing items and goodwill. Liabilities distinguish working capital, other accruals, acquired non-debt claims, explicit deferred tax and contingent consideration. Source IDs are caller-declared references, not verified shared registry IDs. Every acquired noncash asset and claim must match the accepted allocation perimeter/value/classification. Initial totals must match the actual closing balance sheet. Explicit share capital plus signed retained earnings must reconcile closing equity.

Debt accounts distinguish buyer, assumed and actual acquisition facilities. Facility opening principal/identity and the buyer/assumed totals reconcile to the closing sources and allocation. Acquisition closing principal comes from the actual accepted debt schedule, never a second projection. Existing-debt changes require a separately specified contract; nonzero changes remain unavailable. New draws/refinancings, post-close equity contributions/distributions/OCI, acquired-claim settlements and goodwill impairment also require separate contracts/policies.

Every period supplies exact start/end dates and `assetChanges`, `liabilityChanges`, `existingDebtChanges`. Every applicable account appears exactly once, including real zero changes; each change has a source ID. Missing bridges or explicit null amounts remain unavailable. Unknown/duplicate accounts, noncanonical money, conflicting dates and invalid policies fail validation. Acquired-asset changes must equal the full fair-value charges from the accepted schedules. The standalone earnings already contain book charges, so the income forecast still subtracts only incremental charges. No useful life, impairment, tax treatment, capital expenditure or professional accounting approval is inferred.

Output retains the original forecast, opening ledger, full period account bridges, classified working-capital/other-accrual changes, cash/debt changes, retained earnings and ending balance sheets. Both the statement identity and the cash-to-post-close-income identity must reconcile exactly. A bad bridge preserves earlier reconciled statements and reports the actual residual and uncomputed count. A funding-blocked forecast retains its debt/earnings evidence but has unavailable future balance sheets.

## Independent references and actual execution

The supplied raw example has receivables100, buyer fixed assets400, acquired technology100 and goodwill100; nondebt liabilities130; existing/assumed/acquisition debt200/20/100; share capital540 and retained earnings200. Revenue34 less standalone book amortization20 gives the supplied standalone earnings14. Cash collections20 and receivable increases14 are independently specified. Adding synergy2, full fair charges33/34/33 and interest1/1/0 produces post-close income2/1/3. Principal repayments30/30/40 give:

| Report | Cash | Other assets | Debt | Other liabilities | Equity | Retained earnings |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 481 | 681 | 290 | 130 | 742 | 202 |
| 2 | 472 | 661 | 260 | 130 | 743 | 203 |
| 3 | 454 | 642 | 220 | 130 | 746 | 206 |

All statement/cash residuals are0. Additional independent references cover a missing opening ledger, an incorrect bridge, new borrowing without terms, a half-even2.5→2 retained-earnings posting, explicitly supplied deferred-tax changes without a cash receipt, and a midperiod close with supplied post-close earnings and a receivable release. Separate collected tests cover other accruals, zero changes, negative earnings/retained earnings, invalid money/dates/perimeters, input immutability and funding truncation.

Fresh source `80ef903ad05f7cdfc750f7f2057769cd6416ab7f`:169 Python methods,43 calc tests and typecheck pass;171 complete outputs across42 components replay exactly with input immutability. Seven complete input/expected/observed accounting cases are preserved in `tests/merger-accrual-observed.json`. Actual commands, environment, source/artifact digests and logs are in `tests/session03-accrual-observed.json` and its evidence directory. Monetary/identity tolerance0. Use `record_model_evidence.py gefi_quant.merger_accrual merger_accrual_forecast` with the committed fixtures, then `record_queue_conformance.py --report-stem session03-accrual`; exact executable paths are in the receipts.

These are manually reconciled synthetic accounting references; a native full-accrual workbook was not executed. The preserved timing/share workbooks have their separately attributed LibreOffice evidence. Full GF-M21 remains `not_run`; approved GAAP/IFRS/tax/valuation policy, richer financing/equity terms, shared #81/#73/#67 and authorized API/UI integration remain acceptance gates. Complete-workload proof remains unsupported.
