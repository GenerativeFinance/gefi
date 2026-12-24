# Bias-control layer (#1548, ADR-0003)

`bias_control.py` sits over `backtest.py` and `evaluation_study.py`. It decides what a producer is shown and takes every tunable setting from a plan registered beforehand. It is a synthetic reference: no project route calls it, no retained study uses it, and it places no orders.

| Control | How it works |
| --- | --- |
| Protocol binding | Folds, loss, costs, capacity, benchmarks and the cutoff are read from the plan bytes the request pins. The plan names its research protocol by digest. The data must be a pinned snapshot. |
| Information cutoff | An outcome or price after the cutoff is refused. A strategy sees prices up to the decision date, for assets in the universe on that date. |
| Purging and embargo | A model receives only the training rows left by `rolling_origin`. It is asked for one decision time at a time and never receives a test outcome. |
| Benchmarks | All registered benchmarks run here on the same rows. None can be delivered or left out. A pass means beating every one. |
| Capacity | The limit applies to the total traded in an asset on one bar, so splitting an order gains nothing. |
| Costs | A plan without a fee, spread or impact cost is refused. A held-asset benchmark pays the same costs. |
| Independent comparisons | Uncertainty blocks must be at least as long as the largest number of outcomes, or trades, open at once. |

Run a study with `run(...)`, so refusals and crashes stay in the attempt history.

## Limits

- The model is a Python function in the same process. One that was given the data some other way could still look ahead. Keeping the final test set out of reach needs the holdout store (`HOLDOUT-REGISTER.md`).
- The plan's date of registration, and how many earlier plans were tried, belong to that store too. This layer checks only that the plan is the pinned one.
- An order's exit date is fixed when it opens.
- An order refused for lack of cash still uses up capacity on its bar, which is stricter than the market would be.
- Benchmarks other than `cash` and `hold:<asset>` need a new version of the layer.
