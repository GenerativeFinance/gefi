# Retained attempt 001 and audit-only correction

Protocol/generator/selection source was committed and pushed as `9d5e5f7e`
before scoring. Attempt 001 stopped at the third fold's mechanical training
freeze check. Its failure, source/protocol hashes, traceback and two completed
folds are retained under `attempt-001`; it supplies no pooled study outcome.

The auditor replaced every delisting settlement return while claiming to
change future information only. At the third outer cutoff (196), the delisting
at 180 and its settlement were already historical validation inputs. Changing
that return correctly changes inner-validation PnL. The original audit canary
was invalid; this is not evidence of future-price leakage by the causal ledger.

Audit revision `selection-audit-1.0.1` preserves settlement returns for assets
with a terminal missing observation BEFORE the outer training cutoff. New
post-cutoff delistings, borrow availability and prices are still perturbed.
A development-seed regression covers both the future-only invariance and the
legitimate sensitivity to a changed historical settlement.

The registered population, generator, null calibration, candidate screens,
threshold rules, splits, metrics, costs and acceptance limits are unchanged.
No method was selected or tuned from the stopped attempt. Commit this correction
before attempt 002. Compare its first two completed folds with the stopped
attempt's full records to verify that candidate choices and financial outcomes
are preserved. This is an audit-correction replay, not a new predictive trial
or permission to reuse a market holdout for model tuning.
