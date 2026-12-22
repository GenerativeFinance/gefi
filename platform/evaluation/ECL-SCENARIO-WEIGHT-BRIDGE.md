# GF-M81 scenario-weight allowance bridge

This synthetic reference uses the existing `ecl-1.0.0` producer with a fixed
exposure book and two scenario-weight sets. It first applies the alternate
weights to the original stage's conditional losses and then lets the producer
recompute stages and horizons. The exact residual reconciles the change in
posted allowance to the mix effect, the horizon effect and the change in
exposure-level half-even rounding. Attribution is ordered and depends on the
starting weights. These are conditional arithmetic results from the supplied
policy, with no causal or calibration interpretation.

The IFRS 9 fixture starts with weighted lifetime PD 9% and moves to 19%
against origination PD 5% and the supplied ratio threshold of two. The original
12-month allowance is 100 minor units. Reweighting first adds 40, then the
longer default horizon adds 248, giving 388. The CECL fixture instead uses
its declared lifetime methodology and immediate historical reversion. Its
allowance moves from 175 to 225 solely from the changed weights. The half-even
fixture separately accounts for a −1/4 minor-unit posting effect.

Methodology context: IFRS 9 paragraph B5.5.43 distinguishes defaults possible
within the next 12 months from the lifetime shortfalls they cause. The US
interagency allowance policy discusses reasonable and supportable forecasts and
reversion to historical loss information. These are separate frameworks.
This check leaves the original GF-M81 attempt intact and does not evaluate
institutional stage rules, realized losses, or regulatory reporting use.

- [IFRS 9 Financial Instruments](https://www.ifrs.org/issued-standards/list-of-standards/ifrs-9-financial-instruments/)
- [Interagency Policy Statement on Allowances for Credit Losses](https://www.federalreserve.gov/frrs/guidance/interagency-policy-statement-on-allowances-for-credit-losses.htm)

From `platform` on Python 3.12.14:

```sh
PYTHONPATH=evaluation:services/quant-engine PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s evaluation/tests -p test_ecl_scenario_weight_bridge.py -v
```
