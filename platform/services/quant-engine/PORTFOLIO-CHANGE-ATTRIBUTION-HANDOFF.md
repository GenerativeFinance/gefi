# GF-M02 weight-change attribution

`gefi_quant.portfolio_change_attribution.attribute_weight_change` (`portfolio-change-attribution-1.0.0`) explains why the proposed weights differ between two complete `portfolio-optimiser-1.0.0` inputs. Refs #115.

Inputs are compared in four groups:

| Group | Fields |
| --- | --- |
| `forecast` | expected returns and their source |
| `covariance` | covariance matrix, its date and source, ridge |
| `constraints` | bounds, group caps, current weights, turnover limit |
| `objective` | objective and risk aversion |

The unchanged optimiser is solved for every mix of old and new groups, at most 16. Four assets with group caps, a turnover limit and all four groups changed took about 22 seconds locally, nearly all of it in the exact solver. Each asset's weight change is split by Shapley averaging over all orders of change, in exact rationals, so contributions sum to the change. The result also gives the change if only one group had moved, and which constraints started or stopped binding.

- Assets, currency, period and units must match between the two inputs; otherwise the call is refused.
- If either input has no feasible portfolio, the split is `unavailable` and names that input.
- An investor view has no input of its own in 1.0.0, so its effect appears under forecast or covariance. Separating it needs a view input in the optimiser.
- The split describes the optimiser's response to its inputs, not what moved the market.

It is not declared, dispatched or shown in the UI.

```sh
PYTHONPATH=services/quant-engine python3 -m unittest discover -s services/quant-engine/tests -p test_portfolio_change_attribution.py -v
```
