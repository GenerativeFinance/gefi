# Time-aware evaluation infrastructure (#86)

This standard-library Python harness is separate from Session 03's calc/quant
implementations. It provides historical availability and vintage checks,
chronological splits, label-overlap/embargo rejection, training-only normalization,
explicit historical-universe/delisting exclusions, fixed-seed protocol identity,
same-population baseline MSE, unit/horizon/denominator metadata, declared-cost
reconciliation and immutable holdout-use/version rules.

Run from platform/: `PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -v`.
CI's Python lane also executes these tests. Fixtures are synthetic and no GF model
experiment is advanced. Unknown uncertainty is null; MSE does not provide the
task-specific calibration/tail/regime suites required by each model. A proof
badge never overrides a poor/incomplete evaluation. No numerical financial engine
or durable protocol registry is claimed. Session 01 supplies durable atomic
versions/holdout-use records; Session 03 supplies financial units and model-specific
cost/return semantics and independent known-answer tests.
