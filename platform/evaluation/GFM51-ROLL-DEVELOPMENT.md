# GF-M51 roll-date development sensitivity

Refs #163. New synthetic development exercise, separate from open #803's
registered experiment and retained-reader work. No model parameters are selected
from these results. The original final result stays **inconclusive**; no final
population is generated, imported or scored here.

## Frozen design and exact producer

Base main `45c9c2baf2ba1f51bac40055766586f6cdddc1bc`. Fixture and protocol were
committed at `c405056c`, cash-account conventions clarified at `ed359304`, and
the complete protocol/fixture/runner existed at
`c8ec152a` **before the first execution**. `results/gfm51-roll-development/registration.json`
verifies their Git bytes and that no output existed at the executing source.
There is no randomized population: five authored panels,13 synthetic business
sessions from4–20January2027 and three close-roll dates (bar4/6/8:
8/12/14January). All15 configurations are retained. No holdout or significance
test, no cost/lag/parameter search, and no nominated winner.

Fixed in every configuration: `trend-following-1.0.0`,
`time_series_momentum`, fast1/slow3, lag1, long/short unit exposure,
`signal_bar_only`,5bps per unit traded notional. Lookback3 makes these short
cases hand-auditable; it does not replace #803's momentum250 nomination.
The comparator is the same panel rolled at nominal bar6. Producer buy-and-hold
summaries are also retained. Front/deferred expiry dates exceed every session;
there is no real exchange or delivery calendar.

Exact unchanged producer SHA-256:

| File under `services/quant-engine/gefi_quant` | SHA-256 |
| --- | --- |
| trend_following.py | 5442d2491e629357d4d6330125d010a3106f925c65f4b1eee128b275c045d711 |
| directional_common.py | 6cda73bb843566f40f29add5039527a55062d51f3ba0d407b9d0be46a7916d1e |

The protocol additionally pins cash/reference helpers. `load()` refuses changed
producer or fixture bytes. This model-local runner creates no shared registry,
admission system, activation capability or live order path.

## Two distinct accounting units

The accepted producer uses **unit equity exposure**, return compounding and a
cost of5bps×absolute exposure change. It does not charge a separate roll when
exposure stays constant. That accepted behavior is preserved and displayed.

The independent **USD futures cash ledger** maps each signed signal to exactly
one contract, with multiplier10USD per price point, and initial cash100,000USD.
For each interval, `P&L = contracts × multiplier × (same-contract end − start)`.
There is no exchange of contract principal at the roll. Flat transaction rate
is always5bps. Ordinary trade fees use absolute contract-count change times
the current mark and multiplier. A roll closes the old contract at its outgoing
same-day close and opens the new contract at its incoming close:

`roll fee = 5/10000 × 10 × (|old contracts|×outgoing mark + |new contracts|×incoming mark)`.

No exit fee is added after the final mark. Cash bridge is exactly
`ending cash − initial cash = sum(gross variation-margin P&L) − sum(fees)`.
All calculations are rational;12-place displays are for inspection, without
cent settlement rounding. This is a paper cash ledger without margin, funding,
collateral interest, borrow, capacity, latency or partial fills. Its USD P&L
must **not** be equated to the producer's percentage return: the position sizing
and denominator are different. Earlier switches to2×priced contracts increase
fixed-contract notional even when percentage-return controls are identical.

Signals use only the last three already-closed held-contract relatives; lag1
selects the exposure for the following interval. At roll close `t`, the return
ending `t` uses the outgoing contract; the following interval uses the incoming
contract's close as base. Inter-contract mark gaps are not earned returns.
The oracle reads each raw contract's endpoint marks and multiplies past price
relatives; it does not reuse producer roll adjustment, signal, position or
accounting helpers. Producer summaries/equity are compared within5e-13 because
their published strings are rounded to12places. Cash and attribution residuals
must be exactly zero.

## Actual results

All15 configurations reconcile; numerical status **passed**, empirical
performance **not_measured**. This is not a new GF-M51 predictive pass.
Full positions, raw marks, configurations, producer outputs, both return units,
all180 cash intervals and45 around-roll rows are retained in
`results/gfm51-roll-development/development-1.json`. `summary.json` gives the
compact comparison. No negative result is filtered.

| Synthetic panel | Roll | Producer normalized net return | One-contract gross P&L USD | Fees USD | Net P&L USD | Net change vs nominal USD |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| deferred reversal | early | 1.2579560965% | 20 | 3.95 | 16.05 | −162.32 |
| deferred reversal | nominal | 17.3428061185% | 180 | 1.63 | 178.37 | 0 |
| deferred reversal | late | 17.1931341719% | 180 | 1.67 | 178.33 | −0.04 |
| front reversal | early | −3.9261873952% | −40 | 3.72 | −43.72 | −98.83 |
| front reversal | nominal | 4.9588272719% | 60 | 4.89 | 55.11 | 0 |
| front reversal | late | 2.3681080092% | 40 | 4.92 | 35.08 | −20.03 |
| flat then trend | early/nominal | 7.8833829365% | 100 | 0.63 | 99.37 | 0 |
| flat then trend | late | 8.2802083333% | 100 | 1.67 | 98.33 | −1.04 |

Both parallel-price controls have identical producer positions and normalized
returns across all roll dates, despite2×incoming levels. Their one-contract USD
results differ because notional changes, as declared. Rising early/nominal/late
net P&L is3478.895103442/3170.972911942/2798.387060227USD; falling is
818.892277038/694.420265538/593.597936223USD. These deliberately extreme authored
10%per-session controls measure arithmetic and scaling, not plausible profits.

Every convention also reports an exact, fixed-order attribution versus nominal:
change held-contract price movements at nominal positions; then change to
candidate positions; then subtract the cash-fee difference. The three effects
sum to the observed net USD difference with **zero residual in15/15 cases**.
This is a descriptive decomposition with an explicit order, not a unique
economic attribution or a recommendation to choose an earlier/later roll.

### Independent hand checks around rolls

Front-reversal early roll: one long FRONT126→120 loses60USD. Its entry fee is
126×10×5/10000=0.63USD. At the next close, close that long at120 and open one
short DEFERRED at164. The164→165 interval loses10USD; its two-leg fee is
(120+164)×10×5/10000=1.42USD. Cash becomes99,927.95USD. Neither the44-point
mark gap nor the naïve164/126 stitched return is booked as a gain.

Deferred-reversal nominal roll keeps+1 exposure but closes FRONT112 and opens
DEFERRED108. Producer exposure-change charge is zero; the independent cash fee
is(112+108)×10×5/10000=1.10USD and the108→110 interval earns20USD gross.
Flat early/nominal rolls have zero contracts and zero fees. These literal
reference amounts are tested independently of the ledger's output formulas.

## Focused verification and reproduction

Python3.12.16, macOS. Normal counted `platform/ci/run.py:run_python_suite`:
**13/13 new evaluation**, **7/7 unchanged trend core**, **8/8 shared sensitivity**
methods passed with zero failures/skips. The latter module includes3trend,
2reversion and3breakout methods; it is not eight new trend tests. Commands and
raw output are retained in `results/gfm51-roll-development/{tests,producer-tests}.txt`.

From repository root:

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine python -m unittest discover -s platform/evaluation/tests -p 'test_gfm51_roll_development.py'
PYTHONPATH=platform/services/quant-engine python -m unittest discover -s platform/services/quant-engine/tests -p 'test_trend_following.py'
PYTHONPATH=platform/services/quant-engine python -m unittest discover -s platform/services/quant-engine/tests -p 'test_directional_sensitivity.py'
PYTHONPATH=platform/evaluation:platform/services/quant-engine python platform/evaluation/gfm51_roll_development.py --verify platform/evaluation/results/gfm51-roll-development/development-1.json
```

For a fresh **development-only** output, choose a new absent path with
`--output /tmp/gfm51-roll-development-fresh.json`; exclusive creation refuses
overwriting a previous record. Replay matches every retained field except the
separately recorded execution environment/source. Tests cover exact cash and
attribution identities, source pins, mutation refusal, positive/zero/negative
P&L, missing/nonpositive marks, units, date order, lag/warmup, future-data
perturbation, caller-independent half-even display rounding and input immutability. No protocol or threshold was tuned after
execution.

An additional display-rounding test initially exposed `0E-12` instead of the
declared fixed-place zero. Explicit half-even formatting now passes independently
of the caller's Decimal context. The original failed test log is retained as
`rounding-initial-test-failure.txt`; the original development report still
reproduces exactly. This changes display formatting, not any frozen parameter,
criterion, numerical outcome or #803 artifact.

The position readback also refuses truncated populations, a relabeled bar date
and a mismatched interval count, even when aggregate summaries are unchanged.

## #803 preservation and remaining gates

Exact open #803 head inspected: `026e15d13fa874d4865dfb2573afcc9bae686654`.
Its protocol, development and final bytes are hash-checked in
`context-preservation.json`; final digest remains
`21243cceb3db70c443bcb0d124bbf7c45dac4d61f33286588092d3c88ecd7258`.
Final remains inconclusive, primary+0.057642915458113925 annualized net Sharpe
difference,95% interval[−0.16637651784937882,0.29085863921150834]. None of that
study's runner, population, bootstrap inputs or final scoring is executed here.
Missing per-market retained artifacts identified in #803 remain missing.

#163 stays open for reviewed roll/execution/sizing/financing policies, permitted
point-in-time histories and separately registered empirical evaluation, exact
authorized activation/snapshot/current rights, durable attempt/artifact/shared
admission and product availability. This development exercise adds bounded
roll-convention sensitivity and exact financial references; it does not replace
those acceptance gates or establish historical predictive performance.
