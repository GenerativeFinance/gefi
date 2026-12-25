# Optimization, stress and tail-risk methods (#1653)

`risk.py` adds `minimum-variance`, `stress-loss` and `scenario-tail`. The contract is the function signature
`(arguments, evidence) -> result`, with `Refusal.reason` as the failure code. Conventions are in the module docstring.

The optimizer is an exact active-set search. Before returning, a separate check confirms optimality from the weights
alone, and refuses if it fails. Infeasible bounds return the state `infeasible` and no weights. With a singular covariance
the variance is exact and `uniqueness` may be `not_proven`.

Limits: synthetic inputs, up to 12 assets, bounds and budget only (no groups, turnover, returns or costs), linear factor
stress, discrete scenarios. The arithmetic says nothing about whether a covariance or scenario is realistic.

The specialist dispatcher registers these methods in policy version 2 (`specialists/dispatch.py`). Rollback: make version 1 the
current policy again; both versions stay in the file.
