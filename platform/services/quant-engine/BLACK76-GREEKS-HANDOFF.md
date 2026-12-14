# GF-M64 forward derivative component

Refs #176 and #81. `black76-forward-greeks-1.0.0` is a separately versioned
numerical component, not a surface calibration or complete options-arbitrage
model. Legacy `vol_arb`, `quote_iv`, SVI, shared contracts and archived outcomes
are unchanged. All scenario execution is simulated. Full GF-M64 empirical
experiment status stays `not_run`; proof-required is `UNSUPPORTED_CAPABILITY`.

## Reproduced numerical defects

Legacy `vol_arb.greeks` computes put delta as `D*(CDF(d1)-1)`. For supplied
F600,K100,D.95,T1,vol.2 it returns0, while the independent80-digit price
derivative is approximately **-6.265094836803862e-20**. The new direct
complementary erfc tail returns **-6.265094836803974e-20**. This is a small
tail sensitivity, not a claim of material hedging profit.

The independent oracle initially also refused the discount sensitivity at
F=K=100,D.95,T1,vol1e-6. The frozen price routine's CDF subtraction yields
3.78995166432361e-5 versus reference3.7899516638134525e-5. The new component
uses the exact ATM identity `D*F*erf(vol*sqrt(T)/(2*sqrt(2)))`, yielding
3.789951663813452e-5. No reference tolerance was widened. Off ATM, it reuses
the accepted frozen quote-IV price rather than creating another price engine.
`legacy-reproduction.json` retains full inputs, before/new observations and
independent values.

## Formula, unit and boundary contract

With `s=vol*sqrt(T)`, `d1=log(F/K)/s+s/2`, the PV derivatives per underlying unit
hold all other inputs fixed:

- Call forward delta: `D*Phi(d1)`; put forward delta: `-D*Phi(-d1)`.
- Gamma: `D*phi(d1)/(F*s)`.
- Vega: `D*F*phi(d1)*sqrt(T)`, per unit annualized decimal volatility.
- Calendar theta: `-D*F*phi(d1)*vol/(2*sqrt(T))`, **fixed forward and discount**.
- Discount sensitivity: `price/D`, per unit discount factor.

These are forward PV Greeks. They are not spot Greeks or rate rho, and theta
excludes forward/discount drift. QuantLib's reviewed
[Black76 interface](https://raw.githubusercontent.com/lballabio/QuantLib/v1.40/ql/pricingengines/blackformula.hpp)
also distinguishes forward derivatives and total standard deviation from
annualized volatility. **QuantLib was source-reviewed, not executed.**

Position sensitivities multiply by signed quantity times contract multiplier.
Prices are common-currency/underlying-unit, scenario PnL is common-currency PV.
No minor-unit posting or cash rounding is performed. F,K,D,multiplier must be
positive; vol0..5,T0..50; signed quantity and up to16 unique scenarios are bounded.
Inputs are decimal strings; missing/null values are refused, zero is explicit.

At zero time or volatility the price is intrinsic and all per-unit Greeks are
unavailable. No arbitrary derivative is assigned at a kink. A zero position
has zero position derivatives. A missing initial delta leaves hedge and net
scenario PnL null, with option PnL and declared costs still visible. Binary64
normal-tail underflow is explicitly labeled.

Scenarios change only F and vol, holding time and D fixed. The fixed initial
PV-delta hedge is `-positionDelta*(newF-F)`; net is option PV change plus hedge
minus absolute position size times declared cost/unit. This is a revaluation
diagnostic, not an intertemporal futures cash/borrow/margin or execution strategy.

## Independent evidence actually executed

Source **592959ce37afb6906c2006a561bcec514abfe903**, base maina3c45328,
CPython3.11.16/macOS arm64. A standalone builder with **no model imports** ran
**mpmath1.3.0 at80 digits**. It numerically differentiates the high-precision
lognormal payoff expectation ([mpmath derivative method](https://mpmath.org/doc/1.3.0/calculus/differentiation.html))
for five sensitivities and checks four price cases by direct payoff quadrature.
CI consumes its frozen output and needs no mpmath dependency. The artifact is
`tests/reference_studies/black76-greeks-independent-2026-12-07.json`, SHA256
`2e9c913f8af27030692ec36f2eab29e46a89414c9134e7a48a8df2b5fdda6b8a`.

Actual **11/11 producer/declaration tests**, **72/72 comparisons** (12 prices,
60 derivatives) pass. Maximum relative Greek difference
**6.969613729434465e-13** against5e-12; maximum price difference
**6.970311109235289e-13** against1e-9. Absolute tolerance1e-300 ensures small
tail Greeks cannot disappear under a loose absolute threshold. Four direct
payoff integrals agree within1e-65. Other checks cover put/call price and Greek
parity, double finite differences for all five derivative conventions,
negative-rate discounts, short expiry, low/wide volatility, signed/zero position,
adverse costs, unavailable boundaries, labeled underflow, invalid inputs,
immutability, closed schemas and exact source/oracle pins.

```sh
# Independent optional builder refuses to overwrite an existing oracle.
/private/tmp/s03-phaseb-python/bin/python \
  platform/services/quant-engine/tests/build_black76_greeks_reference.py
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation:platform/evaluation/tests \
  /private/tmp/s03-phaseb-python/bin/python -m unittest \
  test_m64_black76_greeks test_black76_greeks_declaration -v
/private/tmp/s03-phaseb-python/bin/python \
  platform/services/quant-engine/tests/record_black76_greeks.py
```

Observed full quant discovery: **1407 methods,1402 pass,the same5 legacy
archive-equality failures** as clean current-main baseline1400/1395. No errors
or skips. Both logs are retained. New7 producer methods enter the existing
relative-value group once;4 declaration methods enter the evaluation group.
No CI or frozen policy was changed.

## Adoption and remaining original criteria

The closed declaration and observed example are under
`declarations/black76-forward-greeks-1.0.0*.json`; source/runtime/oracle/input and
observation provenance is in
`tests/reference_studies/black76-greeks-2026-12-07/manifest.json`. They supply a
model-local component for S01/S02 review, not an activation, authorized run,
durable attempt, data grant, shared envelope or UI capability. Consumers must
explicitly adopt this version; existing vol-arb output is not silently upgraded.

Remaining #176 requirements include a specified calibrated surface/model path,
permitted contract-stamped bid/ask data, genuine calibration/holdout separation,
registered noisy/inconsistent-surface fit and stability evaluation, realistic
hedging/cost/financing uncertainty and retained authorized product results.
The existing supplied Black76 residual and SVI numerical evidence remains
accepted in its measured scope. This new derivative evidence does not establish
market mispricing, SABR/Heston, arbitrage profitability or complete model release.
