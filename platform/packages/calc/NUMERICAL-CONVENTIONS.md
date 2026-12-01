# Cash numerical conventions — #65 independent component

Algorithm version: `cashflow-1.0.0`. Scope: deterministic, single-currency,
calendar cash projections and independent reference evidence. These are pure
domain functions, not a competing shared service/registry/result contract.
Session 02 owns publication through `@gefi/schemas`; Session 01 owns API/tool
and persistence adapters, and Session 05 owns presentation.

Entry points:

- TypeScript: `projectCash`, `formatMoney`, `roundEven` from `@gefi/calc`.
- Python: `gefi_quant.cash.project_cash`, `format_money`, `round_even` with
  `PYTHONPATH=platform/services/quant-engine`.

Every input field is required. No input is filled with sample cash, costs,
receipts, growth, currency or the current date. Demonstrations supply a complete
labeled fixture as input. The supported domain is intentionally bounded:

| Convention | Exact rule |
| --- | --- |
| Currency | One declared uppercase three-letter code plus explicit `minorDigits` 0..6. This validates syntax, not an authoritative ISO currency/exponent catalogue. Integration must validate the chosen code/exponent metadata. Event currencies must match. No FX implementation. |
| Money | Canonical signed integer strings in [-2^63,2^63-1], including amounts above JavaScript's safe-number limit. No floats, exponent syntax, whitespace, leading zeros or negative zero. Opening cash, operating threshold, recurring receipts/payments are nonnegative; projected closing cash and dated external flows may be negative. |
| Arithmetic | Python integers and TS BigInt. Reject overflow in posted flows/balances; never wrap, clip or silently convert to Number. |
| Rate | `growthPpm` is a monthly parts-per-million integer, -1,000,000..1,000,000. 10,000 means 1%; -1,000,000 means -100%. No annual/monthly rate conversion is inferred. |
| Precision | Round generated recurring receipts to minor units at each monthly posting boundary using nearest, ties-to-even. Growth is applied between periods; period 1 uses the supplied base amount. No accumulation of unposted fractional money. |
| Time | Strict real Gregorian YYYY-MM-DD dates, UTC calendar semantics. Start is the first day of a month. Horizon is 1..600 complete months, `[startDate,endExclusive)`. Year overflow is rejected. No business-day/holiday adjustment. |
| Recurring cash | Costs post on the last calendar date of each period. Base receipts accrue for period 1 and collect on that period's last date plus the explicit nonnegative `collectionDelayDays` (0..3660). Receipts collecting after the horizon are reported as pending; they are not cash within the horizon. |
| Other dated flows | Unique IDs, explicit date/amount/currency. Reject events outside the horizon instead of dropping them. All cash movements on one calendar date net together; no invented intraday ordering. |
| Series | `points` contains the opening observation and every posting date, including month-end observations with zero flows. `periods` aggregates those same points into monthly openings, inflows, outflows and closings. |
| Static runway | Separate `staticRunway`: opening cash / (base monthly payments - base monthly receipts), in months, as an exact rational numerator/denominator when burn is positive. Otherwise tagged `unbounded`, with null numeric components. It does not predict a calendar crossing and ignores delayed/funding timing by definition. |
| Projected threshold | `thresholdCrossing` identifies the first point with cash **strictly less** than the operating threshold. Equality is not a breach. `zeroCashCrossing` uses cash **less than or equal** to zero. Opening cash is checked before same-day postings. |
| Unavailable crossing | `status=not_reached`, `date=null`, `pointIndex=null` means no observed crossing in the declared horizon, not an infinite calendar date or a prediction beyond that horizon. Never emit -1/NaN/Infinity sentinels. |
| Presentation | `formatMoney` uses exact decimal formatting with the recorded currency/exponent. A different display currency raises `FX_REQUIRED`; formatting cannot perform currency conversion or change numeric values. |
| Failures | `NumericalError` provides a stable code and field. Missing/unknown inputs, invalid dates/domains and overflow fail rather than produce plausible output. API mapping of these domain errors remains an integration task. |

The same-day netting and calendar-close convention cannot establish intraday
liquidity sufficiency. Cash paths may go negative and recover; this is reported,
not interpreted as permission to borrow. External events describe cash only and
do not establish a balance sheet, tax treatment or financing instrument terms.

## Handoff and compatibility boundary

This component implements the new numerical semantics without silently widening
the existing `CalculationRequest`/`CalculationResult` wire schema. That schema
currently cannot express required currency/timing context, exact money, separate
static/projected metrics or tagged unavailable values. Sessions 01/02 must bind
the existing shared contracts and adapters before integrated acceptance of #65.
Do not cast these exact results into a numeric-only `metrics` record or encode
unavailable values as -1. UI charts should plot `points`; monthly summaries alone
can hide a within-month breach followed by recovery.

The legacy `runRunwayCalculation` and the prototype route in quant `main.py`
remain migration targets with their historical defaults/semantics. This PR does
not claim those ordinary API routes have already adopted the corrected core.
Replacing them before the shared/API handoff would break callers without an
accepted representation for missing context and unavailable outputs. Keep #65
open until that integration removes the legacy defaults and the UI uses the
matching points/crossing result.

## Independent evidence

`fixtures/cash-flow-v1.json` contains 15 hand-reconciled cases, expected monthly
cash balances, strict threshold/zero dates, static status, pending receipts,
zero-minor-unit tolerance and explicit rate units. Cases cover growth versus
static burn, collection delays, funding, within-month recovery, same-day
netting, threshold equality, leap February, ±100% growth bounds, half-even ties,
no crossing, zero burn and money above Number's exact-integer limit.

Python unittest independently checks recurring cash against a Decimal recurrence
using `ROUND_HALF_EVEN` and static runway against `Fraction`. A fixed-seed set
of 100 further cases verifies cash conservation and first-point identity. The
TS suite checks the hand fixtures and compares every complete result with an
actual Python subprocess. It also runs the independent Python suite and fails
if no tests collect. No external market data or predictive accuracy is claimed.

```sh
cd platform
pnpm --filter @gefi/calc typecheck
pnpm --filter @gefi/calc test
PYTHONPATH=services/quant-engine python3 -m unittest discover -s services/quant-engine/tests -v
```

`GEFI_PYTHON` can select the explicit Python executable used by the TS suite.
With `GEFI_NUMERICAL_REPORT=/absolute/path/result.json`, the conformance test
records expected/observed outputs from both runtimes, exact tolerance, algorithm
version, source revision and Python/Node versions. This is partial numerical
evidence; the full GF-M experiments remain `not_run`. Registry, authorized run
provenance, shared result ingestion and UI acceptance remain outside this slice.
