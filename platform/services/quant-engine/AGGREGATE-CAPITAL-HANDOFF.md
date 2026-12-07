# GF-M84 aggregate capital sensitivity

`gefi_quant.aggregate_capital.aggregate_capital_sensitivity` is a separate research calculation over explicitly supplied RWA and eligible-capital amounts. It leaves the existing credit-risk producer and frozen GF-M84 study individually identifiable.

## Inputs and formula

- Supply one currency, its minor digits, a calendar reporting date and a policy identity with a source and an inclusive start/exclusive end date. Minimum CET1, Tier 1 and total capital rates and every separately identified CET1-funded buffer are exact decimal strings.
- Supply both pre-floor and standardized amounts for credit, market, operational, CVA and other included exposures. Every row carries a source identifier. Supply explicit zero where a category has no exposure. Reconcile any included residual classes into `other`. The calculation can detect omitted rows but cannot verify whether supplied classifications, institution perimeter, independent totals or apparent zeros are correct.
- Supply net eligible CET1, AT1 and Tier 2 in minor units. The caller is responsible for deduction, eligibility and regulatory consolidation decisions.

For these inputs, `A` is the sum of pre-floor RWA and `S` the sum of standardized RWA. The aggregate denominator is `D = max(A, floorFactor × S)`. Capital ratios use the corresponding eligible capital divided by `D` and are null when `D` is zero. Tier 1 includes CET1 and AT1, and total capital includes all three tiers.

The supplied buffers form an additive CET1-funded stack of size `B`. For each tier calculate `eligible capital − (minimum rate + B) × D`. The smallest signed headroom is the binding constraint of the supplied stack, and tied tiers are retained. This accounts for higher-tier minimums before identifying residual CET1 capacity. The model uses exact fractions through the denominator, ratios and headrooms. It does not round fractional minor units to a supervisory form.

## Independent reference

One public synthetic balance sheet puts 600 minor units in total pre-floor RWA, 1,000 in the standardized comparison and 70 in CET1, with AT1 and Tier 2 both zero. Supplied minima are 4.5%, 6% and 8%. The illustrative buffer is 2.5% + 1%.

| Supplied floor factor | Denominator, minor units | Floor uplift, minor units | Binding buffer headroom, minor units |
| --- | ---: | ---: | ---: |
| 65% | 650 | 50 | −4.75, total capital |
| 55% | 600 | 0 | 1, total capital |

Both factors are inputs to the reference. A caller-supplied jurisdiction and effective date do not select an authoritative policy. This module has no embedded regulation or approved jurisdiction pack. In particular, the simple additive stack omits institution-specific triggers, buffer interactions, application restrictions and national transitional adjustments. These and source rights require independent review before an authorized runtime could expose the capability. The registered experiment on the existing credit producer and its historical result are separate from this analysis. The new calculation reports `experimentStatus: not_run`, `regulatoryStatus: research_assumptions_unreviewed` and blocks proof-required attempts.

```sh
PYTHONPATH=platform/services/quant-engine python3 -m unittest discover \
  -s platform/services/quant-engine/tests -p test_aggregate_capital.py -v
```
