# GF-M72 sentiment source-timing and signal-mapping slice

`gefi_quant.sentiment_signal`, version `sentiment-signal-1.0.0` (#184). Entry points: `sentiment_signal(c)`, `holdout_split(c)`, `evaluate_signal(c)`. This is a bounded, model-local slice of Transformer Sentiment Alpha. GF-M72 stays `not_run`; all tests use synthetic fixtures.

**No transformer inference or text generation is implemented.** Labels are caller-supplied classifier outputs (`classifierId`/`classifierVersion` recorded; mixing classifiers is rejected). Every signal output carries `inference: 'caller_supplied_labels_only'`.

## Supported scope and decision rules

- Timestamps: strict `YYYY-MM-DDTHH:MM:SSZ`. Naive or offset times (including `+00:00`) → `NON_UTC_TIMESTAMP`; malformed/impossible → `INVALID_TIMESTAMP`.
- Documents: `news`, `transcript`, `licensed_note`. Versions must be strictly increasing in time, and the first version must equal `firstPublishedAt`. Unlicensed documents are excluded with reason `unlicensed`.
- Edit history: each document resolves to its latest version with `publishedAt <= decisionTime`. If none qualifies, the document is excluded as `not_yet_published`. Later edits never leak, and the count of withheld versions is reported.
- Syndication: clusters are keyed by the sha256 of the normalised selected text (lowercased, non-alphanumeric characters dropped, whitespace collapsed). A cluster's first publication is the minimum `firstPublishedAt` of its members. The representative is the earliest member, with ties broken by `documentId`. Duplicates are listed.
- Labels: only the representative's selected version counts. A label on a non-selected version, on a duplicate member or on an excluded document is ignored and counted in `labelAudit` (the leakage guard). If the representative has no label, the cluster stays listed with status `missing_representative_label`.
- Signal per declared issuer: equal-weighted mean representative score over included clusters with first publication in `[decisionTime − lookbackHours, decisionTime]`. Attribution lists each cluster with its sources, documents, representative and weight `1/n`. Agreement is the majority-label share; ties are reported as several `majorityLabels`.
- Flags: `stale` if the newest cluster is older than `maxStaleHours`. `contradictory` if positive and negative labels are both present and agreement is below `agreementThreshold`. If no cluster is included, the issuer gets status `no_sources` and a null signal.
- `horizonDays` is declared and echoed. It is used to check forward-return windows. The signal value does not depend on it.
- Holdout: clusters are keyed by the normalised *first-version* text. A cluster goes to the test side if it touches a holdout issuer or its first publication is at or after `cutoff`. Whole clusters move, so duplicates always stay together. The train side uses only versions published before the cutoff, and withheld versions are counted. If any text digest the train side may use matches any test-version digest, the split fails with `CLUSTER_LEAKAGE`.
- Metrics:
  - Macro F1 is exact (`2tp/(2tp+fp+fn)`) and averaged over supported classes. A class with no support gets a null F1.
  - The information coefficient is Spearman with average tie ranks. It is null when there are fewer than 3 issuer pairs or the ranks are constant.
  - Forward windows must start strictly after `decisionTime` (`LOOK_AHEAD`) and span exactly `horizonDays` (`HORIZON_MISMATCH`).
  - Attribution coverage is the share of declared issuers that have a signal.
  - Sensitivity: the signal is recomputed without each source (max absolute change, issuers losing their signal), and again with `publicationDelayHours` added to every timestamp. The delay run reports the documents it hides and any changed version selections.

## Units and outputs

A top-level `units` dict covers scores and signals in [-1,1], hours, days, simple returns and fractions. Signals, agreement, weights and macro F1 are reported both as exact `{numerator, denominator}` and as floats. Excluded documents and clusters stay in the output with their reasons.

## Failure states

Specific `NumericalError` codes: `INPUT_FIELDS`, `INVALID_ID`, `INVALID_TIMESTAMP`, `NON_UTC_TIMESTAMP`, `DUPLICATE_DOCUMENT`, `DUPLICATE_VERSION`, `VERSION_ORDER`, `FIRST_PUBLICATION_MISMATCH`, `DOCUMENT_KIND`, `LICENSE_FLAG`, `UNKNOWN_DOCUMENT`, `UNKNOWN_VERSION`, `DUPLICATE_LABEL`, `INVALID_LABEL`, `SCORE_RANGE`, `MIXED_CLASSIFIERS`, `AGREEMENT_THRESHOLD_RANGE`, `ISSUER_IDS`, `CLUSTER_LEAKAGE`, `LOOK_AHEAD`, `HORIZON_MISMATCH`, `UNKNOWN_ISSUER`, `DUPLICATE_RETURN`, `DUPLICATE_ITEM`. `requestedAssurance: 'proof_required'` (outer or nested) returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Not claimed

- The experiment is `not_run`.
- No predictive, calibration or investment utility. A passing arithmetic test is not evidence of alpha.
- `netOutcomesAfterCosts` is explicitly `not_implemented_cost_and_portfolio_mapping_required`.
- No baseline or acceptance thresholds are registered here.
- Normalised-digest dedup only catches exact syndication after normalisation, not near-duplicates or paraphrases.
- Complete-workload proof is `unsupported_complete_workload`. Transformer inference and text generation are unavailable.

Gates for integrated acceptance: #81 (versioned model/numerical contracts), #73 (result schema and evidence ingestion), #67 (CI tiers). No shared schema, application or receipt was changed.

## Tests

`tests/test_sentiment_signal.py` has 13 test methods. They hand-compute:
- a syndicated duplicate counted once (0.2, not 1/3);
- a post-decision edit ignored (17/20 only once that edit is published);
- stale, contradictory and no_sources outcomes;
- a 3-class F1 of 13/18 and a no-support case of 7/12;
- a Spearman IC of 0.5, delay sensitivity of 0.6 (d1/d2 hidden) and source-removal changes;
- the holdout counts and the `CLUSTER_LEAKAGE` error;
- strict UTC parsing, invalid inputs, immutability and the proof_required block.

Observed: 13/13 pass; full quant suite 256 tests OK (243 before).
