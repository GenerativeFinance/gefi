# GF-M27-FP: recapitalization-1.1.0 funding priority

A separate GF-M27 protocol revision measures the declared `recapitalization-1.1.0` entry (`recapitalization_funding_priority`). That entry withholds a proposed distribution when paying it would leave the new debt schedule unfunded.

GF-M27 v1 ([`gfm_protocols/GF-M27.json`](gfm_protocols/GF-M27.json)) still measures `recapitalization-1.0.0`. Its frozen study, observations and admitted outcome are unchanged and are not re-scored. [Registered protocol](protocols/gfm27-funding-priority-v1.json) · [#140](https://github.com/GenerativeFinance/gefi/issues/140)

## Order
1. `2eefbe05` committed and pushed the protocol and nine new synthetic cases with 79 hand-derived checks before the 1.1.0 entry ran on them.
2. The measure then ran once and recorded [attempt 1](results/gfm27-funding-priority/attempt-1.json). A retry appends `attempt-2.json` and never replaces attempt 1.

## Outcome (attempt 1): `passed`
| Criterion | Measured | Registered |
|---|---|---|
| New hand checks matched (1.1.0) | 79 | = 79 |
| v1 checks still matched (1.0.0, retention) | 23 | = 23 |
| Funding-balance residual, max | 0 USD minor units | = 0 |
| Distributions beyond the bridge or request | 0 | = 0 |
| Distribution paid while unfunded | 0 | = 0 |
| Withholding-rule mismatches against independent 1.0.0 runs | 0 | = 0 |
| Refusal parity mismatches | 0 | = 0 |

Descriptive counts over the 15 executions:
- 3 executions withheld their distribution: withholding restores coverage; withholding leaves interest unpaid; a reserve breach.
- 2 executions end `blocked_debt_funding` with a zero distribution.
- 2 executions are refused with `DUPLICATE_PAYOFF`.

## Replay
```bash
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p 'test_recapitalization_funding_priority_study.py'
python evaluation/recapitalization_funding_priority_study.py --verify evaluation/results/gfm27-funding-priority/attempt-1.json
```

The shared study reader returns `passed` and `not_admitted`. Admission and activation of 1.1.0 are separate gates.

## Not claimed
This study shows exact funding arithmetic and the declared withholding rule on synthetic cases. It makes no lender, covenant, legal or tenant claim. 1.1.0 is not activated, and the API, the UI and lender policy are unchanged.
