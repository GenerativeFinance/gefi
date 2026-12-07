# GF-M72 research notes and preregistration checklist

This note is a design checklist, not a registered experiment. No thresholds, market performance expectations or dataset access are invented here. Fill in and approve each item before opening the final holdout.

## Hypotheses

- H1 (measurement): a financially adapted transformer classifier improves human-aligned three-class sentiment measurement over a financial lexicon and simple bag-of-words baseline on the same point-in-time source universe.
- H2 (incremental signal): the preregistered signal mapping adds out-of-sample information beyond a non-text market/event baseline and a simple sentiment baseline.
- H3 (utility): any incremental information remains economically material after predeclared costs, turnover, exposure and execution constraints.

H1 does not imply H2 or H3.

## Dataset registration

- [ ] Provider and exact dataset identifier
- [ ] Contract / licence ID and rights: inference, training, derived features, storage, display, retention, deletion and redistribution
- [ ] Source categories and source coverage: wires, transcript providers, licensed research
- [ ] Point-in-time extraction date and immutable snapshot digest
- [ ] First-publication, correction, version-publication and ingestion timestamp semantics
- [ ] Issuer mapping source, mapping version and ambiguous-resolution policy
- [ ] Corporate-action and ticker-history conventions
- [ ] Duplicate/syndication and near-duplicate thresholds, fixed before holdout
- [ ] Universe membership and survivorship-bias treatment
- [ ] Missing source-feed periods and feed outage policy

## NLP label registration

- [ ] Classifier name, immutable revision, tokenizer revision and model-weight digest
- [ ] Model card, training-data provenance and commercial licence approval
- [ ] Preprocessing and sentence segmentation version
- [ ] Maximum token length, chunking/aggregation and truncation policy
- [ ] Class-label mapping and calibration split
- [ ] Human annotation guide and sampling strata
- [ ] Annotator count, adjudication, inter-annotator agreement and disagreement policy
- [ ] Blinded test set and freeze date
- [ ] Natural class distribution, including neutral prevalence

Primary metrics to register: per-class precision/recall/F1, macro F1, confusion matrix, class support, calibration (Brier/log loss and reliability plots), abstention rate and confidence intervals. Report results separately by source, sector, issuer size, event type and time window where sample sizes support inference.

## Downstream signal registration

- [ ] Decision timestamp and point-in-time feature cutoff
- [ ] Issuer universe and exclusions
- [ ] Signal lookback and prediction horizon
- [ ] Aggregation, deduplication and source weighting rules
- [ ] Agreement threshold and stale-source threshold
- [ ] Flagged-source policy: exclude or include
- [ ] Position rule: sign or rank, gross/net exposure caps and any risk scaling
- [ ] Previous-position and turnover convention
- [ ] Cost assumptions: spread, commissions, market impact, borrow, financing, fees, taxes and execution delay
- [ ] Corporate-action adjusted return definition
- [ ] Baseline market, factor, event and simple sentiment models
- [ ] Primary metric and acceptance threshold
- [ ] Multiple-testing correction, statistical uncertainty and stop rules
- [ ] Chronological and issuer holdout intervals
- [ ] Overlapping label interval purge and embargo
- [ ] Final holdout access owner/date

Primary signal metrics: Spearman IC / rank IC by horizon, coverage, source attribution, freshness, flag frequency, stability, gross/net returns, turnover, drawdown and uncertainty. Explain why each benchmark is appropriate and ensure all methods use the same information cutoff and sample.

## Robustness grid

- [ ] News-only, transcript-only and licensed-note-only
- [ ] Remove each source type in turn
- [ ] Publication delay and late transcript scenarios
- [ ] Exact syndication and near-duplicate contamination stress
- [ ] Text edits/corrections after decision time
- [ ] Neutral prevalence and class imbalance changes
- [ ] Sector and market-regime slices
- [ ] Issuer size/liquidity buckets
- [ ] Alternative horizons and aggregation windows (with multiple-testing adjustment)
- [ ] Classifier revision and label-calibration drift

## Reporting rules

- Never use model benchmark metrics as GeFi model metrics.
- Never infer signal predictive skill from classifier macro F1.
- Do not call a simulated demo chart live data or a verified backtest.
- Report all failed, inconclusive and null outcomes as well as successful ones.
- Keep experiment status `not_run` until an authorised run produces evidence in the shared result envelope.
- A unit test is an implementation invariant, not an experiment result.


## Recorded baseline receipts

The existing reference archives on the base revision record:

- `sentiment-signal-2026-12-04-observed.json`: passed synthetic numerical reference, 6 cases, 13 collected test methods.
- `sentiment-outcomes-2026-12-04-observed.json`: passed synthetic numerical reference, 7 cases, 15 collected test methods.

Both receipts explicitly label scope as `public_synthetic_numerical_reference` and set `experimentStatus: not_run`. They are historical evidence for the bounded arithmetic invariants and must not be reinterpreted as a new run on this documentation branch or as completed GF-M72 empirical evaluation.
