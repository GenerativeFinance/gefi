# GF-M71 boosted-alpha evaluation slice (slice 2)

`gefi_quant.boosted_alpha_evaluation.boosted_alpha_evaluation`, version `boosted-alpha-evaluation-1.0.0`, issue #183. This slice wraps the unchanged slice-1 module `boosted-alpha-1.0.0`. It is model-local numerical conformance on synthetic panels only. GF-M71 stays `experimentStatus: not_run`. Assurance is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Supported scope
- Input: the slice-1 config unchanged, plus two fields. `ablation` is `'each'` or a list (0–50) of unique schema feature names. `positionPolicy` is {topFraction, bottomFraction in (0, 1/2]; costRate in [0, 1]}, all decimal strings. All slice-1 validation and failure codes apply.
- The full slice-1 result is returned under `boostedAlpha`. All evaluation reads its outer-test (`holdout`) predictions and labels. Training-fit figures stay in separate `trainingFit` objects.

## Decision rules
- **Ablation.** For each computed fold and each requested feature, slice 1 runs again with these changes:
  - the feature is removed from the schema and the rows;
  - only the rows eligible in the full run are kept, so a row excluded for a missing value of the dropped feature does not come back;
  - only that fold is run;
  - the hyperparameter grid is fixed to the fold's selected {learningRate, nRounds}.
- **Ablation outputs.** Each ablation is a single trial (`ablationTrialCount: 1`). `ablationTrialsTotal` is reported apart from the slice-1 `searchTrialsTotal`. The splits must match the full run (`ABLATION_SPLIT_MISMATCH` otherwise). Deltas are ablated minus full: holdout MSE delta, mean rank-IC delta and training-fit MSE delta.
- **IC delta when IC is missing.** If either mean IC is null (for example, constant ablated scores give no IC date), the delta is null with `meanIcDeltaStatus: undefined_mean_ic_unavailable`. The IC date counts of both runs are reported, because they can differ.
- **Ablation statuses.** A fold that is unavailable gives `not_computed_fold_unavailable`. A schema with one feature gives `not_computable_no_remaining_features`.
- **Fold stability.**
  - Holdout mean IC: the mean and sample std (n-1) of the fold-level mean ICs, equal weight per fold. Folds with a null IC are counted, not imputed.
  - Selected-hyperparameter frequency: counts per (learningRate, nRounds) as exact fractions of the computed folds. Ordered by count, then learning rate, then rounds.
  - Contribution ranks: the Spearman correlation (average-tie ranks) of the per-feature holdout mean |contribution| between consecutive declared folds. A pair is `unavailable_fold_not_computed` if either fold is not computed, and `undefined_constant_ranks` if the ranks are constant (always so with one feature).
- **Position policy, per holdout decision date.**
  - Assets are sorted by (score, assetId) ascending. The first ceil(bottomFraction·n) are short at −1/n_short each; the last ceil(topFraction·n) are long at +1/n_long each. Gross exposure is 2 and net exposure is 0.
  - Dates with fewer than 2 assets give `skipped_fewer_than_2_assets`. Dates where the two sides would overlap give `skipped_sides_overlap`. Both are counted.
  - `boundaryScoreTie` flags a date where the side membership depended on the assetId tie-break.
  - Realised return = Σ weight·label (exact decimal labels). Traded fraction = Σ|Δw| by asset id against the previous positioned date in the same fold, starting from a flat book. One-way turnover = traded/2. Cost = costRate·traded. Net = gross − cost.
  - No terminal liquidation cost, no compounding; skipped dates carry no trades or return; folds are independent.

## Units
- MSE deltas are in (target.unit)^2; IC deltas and the rank Spearman are dimensionless. Weights and traded fraction are fractions of capital. costRate is a fraction of traded notional. Returns and costs are in target.unit: the label is read as a return, which is meaningful only if the target is one.
- Weights, returns, turnover and costs are exact {numerator, denominator} ratios. Statistics are floats.
- Top-level status mirrors slice 1: `computed_provisional`, `partially_unavailable` or `unavailable_insufficient_rows`. A position fold with no positioned date gives `unavailable_no_positioned_dates`.

## Failure codes
New: ABLATION, POSITION_POLICY, ABLATION_SPLIT_MISMATCH (defensive; should be unreachable). Shared: INPUT_FIELDS, INVALID_DECIMAL, ASSURANCE_POLICY. Every slice-1 code passes through unchanged.

## Tests and reference studies
- `tests/test_boosted_alpha_evaluation.py` has 11 methods with hand-computed references:
  - ablation deltas: MSE +1 and IC undefined when the informative feature is dropped; 0/0 when a constant feature is dropped; 2 ablation trials vs 4 search trials;
  - no re-admission of excluded rows: 11 holdout rows;
  - single-feature and unavailable-fold statuses;
  - an exact five-asset and four-asset position path: gross 1/40 and 1/25, traded 2 then 4, net 59/1000 in total;
  - overlap, tie and no-position cases;
  - end-to-end quartile and half policies: net 299/50 and 1499/250;
  - fold stability on synthetic folds: IC mean .5, std √.13, frequencies 2/5, 2/5, 1/5, Spearman −1 and 1;
  - fold stability end to end;
  - invalid inputs;
  - determinism, immutability and proof blocking;
  - execution of both reference-study specs.
- New inputs: `tests/reference_studies/boosted-alpha-2026-12-04-inputs.json` (slice 1, 7 cases) and `boosted-alpha-evaluation-2026-12-04-inputs.json` (this slice, 7 cases). The expected values come from hand arithmetic, and each case has a one-line derivation. Observed receipts have not been recorded; the integrator records them after merge.
- Observed: 11/11 module tests pass. The full quant suite runs 409 tests with 0 failures; 398 were collected before this change in this worktree.

## Not claimed and gates
- These are synthetic arithmetic tests only. Ablation deltas describe this fitted model on these rows. They are not feature importance in any causal or predictive sense.
- The position policy is an accounting illustration on holdout labels. It is not a strategy, and it has no slippage, borrow, capacity or overlapping-horizon adjustment. No metrics or results on real data are reported.
- Integrated acceptance still requires:
  - #81: versioned model and numerical contracts;
  - #73: result schema and evidence ingestion;
  - #67: canonical CI and experiment tiers;
  - a registered split, information cutoff, baseline, cost assumptions and acceptance thresholds before any statistical execution.
