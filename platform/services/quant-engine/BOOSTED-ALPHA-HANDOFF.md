# GF-M71 bounded boosted-alpha evaluation slice

`gefi_quant.boosted_alpha.boosted_alpha`, version `boosted-alpha-1.0.0`, issue #183. Model-local numerical conformance on synthetic panels only. GF-M71 stays `experimentStatus: not_run`; no permitted data, registered protocol or holdout run exists. Assurance is `unsupported_complete_workload`; `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Supported scope
- Input: `featureSchema` [{name, unit, maxAvailabilityLagDays}], `target` {name, unit, horizonDays}, `rows` (1–5000) {assetId, decisionDate, features, featureAvailableAt, label, labelStart, labelEnd}, `missingValuePolicy: exclude_row`, `folds` (1–20) {id, trainEnd, validationStart, validationEnd, testStart, testEnd}, `embargoDays`, `hyperparameterGrid` {learningRate (decimal strings in (0,1]), nRounds (ints 1–500)}, `baseline: training_mean`, `requestedAssurance`.
- Regression targets only. Classification and probability calibration are out of scope (`classificationCalibration: out_of_scope_regression_target_only`). Scores are not converted into positions (`positionConstruction: not_performed_separate_policy_required`). Feature ablation controls are not implemented.

## Decision rules
- Point-in-time checks: each row's `features` and `featureAvailableAt` key sets must equal the schema (`FEATURE_SCHEMA`). Any `featureAvailableAt > decisionDate` is rejected (`FUTURE_FEATURE`). An availability older than `maxAvailabilityLagDays` is rejected (`STALE_FEATURE`). `labelStart > decisionDate` (`LABEL_TIMING`) and `labelEnd - labelStart == horizonDays` (`LABEL_HORIZON`). Duplicate (assetId, decisionDate) gives `DUPLICATE_ROW`.
- Missing values: a null feature value (its availability may then be null) or a null label excludes the row, with reasons and counts kept under `dataQuality`. Nothing is imputed.
- Splits: require `validationStart <= validationEnd <= trainEnd < testStart <= testEnd` (`FOLD_BOUNDARY`). For an evaluation window [ws, we], the label span is [ws, max(we, last evaluation labelEnd)]. A training row is purged if its closed [labelStart, labelEnd] overlaps that span. It is embargoed if its decisionDate lies in [ws, spanEnd + embargoDays]. The outer training partition is the rows with decisionDate <= trainEnd, purged against the test window. The inner validation block lies inside the purged outer training partition. Inner training is the rest of that partition, purged by the same rule, so it can include rows after the block. Setting validationEnd = trainEnd makes the inner split pure walk-forward. Counts per stage: candidates, labelOverlapPurged, embargoed, retained. A post-purge re-check raises `SPLIT_OVERLAP` on any remaining overlap, shared row or embargo-zone row.
- Model: the base is the training mean. Each round fits a least-squares depth-1 stump on residuals. Candidate thresholds are midpoints between sorted unique feature values, and `x <= threshold` goes left. The split with minimal SSE wins under strict float comparison. Ties go to the lowest feature index, then the lowest threshold. Each round adds `learningRate * leaf` to the prediction. Rounds stop early only when no feature has two distinct values.
- Search: the full grid is evaluated on inner validation MSE only; the n-round model is the exact prefix of the greedy max-round fit. Selection is minimum MSE, then fewer rounds, then lower learning rate. `searchTrialCount` = |learningRate| x |nRounds| per fold. The selected parameters are refit on the full purged outer training partition.
- Contributions: each stump attributes `learningRate * leaf` to its split feature, so score = base + sum(contributions). The maximum residual is reported and tested at <= 1e-12. Contributions describe the fitted model, not causal drivers.

## Outputs and units
Per fold, `trainingFit` (outer training MSE) and `holdout` are separate objects. `holdout` holds test MSE, the training-mean baseline prediction and MSE, rank IC and per-row predictions with contributions. Rank IC is a per-date Spearman correlation over test assets using average-tie ranks. Dates with fewer than 3 assets, or with constant ranks, are skipped and counted. The output gives the mean, sample standard deviation (n-1; null below 2 dates) and count. Units: label, score, base and contributions in `target.unit`; MSE in `(target.unit)^2`; IC dimensionless; dates are inclusive calendar days. Statistics are floats, not exact rationals. Fold status is `computed_provisional` or `unavailable_insufficient_rows`, which applies when the test, outer training, inner training or validation set is empty and leaves null metrics. The top-level status is `computed_provisional`, `partially_unavailable` or `unavailable_insufficient_rows`.

## Failure codes
INPUT_FIELDS, FEATURE_SCHEMA, FEATURE_AVAILABILITY, FUTURE_FEATURE, STALE_FEATURE, LABEL_TIMING, LABEL_HORIZON, DUPLICATE_ROW, PANEL_SIZE, FOLD_BOUNDARY, DUPLICATE_FOLD, HYPERPARAMETER_GRID, MISSING_VALUE_POLICY, BASELINE_POLICY, SPLIT_OVERLAP, plus the shared INVALID_DECIMAL/INVALID_DATE/INVALID_ID/INVALID_INTEGER/ASSURANCE_POLICY.

## Tests
`tests/test_boosted_alpha.py` has 12 methods with hand-computed references:
- an exact single stump for label = 2x with lr=1, and a residual that halves at lr=0.5 (MSE .25, then .0625);
- a two-round fit with leaves -2.5/2.5 and then -1/3 and 1;
- threshold and feature tie-breaks;
- grid trial count and selection;
- purge counts 4/6 with embargo counts 4 (embargo 2) and 2 (embargo 0);
- the SPLIT_OVERLAP hard failure;
- rejection of future, stale, schema, horizon, timing, fold, policy, grid and duplicate inputs;
- missing-value exclusion counts;
- Spearman values .8 and 1.5/sqrt(3);
- the contribution identity;
- deterministic repeated output, input immutability and proof_required blocking;
- insufficient rows.

Observed: 12/12 module tests pass; the full quant suite collects 255 tests with 0 failures (243 before this change).

## Not claimed and gates
These are synthetic arithmetic tests only. A passing test is not evidence of predictive, ranking or investment utility. No metrics, thresholds or results on real data are reported. Integrated acceptance still requires #81 (versioned model/numerical contracts), #73 (result schema and evidence ingestion) and #67 (canonical CI and experiment tiers), plus a registered split, information cutoff, baseline and acceptance thresholds before any statistical execution. Full boosted-tree training/inference proofs remain unsupported.
