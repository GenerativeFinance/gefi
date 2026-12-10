# GF-M56 forward-consistent paper scenarios

Refs #168. Base `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`; branch
`codex/s03/168-carry-paper-scenarios`. No market observations, optimization
performance or live execution are claimed. Full GF-M56 remains `not_run`.

## Preserved owner work and registration

The accepted `carry-trade-1.0.0` producer is unchanged. Reference admission #411
is merged (`b2eebb5d`, reviewed head `03fcbf6ab4fa3113c8e1aae96e87047da008c59b`).
Coordination was posted on #411/#168/#57; the producer, four frozen reference
cases, `s07_model_references.py`, reference plans and old receipts stay intact.
No shared schema/API/UI/CI file changed.

Protocol `evaluation/protocols/gfm56-carry-paper-v1.json` and its full16-case
fixture were committed and pushed as `d99aca596a648440aacb0f7e0b54eb7fae3c7593`
before evaluation. It fixes the comparator, population, day-count and fee rules,
metrics, tolerances, and zero-violation mechanical gates. Fixture SHA-256:
`6c23cb2f458996a7d93df982060045c681d2f59118ad25161f1ce8ba83f0b418`.
There is no fitted parameter, strategy selection, blinded holdout or empirical
threshold. All cases are authored paper inputs, including future calendar dates.
No scenario frequencies represent market probabilities.

First recorded attempt ran on `de172de59cf738b1b53765c3581b379fb81f2e2a`,
CPython3.11.16/macOS arm64: **16 cases /977 checks, all six mechanical criteria
passed**, zero violations;0.030 seconds against a60-second bound. Maximum
numeric difference: **4.1549152691694e-9 quote units**, below the registered
1e-6 monetary/tail tolerance. Posted strings and exact rational identities use
zero tolerance; dimensionless float tolerance is1e-10. The original owner
admission separately replays **passed** on its four cases.

## Independent accounting and frozen comparator

FX convention is quote currency per one base-currency unit. All paper cash
components are JPY major units unless stated otherwise. Base notional is
AUD1,000,000, initial spot100, collateral JPY25,000,000, entry leverage4.
Collateral earns no interest/rebate and there is no automatic margin liquidation.
Fees are5bps at entry/exit; the forward comparator pays2bps hedge cost.

The independent reference imports no producer accrual, CIP, posting or risk
helpers. It uses Fraction/Decimal and actual calendar dates:

- Interest on original base notional accrues over each interval at the rate
  fixed at its start; a mark's new rates apply only to the next interval.
- Base interest is translated at the interval's closing spot. Principal FX
  movement and revaluation of PREVIOUSLY accrued interest are separate.
- Quote funding accrues on original quote principal under its own day count.
- Total holdings at final spot reconcile exactly to the interval cash/FX sum;
  fees are posted once and minor units use half-even rounding.

At entry, freeze `H=N*(1+rb*Tb)` and the quoted forwardF. The parity comparator is
`F_theory=S0*(1+rq*Tq)/(1+rb*Tb)`. At maturity use ACTUAL base interestI and quote
fundingJ: `H*F+(N+I-H)*S_T-N*S0-J-entryFee-hedgeFee-residualCloseFee`.
The residual close fee applies only to uncovered base holdings. Neither H nor F
is resized using future rates or prices. Under fixed rates and exact parity,
gross covered proceeds cancel the financed liability, leaving actual costs.
Funding jumps still change the liability; uncertain base interest can leave an
over/under-hedged currency residual. See [BIS on covered interest parity and
cross-currency basis](https://www.bis.org/publications/qr-201609/covered-interest-parity-lost-understanding-cross-currency-basis).
No actual hedge quotation or data authenticity is established here.

## Actual paper outcomes

Amounts in this table are **JPY millions**, not returns or expected profits.
Carry means gross translated deposit interest; funding and principal/interest
FX movement stay separate. Costs are deducted in net PnL.

| Case | Carry | Funding | Principal + interest FX | Unhedged net | Fixed-entry forward net | All-in drawdown |
| --- | --- | --- | --- | --- | --- | --- |
| Flat, parity-consistent | 2.400 | 1.200 | 0 | 1.100 | -.070 | .050 |
| Spot appreciation | 2.482 | 1.200 | 5.038 | 6.2175 | -.070 | .0525 |
| Spot crash | 2.168 | 1.200 | -15.128 | -14.2525 | -.070 | 21.564 |
| Funding +200bps after day90 | 2.400 | 2.700 | 0 | -.400 | -1.570 | .650 |
| Base-rate cut, spot appreciation | .946 | 1.200 | 15.089 | 14.7275 | -1.7958625 | .0575 |
| Volatility-only spike | 2.400 | 1.200 | 0 | 1.100 | -.070 | .050 |
| Combined crisis | 2.136 | 4.950 | -15.096 | -18.0025 | -3.820 | 21.026 |
| Negative funding rate | 2.400 | -.500 | 0 | 2.800 | -.070 | .050 |
| Costs only | 0 | 0 | 0 | -.100 | -.070 | .100 |

For the base-rate cut, actual base interest is9000AUD against24000AUD assumed
by the frozen hedge, leaving a15000AUD short residual. Its JPY1,725,000 value
at115 spot, JPY70,000 entry/hedge fees, and JPY862.50 residual close fee explain
the JPY1,795,862.50 loss. Gross interval carry946000 plus interest FX89000 equals
the full9000AUD interest valued at115 (JPY1,035,000); there is no currency plug.

The standalone leap case covers February29: base accrual30/365 and quote30/360.
Its independently rounded12-place forward leaves only a disclosed sub-micro
quote-unit parity residual. Unhedged net is JPY227625.5707762557.

Quote age exactly1 day is allowed; age2 is `unavailable_stale_quote`. Entry
leverage exactly4 is allowed;100000000/24999999 is `infeasible_leverage`.
Zero spot and negative notional are refused. The truncated path stops at day270:
its prefix PnL is retained, while the maturity forward comparator is **unavailable**.
None of these controls is replaced with a zero-return or extrapolated trade.

## Drawdown and tail limitations remain visible

All-in drawdown includes the immediate entry debit, each supplied mark, and
the terminal exit debit. It is in quote units and as a fraction of collateral;
it is not intraday drawdown. The legacy producer's field omits separate entry
timing and the final exit debit. In the cost-only case it reports JPY50,000,
while the correct all-in paper path has JPY100,000. Even the profitable flat
case has JPY50,000 entry-cost drawdown versus the legacy field's zero. Both
measurements and their gap are retained; no historic producer or receipt was
rewritten. A versioned output/policy correction is still an acceptance gate.

The legacy `hedged` output is an entry-rate illustration. It remains at the
conditional JPY−70,000 in the funding-shock case; it must not be represented
as the realized floating-funding comparator's JPY−1,570,000. No intermediate
forward curves were supplied, so hedged-path drawdown is unmeasured.

At declared z2.326, normal tail sensitivity rises from JPY27,912,000 to
83,736,000 when volatility triples. Cash PnL stays identical in the vol-only
case. This is a scenario sensitivity, **not calibrated VaR, empirical tail
coverage or a crisis probability**. Mark-time funded-asset/equity leverage
is diagnostic only: an ongoing margin/forced-liquidation contract is absent.

## Verification and reproduction

From repository root (actual interpreter `/private/tmp/s03-phaseb-python/bin/python`):

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests \
  python -m unittest discover -s platform/evaluation/tests -p 'test_gfm56_carry_paper.py' -v
PYTHONPATH=platform/services/quant-engine python -m unittest discover \
  -s platform/services/quant-engine/tests -p 'test_carry_trade.py' -v
python platform/evaluation/gfm56_carry_paper.py /tmp/gefi-carry-new-attempt.json
```

Nine new and seven accepted producer methods passed: **16/16, zero skips**.
The unchanged canonical `run_python_suite` collected9+7, both passed. The normal
Node shared-study discovery test also passed5/5. Direct shared readback returns
one protocol-bound `GF-M56-PAPER` attempt, mechanical status passed, admission
`not_admitted`. Original full-model experiment status remains `not_run`.

From `platform/apps/api`, shared checks use
`node --import tsx --test ../../ci/tests/registered-studies.test.mts`.
The recorder requires clean committed source, unchanged registration/fixture
bytes and accepted source pins; it refuses overwriting an existing attempt.
Full observations, expected rational values, actual differences, source and
environment identity, owner-reference replay and logs are retained under
`evaluation/results/gfm56-carry-paper/`.

## Exact remaining gates

#168 stays open. This is a single-FX-position paper validation, not a general
portfolio optimizer or a permitted-data performance study. Reviewed producer
semantics/versioning are still needed for cost-inclusive drawdown, realized
floating-funding hedge presentation and incomplete maturity states. Permitted
dated executable spot/forward quotes, financing/collateral/borrow terms,
counterparty and basis data, calibrated tail coverage, liquidity and margin
policy are missing. No empirical investment-utility criterion was measured.

The runtime owner must bind the reviewed model declaration, current project
activation, actual data/source rights, authorized durable attempts/artifacts
and read-time permissions through existing infrastructure. Shared result
admission and genuine workspace availability/recovery remain open. This PR
adds no parallel registry, production API/UI, exchange connection, live order
or FZKML capability, and grants no financial or regulatory approval.
