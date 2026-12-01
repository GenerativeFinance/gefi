# GF-M38 / #113 — independent numerical component

Model algorithm: `runway-1.0.0`, over `cashflow-1.0.0` from PR #224 / #65.
Entry points: TS `planRunway` / Python `gefi_quant.runway.plan_runway`.
This is an internal numerical adapter, not a published alternative shared
contract or integrated model release. Full GF-M38 experiment status remains
`not_run`; proof assurance is `unsupported_complete_workload`.

The required base `cash` input uses the exact money, time and rounding
conventions in `NUMERICAL-CONVENTIONS.md`. Additional required fields:

| Field | Meaning / supported bounds |
| --- | --- |
| `hires` | Up to 50 explicitly listed costs, unique IDs, actual start date, exclusive end date or explicit null for continuation, and nonnegative monthly cost in the base currency's minor units |
| `funding` | Up to 100 explicitly dated, strictly positive funding cash flows with unique IDs; a conditional scenario, not a fundraising forecast or completed financing |
| `fundingScenarioId` | Explicit identifier for comparing configurations; no funding is silently inserted |
| `sourceObservedOn` | Date of the source cash observation, no later than the forecast start. Its age does not reconcile unobserved bank movements. |
| `maxAgeDays` | Explicit inclusive freshness allowance, 0..3660 days |
| `stalePolicy` | `block` rejects stale inputs; `allow_with_warning` computes a conditional scenario and returns a stale warning. No connector-health claim. |

Horizon is restricted to 1..120 months in this slice. Every month's hiring
charge is `monthlyCost * active_calendar_days / days_in_that_calendar_month`,
rounded half-even to minor units for each hire and posted at month end. The
start date is inclusive; employment end is exclusive. Existing employees can
have start dates before the forecast. Base recurring costs must exclude all
listed hires to avoid double-counting. `monthlyCostMinor` must include whatever
salary/benefit/tax components the caller intends; no payroll law is inferred.
The model does not prorate base operating costs or apply holidays/payroll dates.

For example, monthly cost 3,100 minor units, Jan 16 start and Feb 15 exclusive
end, costs exactly 1,600 in January and 1,550 in non-leap February. Opening cash
10,000 with no other flows closes at 8,400, 6,850, 6,850 over three months. A
7,000 strict operating threshold first breaches on Feb 28. Leap February uses
29 days rather than an assumed 30-day denominator.

Hiring and funding are posted into the same dated cash ledger as receipts,
collections and base costs. `projection.points` drives the threshold/zero-cash
dates and `projection.periods` contains monthly balances. The headline projected
crossing must not be replaced by the separate static base-burn ratio. The
returned `staticRunwayBasis` explicitly excludes the hiring/funding scenario;
it is not a claim about total current payroll. Cash-generating and zero-burn
scenarios return no crossing within the horizon, never an infinite date.

The result reports freshness age, calculated per-period hiring costs, warnings,
and `alertDeliveryStatus=not_measured`. No alert was delivered or measured.
No bank/payroll integration, anonymized benchmark, statistical forecast
accuracy, financial advice or full-workload proof is established by this slice.

## Evidence and integration

`fixtures/runway-v1.json` contains ten hand-reconciled model cases: baseline,
prorated/leap hiring, unfunded/funded alternatives, explicit stale-input policy,
delayed collections, threshold equality and no-crossing cash-generating/zero
burn. TS compares all complete model results with actual Python execution.
Independent Python Fraction checks validate the proration and cash conservation.
Input mutation, invalid/future observations, invalid hiring ranges, negative
costs and invalid funding amounts have negative tests. Money tolerance is zero.

Run `pnpm --filter @gefi/calc typecheck` and `pnpm --filter @gefi/calc test`.
The calc suite also collects/runs the independent Python tests. Set
`GEFI_PYTHON` for an explicit interpreter. `GEFI_RUNWAY_REPORT` records actual
expected/observed outputs from both runtimes with source/runtime identity.

Sessions 02/01/05 must map this domain result through the existing shared
registry/result contracts, authorized persisted run/provenance, and UI. No
parallel model service or mutable ledger is created. Issues #81/#73/#67 remain
completion gates. A proof-required attempt must be blocked by the existing
policy/capability adapter, not run this deterministic component and label it
proved. Full GF-M38 execution and closure remain open; this slice uses `Refs #113`.
