# GF-M74 alternative-data admission and incremental evaluation (bounded slice, #186)

`gefi_quant.alt_data`, version `alt-data-1.0.0`, entries `admit_snapshots(c)` and `incremental_evaluation(c)`. Model-local, standard library only (reuses exact `solve` from `portfolio_math`). GF-M74 `experimentStatus` stays `not_run`: this is numerical and admission-rule conformance on synthetic fixtures, not an alternative-data study.

## admit_snapshots

Config: `licences snapshots entityMap universe decisionDate outcomeDate requestedAssurance`. A snapshot is admitted only when its `licenceId` is registered for the same `sourceId`, `permittedUses` contains its `use`, `coverageStart <= collectedAt <= coverageEnd`, and `expiresOn >= decisionDate`. Otherwise status `rejected`, with `reason` the first of the fixed precedence `unlicensed`, `use_not_permitted`, `outside_coverage`, `expired_licence`, all applicable reasons in `reasons`, and `detail` for unlicensed cases (`no_licence_declared`, `licence_not_registered`, `licence_for_other_source`). Rejected snapshots stay in the report and never reach the panel.

Point-in-time panel per (source, asset, period): the latest revision with `revisionPublishedOn <= decisionDate`. Later revisions are excluded as `published_after_decision`. If `outcomeDate` is declared (it must be >= decisionDate), revisions published after it are excluded and flagged `post_outcome_revision`. Null `outcomeDate` reports `postOutcomeCheck: not_declared`. The counts are `afterDecisionRevisions`, `postOutcomeRevisions`, `supersededRevisions` and `unmappedObservations`. When revisions on the same date disagree, the cell is `conflicting_revisions` with a null value. A latest null value is `reported_missing`. Both are retained. Unmapped entity keys are listed per source. Many-to-one entity mapping is rejected (`AMBIGUOUS_ENTITY_MAPPING`). A revision published after its snapshot's `collectedAt` is invalid input (`REVISION_AFTER_COLLECTION`).

Per source: `coverage` = universe assets with at least one value / universe size; `missingness` = universe-by-period cells without a value / (universe size x periods seen for that source). Both are exact ratios. Sources with only rejected snapshots are kept as `no_admitted_snapshots`. With no admitted snapshots the result is `unavailable_no_admitted_snapshots`.

## incremental_evaluation

Config: `rows baselineFeatures sources trainEnd testStart embargoDays lagDays requestedAssurance`. Each row carries `assetId date baselineFeatures sourceFeatures sourceAvailableAt target`. Training rows have date <= trainEnd and test rows have date >= testStart. The run requires `testStart > trainEnd + embargoDays`, otherwise `EMBARGO_VIOLATION`. Rows in between are counted as `embargoRows`.

A source value is usable when it is non-null and `sourceAvailableAt <= date - lag`. All models use the same rows, the **common complete case**: rows where every declared source is usable. This applies to the baseline, baseline+each source, all sources, and all-minus-one. Excluded rows and per-source missing counts are reported, along with rows whose source was published after the row date (`notAvailableAtRowDate`). The fit is OLS with intercept from exact rational normal equations, on training rows only. Coefficients are exact ratios, and holdout MSE is reported both as a float and as an exact ratio. Spearman correlation uses average ranks for ties. The metrics are:
- `incrementalLoss` = MSE(baseline) - MSE(baseline+source).
- `ablationLoss` = MSE(all minus source) - MSE(all).
- `missingnessSensitivity` compares the baseline fitted and tested on all rows with the complete-case baseline.

Lag stress reruns everything with `lagDays`. It drops values not available by date - lag. It does not substitute earlier vintages, so the population can shrink. Population counts and `incrementalLossChange` are reported. A singular normal system gives `unavailable_singular_design` for that model or source. The source is retained, and the other sources are still computed. An empty holdout gives `unavailable_empty_holdout`. The top-level status is the baseline's status.

Units: exact rational vendor/target units; MSE and losses in squared target units (float); Spearman unitless; lag/embargo in calendar days. `federatedPooling: unavailable_requires_reviewed_protocol`, `privacyFindings: not_run`, `turnover`/`netReturns: unavailable_requires_portfolio_construction`.

## Not claimed

- No predictive, alpha or investment utility. Passing arithmetic tests are not evidence of incremental information.
- Licences, publication dates, availability dates and entity mappings are as declared by the caller. They are not checked against a registry (`sourceIdentityStatus: caller_declared_not_registry_verified`).
- Not implemented: vendor-processing leakage detection, panel-composition drift, vendor holdouts beyond leave-one-source-out ablation, and earlier-vintage lag substitution.
- No acceptance thresholds have been registered. Proof-required runs return `blocked` / `UNSUPPORTED_CAPABILITY`, and complete-workload proof is unsupported.

Gates: #81 versioned contracts (this is not a shared schema), #73 result envelope/evidence ingestion, #67 CI tiers. None are satisfied here.

## Tests

`tests/test_alt_data.py`: 10 methods with hand-computed references:
- y = 1 + 2x gives exact coefficients and MSE 0. Reversed targets give MSE 4 and Spearman -1.
- An exact-information source reduces holdout MSE from 117/25 to 0.
- Licence rejection reasons and precedence.
- Vintage selection, with after-decision and post-outcome revisions.
- Missingness/coverage 2/3 and 1/3, then 1/2 and 2/3 without the conflicting copy; unmapped keys and conflicting revisions.
- A singular source is retained.
- Same-population counts.
- Lag stress, where incremental loss changes from 801/169 to 117/25 (change -252/4225).
- Invalid inputs, input immutability, and proof_required.

Observed: `python3 -m unittest discover -s tests -p 'test_alt_data.py'` ran 10 tests OK. The full quant suite ran 253 tests OK (243 before this change).
