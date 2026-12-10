# Independent GF-M83 retention support review

The review started from #757 head `b2c842509c26137ebcca3489c3003b40aa27a1dd`. The [three authored cohorts](../../fixtures/gfm83-retention-support-review-v1.json) contain 11 fictional accounts and cover 26 horizon rows, both retention definitions, and an empty segment in every case. Exact manual expectations are in the fixture. The review tests compare the calculator's public output to those expectations and validate its declared output schema.

In the six-account cohort, a closure, a migration and an administrative censor tie at age two days. All six accounts enter both denominators. Customer retention is `5/6` and Greenwood variance is `(5/6)² × 1/(6×5) = 5/216`. Counting the migration as an exit yields `2/3` and variance `1/27`. By age four, only three accounts enter the risk set. A closure ties with one administrative censor and yields customer retention `5/9`, variance `5/81`, and migration-as-exit retention `4/9`, variance `4/81`. At age seven no account contributes follow-up. The result carries the age-four values descriptively with `beyond_follow_up`.

In the terminal cohort, one of three accounts exits first. The final two close together at age three. Survival reaches zero inside observed support. The Greenwood denominator then contains `n−d=0`, so the declared plug-in sum and variance are both unavailable. For the two migration-only accounts, the primary curve has zero events and exact plug-in variance zero. The sensitivity counts both migrations as events and returns terminal zero survival with null variance. The empty segment has no survival rows. These distinctions are properties of the estimator and its declared support. The study supplies no calibrated uncertainty or estimate of censoring adequacy. [NIST on Kaplan–Meier risk sets](https://www.itl.nist.gov/div898/handbook/apr/section2/apr215.htm) · [IMSL on Greenwood and event/censor ties](https://help.imsl.com/c/cnlstat/current/kaplan_meier_estimates.htm)

The starting schema accepted a fabricated numeric zero in a terminal row, a null variance for the no-event curve, and `estimated` at zero observed risk. The revised declaration ties each uncertainty label to its value shape, each horizon label to its risk count, and `no_cohort` to empty curves. Twelve malformed substitutions are rejected. The estimator, worked output, and earlier archived inputs and observations continue to reproduce exactly. The [existing manifest](manifest.json) identifies the historical source and schema. The reviewed declaration SHA-256 is `1dded4ab9a9115db7894e8a4d7dee47be23a0f9145d8722618c5085fb42d3eb6`.

From `platform/`:

```sh
PYTHONPATH=evaluation:services/quant-engine:services/quant-engine/tests python3 -m unittest discover -s evaluation/tests -p 'test_gfm83_retention_support_review.py' -v
```

The original GF-M83 numerical receipt and the separate balance-forecast work remain distinct. Institutional observations with supported migration/censoring treatment, out-of-time calibration, shared result admission, authorized execution and receipt retrieval, and workspace availability remain open.
