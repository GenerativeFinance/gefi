# GF-M09 slice 3: supplier-identity merge test and alias-incident replay (issue #122)

`gefi_quant.vendor_identity_eval.evaluate_identity_merges` and `replay_alias_incidents`, version `vendor-identity-eval-1.0.0`. This is a deterministic, model-local evaluation of the supplier-identity merge check for the Vendor Risk AIOps catalogue item. Caller-labelled vendor-record pairs are scored against slice 1's identity merge-candidate groups and a declared exact-normalised-name baseline. Nothing is ever merged (`mergesApplied: none...`, every policy `manual_review_no_auto_merge`), and spend is never combined. The alias replay is a declared counterfactual (`scenarioKind: counterfactual_attribution_not_a_merge`). GF-M09 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

Slice 1 (`vendor-risk-1.0.0`, `gefi_quant/vendor_risk.py`) and slice 2 (`vendor-dependencies-1.0.0`) are unchanged. This slice reuses from slice 1, unchanged:
- `_vendors` (vendor schema and codes) and `_incidents` (incident validation before any re-attribution);
- `_merge_candidates` (the identity candidate groups under test) and `_name_key` (reported keys);
- `replay_incidents`, run once per scenario.

## Scope and inputs
- `evaluate_identity_merges`: slice-1 `vendors`; `labelledPairs` (1–20000) `{id, vendorIds: [a, b], label same_supplier|different_supplier}`.
- `replay_alias_incidents`: the slice-1 replay inputs (`currency`, `minorDigits`, `ruleSet`, `vendors`, `evidence`, `incidents`, `checkpoints`, `horizonDays`) plus `labelledPairs`.

## Decision rules (also returned in `rules`)
- Labels: unordered pairs, at most one label per pair. A `different_supplier` pair inside a connected component of `same_supplier` pairs is rejected (`INCONSISTENT_LABELS`).
- Slice-1 prediction: a pair is predicted same iff both records lie in one slice-1 merge-candidate group (normalised taxId, or normalised legal name + country). Conflict-flagged groups still count, and the conflict is reported with the pair.
- Declared baseline: a pair is predicted same iff the lowercase-alphanumeric legal names are equal and non-empty. There is no suffix stripping and no country or taxId check.
- Only labelled pairs are scored; unlabelled candidate pairs are neither rewarded nor penalised.
- Confusion: true positive = labelled same and predicted; false merge = labelled different and predicted; missed merge = labelled same and not predicted; true negative otherwise.
- Precision = TP / (TP + false merges), null when nothing is predicted. Recall = TP / labelled same. False-merge rate = false merges / labelled different. Null denominators give null.
- Each policy returns `falseMergeList` and `missedMergeList`, with each record's tax, name+country and baseline keys so the cause is visible.
- Alias replay scenarios. Clusters are connected components of the scenario's confirmed pairs; incidents are re-attributed to the cluster's canonical record. Evidence, spend and approval stay on the recorded record.
  - `as_recorded`: no confirmed pairs (equals slice-1 `replay_incidents` directly, tested);
  - `confirmed_slice1_candidate_merges` / `confirmed_baseline_merges`: that policy's true positives. A reviewer is assumed to confirm exactly the labelled-same candidates and reject the false merges;
  - `all_labelled_merges`: every labelled-same pair (reference).
- Canonical record: the smallest approved id in the cluster. If no member is approved it is the smallest id, and its incidents stay outside the replay, which scores approved vendors only.
- Missed-merge effect, per policy: the material incidents the slice-1 model detects before occurrence under `all_labelled_merges` but misses, or does not evaluate, under the policy's scenario. Also reported: the deltas in missed and evaluated material incidents, and the incidents not evaluated at all (recorded on an unapproved alias).
- `aliasIncidents` lists every incident whose recorded record is not its reference canonical record.

## Units and exactness
Counts are integers. Precision, recall, false-merge rate and the slice-1 alert precision are exact `{numerator, denominator}` ratios. Lead days come from slice 1. A top-level `units` dict declares each unit. Inputs are never mutated (incidents are deep-copied before re-attribution). The result does not depend on pair order or on the order of the two ids within a pair (tested).

## Failure states
`INPUT_FIELDS`, `RECORD_COUNT`, `INVALID_ID`, `DUPLICATE_PAIR_ID`, `DUPLICATE_PAIR`, `PAIR_SHAPE`, `SELF_PAIR`, `UNKNOWN_VENDOR`, `INVALID_PAIR_LABEL`, `INCONSISTENT_LABELS`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`, plus every slice-1 vendor, rule-set, evidence, incident and replay code (e.g. `INVALID_COUNTRY`, `DUPLICATE_VENDOR_ID`, `REPORTED_BEFORE_OCCURRED`, `CHECKPOINT_ORDER`).

## Tests
`tests/test_vendor_identity_eval.py` has 11 methods:
- hand-computed pair metrics: slice 1 precision 3/4, recall 3/4, false-merge rate 1/3; baseline 1/2, 1/4, 1/3;
- false-merge and missed-merge lists: the slice-1 false merge `P5` carries `conflicting_tax_ids`; slice 1 misses `P3` (charliepay vs charliepayments) and the baseline misses `P1`, `P2` and `P3`;
- never auto-merged;
- baseline normalisation: punctuation and case ignored, country ignored; empty names never match, while slice 1 groups them on '' + country (a false merge);
- error codes, including inconsistent labels, and a consistent cross-cluster different label that is accepted;
- hand-computed alias replay. As recorded, X2 and Y2 are missed and X3, on an unapproved alias, is not evaluated. With all labelled merges nothing is missed (A1 at .45 >= .4 from alias incident X1). Slice-1 confirmation misses only Y2; the baseline matches as recorded;
- missed-merge effect: slice 1 loses `[Y2]` (missed +1); the baseline loses `[X2, X3, Y2]` (missed +2, evaluated -1, `X3` not evaluated);
- alias incidents and the canonical rule, including a cluster with no approved member that stays outside the replay;
- `as_recorded` equals slice-1 `replay_incidents`;
- `proof_required` blocked for both functions;
- immutability, determinism and pair-order independence.

Observed results: 11/11 for the module. The full quant suite ran 1171 tests, all OK (this includes concurrently added modules).

## Not claimed
These are arithmetic conformance tests on synthetic labelled fixtures. They are not evidence that either predictor resolves supplier identity in real data. Both predictors are fixed declared rules; no threshold is tuned on labels. Labels are taken as supplied, and their quality is not verified. Pairwise metrics cover labelled pairs only, so they say nothing about unlabelled candidate volume or reviewer workload for the whole vendor file. The alias replay is a counterfactual attribution. It assumes reviewers confirm exactly the labelled-same candidates. It moves incidents only, not evidence or spend, and it does not model the cost of a false merge. No data split, information-cutoff registration or acceptance thresholds exist yet: these must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.

## Declarations (#122)

`declarations/vendor-identity-eval-merges-1.0.0.json` declares `evaluate_identity_merges`. `declarations/vendor-identity-eval-alias-replay-1.0.0.json` declares `replay_alias_incidents`. Both entries belong to version `vendor-identity-eval-1.0.0`, and the producer is unchanged. `evaluation/tests/test_evaluator_declarations_a.py` replays the examples, checks the hand-worked values and every refusal code, and sends seeded random inputs through the schemas.

Known defects, listed in the declarations:
- `replay_alias_incidents` raises an untyped `OverflowError` for a checkpoint near year 1 or year 9999. The input schema admits checkpoint years 0012 to 9988 only.
- A tax id with no letters or digits, such as `-`, becomes an empty key. Unrelated vendors with such tax ids are then paired as merge candidates. The cause is in `vendor-risk-1.0.0`.
- The replay's run time grows with the square of the number of labelled pairs. One run took 32 seconds for the maximum of 20,000 pairs.

No study has measured either entry. The registered incident replay is inconclusive and measured `vendor-risk-1.0.0`.
