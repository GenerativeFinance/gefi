# GF-M31 financed startup numerical handoff — financed-startup-1.0.0

Refs #144 and #160. `gefi_quant.financed_startup.financed_startup_model` composes
the existing startup operating/receivable/hiring model with the debt kernel and
the exact dated cash ledger. It is a second independent domain slice, stacked on
PR #232. No shared contract, API/persistence, registry, UI or proof code changes.

## Explicit policies and accounting

All top-level fields in `tests/financed-startup-fixtures.json` are required.
`operating` uses the startup fields with the required policy
`financingPolicy: scheduled_debt_and_equity`. Internally the operating producer
still computes only its operating, receivable, hiring and explicit equity events;
this composition separately applies debt. The old all-equity function and its
contract/output are unchanged. There is one complete debt-action set per requested
month, one to twenty facilities and an explicit cash reserve. Debt terms retain
all validations and limits from #230. No borrowing request is automatically added
to restore liquidity or hit a threshold.

Cash, receivables, debt principal, unpaid interest, unpaid fees and equity reconcile
each month. Opening equity is cash + AR - all opening debt/arrears. New accrued
interest/fees reduce income; paying an opening arrear reduces cash and its liability
without charging income twice. A draw increases cash and principal. Principal
payment reduces cash and principal, not income. Exact int64 minor-unit strings,
explicit currency/precision and half-even posting follow #65. The retained
operating/cohort/receipt assumptions are those documented for startup-1.0.0.

## Accrual and settlement dates

The required settlement policy is
`full_period_accrual_then_last_day_cash_settlement`: debt accrues over the full
calendar interval [month start, next month start), then settles **after that
month's other postings on its last calendar day**. Draws are at month start.
This is a declared monthly planning convention, not a claim about a lender's
timestamp or intraday overdraft availability. A different contract needs another
explicit policy; an unknown policy blocks.

The debt kernel's original boundary-date cash events are retained in
`kernelBoundaryCashEvents`. Adapted `cashEvents`, `settlementDate`, policy and
adapter version show the exact last-day mapping; it is not a silent relabelling
or an extra day of accrual. The final month's service remains inside the cash
horizon instead of being dropped at the exclusive boundary. Zero-value debt
events remain in the debt audit rows but do not create spurious cash observations.
Cash points retain gross operating inflow/outflow sides before same-date netting.

The debt allocator uses all operating/equity receipts and payments for that month
before final-day service. The dated ledger still exposes an earlier negative cash
point; a later draw or receipt cannot erase the first breach. This does not certify
intraday settlement order on a day with netted flows.

## Incomplete/default paths and results

An unpaid mandatory obligation stops later months pending default/arrears terms.
Returned statements and cash projection both cover only completed months;
`requestedHorizonMonths`, `computedHorizonMonths` and zero-based
`blockedPeriodIndex` identify the limitation. A blocked result does not display
the unexecuted remainder as a funded forecast. Operating deficits with no missed
mandatory debt service remain visible and may continue as an explicitly unfunded
scenario. Each row exposes the actual debt funding shortfall.

The chart, strict threshold crossing and inclusive zero-cash crossing use the same
`projection.points` and point indices. Static runway retains the first projected
operating-month basis, excluding both equity and debt financing. It is not a debt
tenor or the financed cash-crossing date. Additional funding to the threshold uses
the minimum of those same computed cash points, not an assumed future transaction.
Computed/bounded arithmetic never means a lender has committed funds.

## Executed evidence and adapters

Four hand-reconciled fixtures cover monthly borrowing/interest/amortization,
default truncation, opening arrears versus new fees, and a cash deficit before a
later draw. Five collected methods add independent Fraction interest, delayed
collections, settlement audit dates, missing terms, input immutability and fifty
seeded accounting cases. `financed-startup-observed.json` records full actual
outputs, expected subsets, source revision and Python environment. Money and
balance tolerances are zero. The stack based on #232 collects thirty Python
methods and retains forty-three TS preview tests; later queue models remain on
their existing branches rather than being copied into this focused PR.

This is partial numerical evidence. GF-M31 remains `not_run`, forecast error is
unavailable without actuals and complete-workload proof unsupported. Sessions
01/02/05 own API/persistence, shared versioned registry/results and UI adapters.
Preserve accrued-versus-paid fields, default truncation, settlement provenance
and the identical chart/crossing series. #81/#73/#67 and the #65 legacy ordinary
execution/demo migration remain integration gates.
