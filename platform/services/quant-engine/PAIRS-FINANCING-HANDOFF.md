# GF-M58 conditional financing ledger

Refs #170 and #81. `pairs-financing-ledger-1.0.0` reuses the accepted
`pairs-trading-1.0.0` strictly-prior OLS, delayed fills and locked hedge schedule.
Legacy producer, numerical studies, receipts and shared admission remain
unchanged. No orders are sent. Full GF-M58 empirical status remains `not_run`.

## Explicit scope and financial rules

This is a **conditional frozen-schedule scenario**, not a new adaptive strategy.
After an unavailable-borrow/gross-limit refusal or an early recall, no new
signals replace the baseline schedule. Baseline decision/entry/scheduled-exit
identities remain in each record. A refusal has no invented zero-valued trade
return: it has a refusal status and no `netPnl`; aggregate realized cash stays0.

Common-currency adjusted closes, bar chronology and all financing terms are
caller supplied. Units are per one unit of y with x quantity locked at entry.
For spread direction d and hedge b, quantities are `q_y=d`, `q_x=-d*b`.
Negative b can make both legs long or both short. Zero-quantity legs consume
no borrow. Dollar neutrality, continuous risk limits, capital adequacy and
currency conversion are not inferred.

- Entry gross: sum absolute quantity times entry close; compare against the
  explicit `maxEntryGrossNotional`. This is an **entry** limit, not margin.
- Short legs must have available borrow at the actual fill. Any failure refuses
  the whole pair. A later unavailable short exits the entire pair at that close.
- Holding-interval gross PnL: sum `q*(p[t+1]-p[t])`.
- At opening close t, borrow is `sum(abs(q_short)*p[t]*borrowRate[t])` and
  funding is `sum(q_long*p[t]*fundingRate[t])`. Both accrue to close t+1.
- Recall earns/costs the preceding interval, then liquidates once. An already
  scheduled exit is not charged a second recall liquidation.
- Fee: baseline proportional fee times entry plus actual-exit gross.
- Slippage: declared adverse bps/10000 times the same two gross notionals,
  separate from fees. It is a cash cost approximation, not a measured quote.
- Net cash PnL: gross minus fee, slippage, borrow and funding. Short proceeds
  earn no rebate. There is no compounding, reinvestment or cash account.

Per-bar and per-trade net cash reconcile using absolute1e-12 times the sum of
absolute gross and costs, floored at1. Numerical output uses binary64 with no
cash posting or currency minor-digit rounding. Missing/null terms are errors;
explicit zero rates are valid. At most10000 closes and2000000 declared work
units are admitted. Closed schemas plus runtime dimensions, chronology, ranges,
unique controls and aggregate work checks prevent silent defaults.

## Actual execution and independent references

Source `d06dc9dc314cb51f9b00806d629ac6044969de25`, based on maina3c45328,
CPython3.11.16 on macOS arm64. Schema tests are in the existing evaluation lane
with jsonschema; producer tests remain stdlib-only. Exact source/import pins,
configuration identities, observed interface example and complete evidence are
under `declarations/pairs-financing-ledger-1.0.0*.json` and
`tests/reference_studies/pairs-financing-2026-12-07/`.

```sh
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation:platform/evaluation/tests \
  /private/tmp/s03-phaseb-python/bin/python -m unittest \
  test_pairs_financing test_pairs_financing_declaration -v
/private/tmp/s03-phaseb-python/bin/python \
  platform/services/quant-engine/tests/record_pairs_financing.py
```

**13/13 methods pass;42/42 independent rational comparisons pass**, maximum
absolute difference6.938893903907228e-18 against absolute1e-13. The reference
formulas do not use producer answers. q=(1,-2), y=(10,12,11,13), x=(4,5,6,5)
over three holding intervals give entry/exit gross18/23 and gross PnL1.
Fee41/100, slippage41/500, borrow3/10 and funding33/50 give net
**-113/250=-.452**. Recall at the second interval's end produces
**-514/125=-4.112**. Negative-beta both-long and both-short cases produce
**3.248** and **-6.122**, respectively. These are deliberately constructed
arithmetic cases, not market returns or evidence of profitable arbitrage.

Other tests cover zero-cost parity with the accepted baseline schedule,
entry borrow/gross refusal, available→refused→recall recovery, delayed entries,
future-price perturbation, exact nonnumeric identities, negative/zero hedges,
immutability, missing/negative/bool/duplicate/work errors, closed output variants,
source closure and proof-required refusal. Output schemas reject fabricated
live orders, unmeasured Sharpe metrics and experiment `passed`.

Full quant discovery: **1409 methods,1404 pass,5 fail**, no errors/skips. Clean
mainffc4aedb had1400 methods/1395 pass and the **same5** legacy archive-equality
failures (fixed-income, pairs, reversal, fund-PME and stat-arb). No quant source
changed in mainffc4aedb→a3c45328. Both actual logs are retained with manifest
checksums. Existing stricter replay assertions and historic receipts were not
changed. Focused test command13 also includes the4 declaration methods that
run separately from quant discovery.

## Integration and remaining acceptance

The declaration and observed public-entry examples are ready for S01/S02
review under the existing allowlist and evidence contracts. They do not create
an authorized execution, registered attempt, dataset grant, durable admission,
tenant entitlement or product capability. The existing underlying residual DF
and unrelated-control diagnostics remain caller-parameterized; they are not
verified discovery error rates or a fitted market study.

Remaining #170 requirements include permitted point-in-time historical pairs
with survivor/delisting treatment, a frozen discovery/train/validation/test
protocol and independent final holdout, regime/stability/cost robustness,
appropriate benchmark and multiple-testing/overfitting assessment, calibrated
bid/ask/borrow/recall/liquidity and partial-fill behavior, and durable authorized
result/product integration. No licensed data, actual borrow feed or registered
market final holdout was supplied. An adaptive financing-aware policy needs a
new specified protocol; this conditional ledger must not be presented as one.
Proof-required remains `blocked/UNSUPPORTED_CAPABILITY`; all fills are simulated.

## pairs-trading-1.0.0 declaration (S15-T07, Refs #170 criterion 1)

The core GF-M58 signal producer, `pairs-trading-1.0.0`, now has its own model-version declaration:
`declarations/pairs-trading-1.0.0.json`, with an observed example in `declarations/pairs-trading-1.0.0-example.json`.
Both are written by `tests/build_pairs_trading_declaration.py`, and `--check` fails when a committed file differs from a
rebuild. The producer is unchanged. The declaration pins `pairs_trading.py` (`0c3a98df…2b07`) and its import closure
(`__init__.py`, `cash.py`, `reference_common.py`, `strategy_common.py`). These are the same bytes that the #411
reference plan, the #918 unwind receipt and the frozen-pairs attempt 1 recorded. The closed input and output schemas
are written from the producer's validation code. The declaration states price-level units, the hedge ratio in units of
x per unit of y, a dimensionless z-score, cost as a fraction of gross notional, and P&L per unit of y. It also states
the strictly-prior fit window and delayed fills, binary64 arithmetic without rounding, and the missing-value refusals.

What it proves: the contract, the pins and the observed example match the current bytes. The three committed
reference cases fit the schemas. The frozen-pairs outcome stays `inconclusive`: the bootstrap interval
[-0.0074, 0.0087] does not meet the strict `> 0` rule. The full GF-M58 experiment stays `not_run`, and
`proof_required` stays `blocked/UNSUPPORTED_CAPABILITY`. No performance is claimed.

What stays blocked, and who decides:
- Permitted pair, borrow and funding data: the repository owner (#85, #1256), with S07 supplying dated data.
- An out-of-sample protocol and an admitted empirical GF-M58 experiment: the evaluation and admission owners (S08,
  S09). Thresholds wait on #1258.
- Registry version, authorized runs and the shared envelope: S06 (#82).
- UI availability: S12 and S13.
- Actual fill, borrow, collateral and recall policy: S01 and the model owner.
