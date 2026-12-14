# GF-M63 signed contract marks and exact PnL

Refs #175 and #81. Implements the bounded signed/zero-price observation gap
identified by merged #680. **`futures-calendar-marks-1.0.0` is descriptive
retrospective research, not a carry pricer or optimizer.** The accepted
`calendar_spread1.0.1`, roll-attribution producer, source/receipts and shared
contracts remain unchanged. Full GF-M63 empirical experiment stays `not_run`.

## Supported contract

Two distinct actual-contract price records declare common currency,
underlying/unit, positive multipliers, signed integer quantities, entry/exit
marks and dates, expiry/delivery dates and **exclusive** `exitBeforeDate`.
Negative and zero prices are valid. Adjusted continuous series are refused.
These are caller assertions, not verified contract masters or executable quotes.

Exact unit neutrality is `q_near*M_near+q_far*M_far=0`; no contract-count or
cash plug substitutes for this relationship. Each absolute leg exposure must
fit the explicit underlying-unit cap. Near expiry precedes far expiry and
delivery windows cannot overlap. Entry<exit; exit is strictly before both
caller cutoffs, and cutoff<=expiry<=deliveryStart<=deliveryEnd. Date-only checks
cannot infer exchange notice, broker restrictions, intraday rules or exit fills.

Spread is **far minus near**. Its change and price slope are retained at signed
or zero marks. The price slope uses ACT/365F expiry spacing. Log carry is
`log(F_far/F_near)/expiryGapYears` **only when both marks are strictly positive**.
Otherwise it is `unavailable/null/NONPOSITIVE_FUTURES_PRICE`, even if two negative
prices have a positive ratio. There is no arbitrary positive shift, clipped
return or omitted negative-price case. This is a curve diagnostic, not yield on
margin, expected investment return or a calibrated financing/storage rate.

Per-leg exact major-currency PnL is `q*M*(exitPrice-entryPrice)`.
Gross is the sum of both legs and equals far signed underlying units times the
change in far-minus-near spread. Six **total-position** cost lines are required:
entry crossing, exit crossing, fees, slippage, margin funding and roll cost.
They are nonnegative declared scenario amounts; missing/null differs from0.
Zeros exclude costs from this arithmetic and do not establish measured absence.
Exact net is gross minus all explicit costs.

Monetary values are Fractions/decimal strings. The declared reporting convention
rounds **each leg PnL and each cost line half-even** to the supplied currency
minor digits, sums those rounded amounts and subtracts costs. Rounded net and
its difference from exact net in minor units are both retained. A nonzero line
rounding diagnostic is never used as an economic balancing plug. Final minor
amounts use the existing signed64-bit checks; no cash posting occurs.

Execution availability is always `unavailable_contract_marks_only`, margin is
`unavailable_not_assessed`, and scenarios remain `simulated_only`. Common units
do not imply risk neutrality, funding solvency or executable spread prices.
No trading authorization, order, live feed or brokerage connection exists.

## Actual reference execution

Source `5e57d7a837e79d46ceed12f4be9bcd82742eb132`, based on maine3493188,
CPython3.11.16/macOS arm64. **22/22 tests pass**:9 new producer,4 declaration
and9 existing calendar/roll methods. **36/36 independent reference comparisons
pass** across4 authored synthetic cases. Monetary expectations are exact
Fractions or minor-unit integers, tolerance0. Positive-domain log values use a
separate CPython `Decimal.ln` oracle at60 digits, absolute tolerance1e-12.
Other cases require explicit unavailable state, not a numeric substitute.

| Synthetic case | Exact gross major | Explicit costs major | Exact net major | Rounded net minor |
|---|---:|---:|---:|---:|
| near70→70.50, far71→72.30, opposite1000-unit legs | 800 | 88 | 712 | 71200 |
| near-37.63→-30, far20→21 | -6630 | 88 | -6718 | -671800 |
| near0→0, far2→3 | 1000 | 88 | 912 | 91200 |
| one-unit half-cent leg case | 0.01 | 0 | 0.01 | 2 |

The last case has near leg-.005 and far leg+.015. Half-even reporting gives
0 and2 minor, while exact net is1 minor: the visible rounding difference is
1 minor. Reversing the direction gives-2 reported versus-1 exact minor, residual
-1. These figures are constructed arithmetic, not observed market returns or
historical WTI data. The default source IDs explicitly identify synthetic marks.

The **unchanged legacy financial owner replay actually passes9 cases/20
independent checks**, with full experiment `not_run`. Source/date/unit/limit,
negative/zero mark, multiplier mismatch/recovery, exclusive cutoff, leap day,
rounding, missing/bool/null/invalid price/context/cost, immutability and proof
refusal checks pass. Schemas reject fabricated margin approval, live execution,
numeric unavailable carry and full-experiment success.

```sh
PYTHONPATH=platform/evaluation:platform/evaluation/tests:platform/services/quant-engine:platform/services/quant-engine/tests \
  /private/tmp/s03-phaseb-python/bin/python -m unittest \
  test_m63_futures_calendar_marks test_futures_calendar_marks_declaration \
  test_m63_calendar_spread test_m63_calendar_roll_attribution -v
/private/tmp/s03-phaseb-python/bin/python \
  platform/services/quant-engine/tests/record_futures_calendar_marks.py
```

Full inputs/outputs, independent expected amounts and differences, tolerances,
test log, legacy owner replay and runtime/binary/source/log digests are retained
in `tests/reference_studies/futures-calendar-marks-2026-12-07/`.
Closed declaration and observed example:
`declarations/futures-calendar-marks-1.0.0*.json`, model definition
`model-calendar-spread-optimizer`, proposed version
`futures-calendar-marks-1_0_0`. The declaration pins its exact import closure.
It adds no shared schema, API route, tenant activation or durable result.

## Remaining original acceptance

S01/S02 can review this separate observation component; do not silently substitute
it for the positive-price carry or option pricer. Shared result/admission,
authorized execution and genuine product availability remain open. Full #175
also requires the approved contract master/cutoff/margin rules, permitted
timestamped bid/ask/depth and inventory vintages, realistic crossing/funding/
variation-margin and failed-liquidation policies, registered forecasting/risk
and held-out benchmark evaluation, and appropriate seasonality/regime evidence.
The merged research specification is preserved; its proposed method/performance
thresholds have not been executed by this algebraic component. Proof-required
remains blocked/UNSUPPORTED_CAPABILITY. No full issue closure is claimed.
