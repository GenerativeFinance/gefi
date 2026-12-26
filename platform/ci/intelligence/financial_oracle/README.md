# Financial reference oracles (GEFI-INT-08)

These are independent, standard-library-only reference implementations used to check GeFi's product financial kernels. They are test infrastructure. They are not a product API, they are not used by any service, and nothing here is deployed.

- **Parent:** #1600.
- **This slice:** #1639, contract `gefi.financial-oracle.money.v1`.
- **Later slices:** #1640 (valuation and working capital) and #1641 (debt and accounting) build on this contract.

## Independence rule

The oracle modules (`__init__.py`, `money.py`, `money_cases.py`) import only the Python standard library. The test `platform/ci/tests/test_financial_oracle_money.py` scans their imports and fails if a product kernel (`gefi_quant`, `@gefi/calc`) appears.

Only `crosscheck.py` touches product code, and only when called. It is the bridge used by the tests and the evidence command.

Expected values in `fixtures/money-v1.json` were entered by hand. Neither the oracle nor a kernel produced them.

## Contract `gefi.financial-oracle.money.v1`

| Topic | Rule |
| --- | --- |
| Amount | A signed integer count of minor units in the closed int64 range. The wire form is the same decimal-integer string the kernels accept: no sign on zero, no leading zeros, no exponent, no whitespace. |
| Currency | Three uppercase ASCII letters plus an explicit `scale` (minor digits) from 0 to 6. Only the syntax is checked; this is **not** an ISO 4217 catalogue. |
| Combining | Different currencies never combine. The same currency at different scales does not combine either. A total over mixed currencies is a mapping keyed by `(currency, scale)`. An empty sum is refused rather than treated as zero. |
| Rounding | There is no default. Every rounding names `half_even`, `half_up` (ties away from zero), `half_down` (ties toward zero), `floor`, `ceiling` or `toward_zero`. Rescaling names a mode even when the result is exact. |
| Exactness | Arithmetic is done with `fractions.Fraction`. Rounding has a second, separately written `decimal` path, and the tests require the two paths to agree. Floats and bools are refused everywhere. |
| Overflow | Any result outside int64 raises `OVERFLOW`. Nothing wraps or clips. |
| Allocation | Largest remainder (Hamilton), with ties going to the lower index. Each share is within one minor unit of its exact value. The total is conserved exactly, including for negative amounts. |
| Rates | Every rate has a unit: `ppm`, `bps`, `percent` or `ratio`. `rate(250, "bps") == 1/40`. |
| FX | Conversion needs an explicit positive rate, quoted as target major units per one source major unit, and a rounding mode. A missing rate raises `FX_RATE_REQUIRED`. The oracle has no rate source. |
| Failures | `OracleError(code, field)` with a stable code. A refusal is a result, never a success with a placeholder. |

## Evidence

```sh
cd platform/ci && python3 -m intelligence.financial_oracle.evidence money --out /tmp/money-evidence.json
```

The report records:
- the git revision and whether the tree was clean;
- SHA-256 hashes of the fixture and every source file;
- the oracle compared with the hand-entered fixture;
- the oracle compared with `gefi_quant.cash.round_even`, `amount`, `format_money` and `gefi_quant.waterfall.largest_remainder`;
- the oracle compared with `@gefi/calc` `roundEven`, `amount` and `formatMoney`, run under Node with `--experimental-transform-types`.

Exit codes:
- `pass` (0): everything ran and agreed.
- `fail` (1): something disagreed.
- `incomplete` (2): a runtime was missing.

Missing evidence is never reported as `pass`.

The tests run in the existing lanes, so `ci/run.py` and the workflow are unchanged:
- `platform/ci/tests/test_financial_oracle_money.py` runs in `python-ci-tests` (Node is on that lane).
- `platform/evaluation/tests/test_financial_oracle_money_kernels.py` runs in `python-evaluation-tests`, which has `services/quant-engine` on its import path.

## Audit at main `6958fd36` (money and units)

| Concern | Location | Owner (per its own handoff text) |
| --- | --- | --- |
| Minor-unit parsing, int64 range, half-even rounding, display | `platform/services/quant-engine/gefi_quant/cash.py` (`amount`, `checked`, `round_even`, `format_money`) and `platform/packages/calc/src/cash-flow.ts` (`amount`, `checked`, `roundEven`, `formatMoney`) | #65 component; publication via `@gefi/schemas` belongs to Session 02 |
| Conventions | `platform/packages/calc/NUMERICAL-CONVENTIONS.md` | same |
| Largest remainder | `platform/services/quant-engine/gefi_quant/waterfall.py` (`largest_remainder`, ties by key) | GF-M35 |
| Rates | Integer `ppm` fields in kernel inputs, e.g. `growthPpm` and `spreadPpm`. There is no shared rate-unit type. | — |
| FX | No conversion in the cash kernels; `formatMoney` refuses with `FX_REQUIRED`. FX lives in model-specific modules such as `gefi_quant/fund_fx.py`. | per model |

Findings:
- The kernels and the oracle agree on every comparison here.
- The kernels implement only `half_even`. Any product rule that needs a different tie rule, for example statutory `half_up`, has no kernel today.
- Allocation exists only in the GF-M35 waterfall.
- The kernels have no shared rate-unit type.

The kernels are not changed by this slice.

## Contract `gefi.financial-oracle.valuation.v1` (#1640)

Module `valuation.py`. Hand fixture `fixtures/valuation-v1.json`: 64 cases, each with its derivation written in the case.

| Topic | Rule |
| --- | --- |
| NPV | Integer flows at periods 0..n, where period 0 is not discounted. The rate is an exact ratio per period and must be greater than -1. A zero rate gives the plain sum. Computed by backward recursion `v = c + v/(1+r)`, which never forms `(1+r)^n`. |
| IRR | Finds every distinct real `r > -1`, in four steps: (1) take the square-free part of the polynomial in `x = 1/(1+r)`; (2) isolate its roots with Descartes' rule on Möbius-transformed intervals (Vincent–Collins–Akritas); (3) refine by exact bisection to within 1e-12 in rate; (4) report a rational root exactly once it checks to zero. Statuses are `unique`, `multiple`, `none` and `undefined` (all-zero flows). The kernel it is compared with uses Sturm sequences instead. |
| WACC | `E/(D+E)·re + D/(D+E)·rd·(1−t)`. Refuses negative values, zero total capital and a tax rate outside [0, 1]. |
| Terminal value | Gordon: `FCF_N(1+g)/(r−g)`, refused unless `g < r`. Negative final flows are allowed and stay signed. |
| DCF | Enterprise value = PV of FCF at periods 1..N plus the PV of the terminal value. Equity = EV − net debt; negative equity is reported as a number. Also reports the terminal value's share of EV. |
| Runway | Static runway = cash / burn when burn > 0. When burn ≤ 0 it is `unbounded`. When cash is already negative it is `exhausted`, with the shortfall reported, never a negative month count. The zero-cash month is the first month end with cash ≤ 0; month 0 means the opening balance. |
| Working capital | Balances are rolled forward. DSO, DIO and DPO use average balances. A missing input gives `unavailable` and a zero denominator gives `undefined`. The cash conversion cycle is undefined if any part is. The identity cash = income − ΔWC is asserted exactly. |

Evidence: `python3 -m intelligence.financial_oracle.evidence valuation`.

Cross-checks against the product kernels:
- **Python:**
  - `gefi_quant.discounting.npv` and `periodic_irrs`, including constructed multiple-root cases;
  - `gefi_quant.cash.project_cash`: static runway and zero-cash crossing;
  - `gefi_quant.working_capital.ratio_days` and `working_capital_period`.
- **TypeScript:** `@gefi/calc` `projectCash` and `workingCapitalPeriod`, run through `ts_probe_valuation.mts` with a resolve hook that maps the sources' `./x.js` imports to `./x.ts`.

### Audit at main `6958fd36` (valuation and working capital)

| Concern | Location | Finding |
| --- | --- | --- |
| NPV and IRR | `gefi_quant/discounting.py` (`npv`, `periodic_irrs`, Sturm, at most 13 flows) and `gefi_quant/capital_budgeting.py` (`appraise`) | Agree with the oracle, including multiple and tangent roots. |
| Runway | `gefi_quant/cash.py` (`project_cash` → `staticRunway`, `zeroCashCrossing`) and `packages/calc/src/cash-flow.ts` (`projectCash`); GF-M38 `runway.py`/`runway.ts` wrap them | Agree. The kernels refuse negative opening cash (`NEGATIVE_DOMAIN`), where the oracle reports `exhausted`. The static ratio is not reduced (e.g. `1000/250`); that is equal as a rational but not canonical. |
| Working capital | `gefi_quant/working_capital.py` and `packages/calc/src/working-capital.ts` (GF-M49) | Agree, including the undefined-component cases and a zero reconciliation residual. |
| WACC, terminal value, EV-to-equity bridge | none in `services/` or `packages/` | **No product kernel exists.** Text in `apps/web` and in model-specific modules (e.g. `re_development_appraisal.py`) mentions terminal values, but there is no shared corporate valuation kernel to check. The oracle is the reference for when one is written. |

## Contracts `gefi.financial-oracle.debt.v1` and `ledger.v1` (#1641)

Modules `debt.py` and `ledger.py`. The hand fixture `fixtures/debt-ledger-v1.json` has 32 cases, each with its derivation.

**Debt service from CFADS (`debt.schedule`).** Every contractual choice is an input; nothing is assumed.

| Topic | Rule |
| --- | --- |
| CFADS | May be negative. A negative available amount pays nothing. The resulting negative cash is reported, not clipped. DSCR = CFADS / scheduled service; it is labelled `negative` when CFADS < 0 and `undefined` when service is 0. |
| Priority | Fees (overdue first), then interest (overdue, then default interest, then current), then principal (overdue, then scheduled; the whole balance at the balloon). |
| Arrears | Anything unpaid becomes overdue. Default interest accrues each period at `arrears_rate` on overdue interest and principal, rounded with the named mode. |
| Grace | In the first `grace_periods` periods scheduled principal must be 0. Unpaid current interest is capitalised (PIK), and a grace period never counts towards default. |
| Default | `default_after` consecutive missed periods is an event of default. The schedule stops and the balance is accelerated. With `default_after = None`, arrears accumulate and the status is `arrears`. |
| Sweep and reserve | After mandatory service, `round(max(0, cash − reserve) × sweep)` prepays principal. A reserve shortfall is reported. |
| Invariants | Asserted every period: cash conservation, principal roll-forward, and due = paid + unpaid (+ capitalised) for each bucket. |

**Double entry (`ledger.Ledger`).**
- **Chart:** every account has a type.
- **Entries:**
  - lines must be strictly positive;
  - an entry must balance per currency and scale; a cross-currency entry that balances only after conversion is refused (`UNBALANCED`);
  - a refused entry changes nothing.
- **Cash:** every cash movement needs an activity tag (`UNCLASSIFIED_CASH_MOVEMENT` otherwise). The cash-flow statement is built from the tags and must reconcile opening cash to closing cash.
- **Accounting equation, per currency:**
  - before closing: A = L + E + (income − expense);
  - after `close_period`: A = L + E. All currencies close or none does.
- **Cash-flow period:** the statement shows the closed period until the next entry, which starts a new one. The caller then passes the previous closing cash as opening cash.
- **FX revaluation:**
  - translates foreign monetary balances at explicit closing rates;
  - refuses with `FX_RATE_REQUIRED` when a rate is missing, and with `CARRYING_AMOUNT_REQUIRED` when an open balance has no carrying amount;
  - releases the carrying amount of a settled account;
  - rounds the signed amount, so `floor` lowers a liability's (negative) amount;
  - returns the unrealised gain or loss and a balanced functional-currency adjustment.

Evidence: `python3 -m intelligence.financial_oracle.evidence debt`.

### Audit at main `6958fd36` (debt and accounting)

| Concern | Location | Finding |
| --- | --- | --- |
| Debt schedule | `gefi_quant/debt.py` (`debt_schedule`, GF-M48) | Agrees with the oracle on 400 generated single-facility scenarios: interest, fees, mandatory and sweep payments, closing principal and cash, unpaid amounts, and funding shortfall including the reserve. **The kernel has no arrears, grace or default terms:** `arrearsPolicy` must be `stop_on_missed_mandatory` and `interestCapitalization` must be `none`. On a missed payment before the final period it stops with `DEFAULT_OR_ARREARS_TERMS_REQUIRED`. The cross-check verifies that it stops at exactly that period (167 of 400 scenarios) rather than continuing silently. The oracle's arrears, grace and default results are therefore checked only against the hand fixture. |
| DSCR and covenants | none | `covenantStatus` is `not_evaluated_definitions_required` in the kernel. The oracle's DSCR is a reference only. |
| Journals | `gefi_quant/purchase_journals.py` and the model-specific merger and IRRBB ledgers | Each module checks its own balance. All 22 purchase-accounting journals from the reference cases post into the ledger oracle without a refusal. **There is no shared general ledger, trial balance, cash-flow statement or FX revaluation kernel** in `services/` or `packages/`. |
| TypeScript | none | There is no TypeScript debt or ledger kernel. The evidence reports `not_applicable`, not `pass`. |

## Limits and rollback

- Currency codes and exponents are checked for syntax only. Real exponents (JPY 0, BHD 3 and so on) must come from an approved catalogue, which is out of scope.
- No FX rate is sourced, cached or assumed.
- The cross-language check covers the three exported TypeScript money functions. Other TypeScript kernels are compared in later slices.
- The valuation oracle uses exact rationals and polynomial arithmetic. Its cost grows with the number of flows: about 40 flows is practical, and the hard limit is 400.
- The debt oracle covers a single facility. Multi-facility priority, draws, floating-rate paths and day-count calendars are compared only where the kernel accepts them (one term facility, ACT/365F, constant rate).
- No IFRS or GAAP classification, tax treatment or legal reading of default clauses is implied.
- Rollback: delete this directory and the `test_financial_oracle_*` files in `platform/ci/tests` and `platform/evaluation/tests`. No other file depends on them.
