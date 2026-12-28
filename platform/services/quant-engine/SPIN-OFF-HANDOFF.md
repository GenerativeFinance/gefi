# GF-M25 historical allocation and standalone cash slice

`spin_off` version `spin-off-1.0.0` strictly validates history, up to100 identified pools and up to120 standalone periods. Currency/minor digits explicit; canonical int64 minor money; ISO historical and forecast [start,end) periods1–366 days. Forecasts follow history, are contiguous after the first forecast, and have separately supplied per-period amounts: historical amounts are never silently annualised or projected. Cash operations are an explicitly narrow basis, not complete accrual financial statements.

Reported history must equal direct parent/spin revenues and direct costs plus full shared pools. Revenue drivers must match historical revenues; headcount/usage use supplied nonnegative counts. Each pool is allocated exactly once with deterministic largest remainder. Forecasts require exactly one outcome for every pool: parent cost + spin cost + eliminated cost = supplied unseparated period pool cost. Parent stranded cost is a tagged subset of parent cost, never an additional charge. Spin new costs and one-time costs are separately charged. Missing/duplicate/unknown pools or over-allocation fail. Forecast pool amounts remain assumptions distinct from historical allocations.

TSA is a supplied full-period fee prorated by actual overlap with its explicit [start,end) window, half-even minor-unit posting. Parent receipt equals SpinCo payment, so combined cash cancels it. Both entities' net cash reconciles to the same unseparated base plus eliminated costs minus new and one-time costs. Cash deficits persist as gaps and block funding status; no financing is manufactured.

Independent history: revenue600/400, direct costs300/200 and100 shared cost reconcile to1000 revenue/600 cost. Revenue allocation60/40, headcount3:1 gives75/25, usage1:3 gives25/75. Standalone pool70/20/eliminated10, new SpinCo30, one-time5/15 and TSA20 gives parent245/SpinCo115; combined360 = original400 − documented40 adjustment. TSA cancellation and residual0 survive partial181/365 service (fee20 rounds10), absent transition and funding deficits. Combined suite113 methods; exact money/residual tolerance0.

Remaining: transferred balance-sheet/debt perimeter, distribution ownership, accrual statements and tax/legal/finance approvals, richer separation-delay experiment; #81/#73/#67/API/UI integration. GF-M25 not_run; proof unsupported. Historical allocations are not empirical evidence of future spend.

## `spin-off-1.2.0`: separation-date funding (#138)

`gefi_quant.spin_off_funding.spin_off_separation_funding` takes the 1.1.0 input and returns the 1.1.0 output verbatim under `spinOffPerimeter`. It adds the funding gap of each entity on the separation date and blocks on it (`blocked_separation_funding`). 1.0.0 and 1.1.0 test only period closes, so an entity that starts short and recovers inside period one is `computed` there with a zero gap. In the declared example SpinCo holds 82, borrows 100 and distributes 212: 1.0.0 says `computed`, 1.2.0 reports a gap of 30.

When no entity is short but a balance-sheet line is unmapped, the status is `blocked_unmapped_balance`, not `computed`. A funding gap keeps its own status, and `spinOffPerimeter.perimeterStatus` still names the unmapped block.

The version is declared, not dispatched. The routed version stays `spin-off-1.0.0`, and the registered GF-M25 result does not cover this one.

## Statement roll-forward (`spin-off-statements-1.0.0`)

`gefi_quant.spin_off_statements` starts from the `spin-off-1.1.0` separation balance sheet and rolls each entity forward one forecast period at a time. `spin-off-1.0.0` and `1.1.0` are called unchanged.

For each entity and period the caller supplies capital spending, depreciation, the changes in operating assets and liabilities, interest and tax (due and paid), debt drawn and repaid, and distributions. The operating contribution comes from `spin-off-1.0.0`.

- **Balance:** profit, cash flow, assets, liabilities, debt and equity are rolled from their own movements, and every closing balance sheet must balance.
- **Missing item:** `null` stops the statements of both entities before that period and is listed in `missingItems`. It is never read as zero.
- **Funding gap:** negative cash is reported, on the separation date or at a period close. It is not financed.
- **Refusals:** a negative asset, liability or debt balance (`NEGATIVE_BALANCE`), a first period that starts after the separation (`ROLL_FORWARD_GAP`), a missing balance sheet (`BALANCE_SHEET_REQUIRED`) and a period without items (`PERIOD_ITEM_COUNT`).

The worked example is two years, calculated by hand. SpinCo is short by 115 minor units at the end of the second year. A separate test compares 200 random cases with a double-entry ledger.

Not covered: deferred tax, goodwill, disposals, equity issues, and interest calculated from the debt balance. The method has no experiment result, and its accounting policy has not been reviewed.
