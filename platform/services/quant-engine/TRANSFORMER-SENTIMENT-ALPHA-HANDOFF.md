# GF-M72 implementation handoff — Transformer Sentiment Alpha

**Status (2026-12-08):** model experiment `not_run`; model-local numerical slices exist; transformer inference and text generation are not implemented.

## Implemented slices

### `gefi_quant.sentiment_signal` — `sentiment-signal-1.0.0`

- Entry points: `sentiment_signal(c)`, `holdout_split(c)`, `evaluate_signal(c)`.
- Caller-supplied classifier labels only. Each label records `classifierId` and `classifierVersion`; mixing classifiers is rejected.
- Every signal carries `inference: caller_supplied_labels_only`.
- Strict UTC timestamps; point-in-time document-version selection; unlicensed and not-yet-published exclusions; exact normalised-text syndication clustering; representative-label audit; stale/contradictory/no-source outcomes.
- Holdout split by first-version text digest, holdout issuer and cutoff; complete digest leakage is a hard error.
- Metrics: exact three-class macro F1, Spearman IC with average tie ranks, attribution coverage, source-removal and publication-delay sensitivity.
- 13 test methods in `tests/test_sentiment_signal.py`; synthetic fixtures only.

### `gefi_quant.sentiment_outcomes` — `sentiment-outcomes-1.0.0`

- Entry points: `near_duplicate_split(c)`, `sentiment_net_outcomes(c)`.
- Reuses slice 1 normalisation and parsing without modifying it.
- Near-duplicate clustering uses word-shingle Jaccard similarity, exact rational comparisons and transitive union-find grouping. Test membership propagates to the entire near-duplicate group.
- Signal-to-position arithmetic supports sign and average-tie rank rules, gross exposure caps, flagged-issuer policy, prior positions and proportional transaction costs.
- Forward windows must start strictly after decision time and match the configured horizon.
- 15 test methods in `tests/test_sentiment_outcomes.py`; synthetic fixtures only.

## Important non-claims

- No transformer model, tokenizer, embedding or inference adapter is implemented.
- No text generation or generated explanation is implemented.
- Labels in the tests are synthetic, supplied inputs.
- No permitted production data, classifier training set or annotation campaign is registered here.
- No GF-M72 experiment run, accepted holdout result, reference-study receipt or empirical model performance is recorded.
- Portfolio arithmetic includes a proportional cost rate only; no bid/ask spread, market impact, borrow, financing, tax, execution delay or capacity model.
- A passing unit test verifies arithmetic and invariants, not classifier skill, return prediction or investment utility.
- `proof_required` remains blocked where complete-workload assurance is unsupported.

## Before experiment execution

1. Register dataset licences, source coverage, retention rights and point-in-time snapshot policy.
2. Pin candidate model and tokenizer revisions; review training-data provenance, weight licence, commercial-use rights and all dependencies. The ProsusAI FinBERT model card identifies a CC BY-NC-SA 4.0 weight licence, which is not automatically suitable for commercial use.
3. Define annotation guide, adjudication and blinded human-validation sample, then record inter-annotator agreement.
4. Register issuer and chronological holdouts, overlap purging/embargo, exact/near-duplicate handling and all data cutoffs.
5. Register classifier baselines and downstream market baselines, horizons, costs, primary metrics, uncertainty procedure, multiple-testing protocol and acceptance thresholds before final holdout access.
6. Implement inference as a separate, versioned adapter; do not change the existing caller-label contract silently.
7. Integrate through shared contracts/evidence gates #81 and #73 and canonical CI/experiment tiers #67.
8. Store reproducible artifacts, dataset/model/configuration digests and results through the shared evidence workflow.

The model page and catalogue must continue to describe GF-M72 as research-stage and signals-only until these gates are met.


## Existing reference receipt status

The base revision contains archived `public_synthetic_numerical_reference` receipts: 6 signal cases / 13 methods and 7 outcome cases / 15 methods, each previously marked passed. Both receipts declare `experimentStatus: not_run`. They document earlier synthetic invariants; they are neither a rerun on this branch nor evidence of transformer classification or empirical alpha.
