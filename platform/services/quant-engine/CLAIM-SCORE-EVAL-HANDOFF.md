# GF-M12 slice 2: evaluation of external claim-image scores (issue #125)

`gefi_quant.claim_score_eval.evaluate_claim_scores`, version `claim-score-eval-1.0.0`. This is a new, evaluation-only module for the Claim Fraud Vision catalogue item. It scores caller-supplied external model scores against point-in-time investigator labels. Slice 1 (`claim-anomaly-1.0.0`, `gefi_quant/claim_anomaly.py`) is unchanged. This slice reuses slice 1's public `check_split_leakage` as the split guard and its `MAX_IMAGES` bound.

No model is trained, run, recalibrated or thresholded. Scores are taken as supplied, and only the declared source identity is echoed (`scoreSource.status: external_scores_taken_as_supplied_not_run_here`). A score is a reason to investigate, never a fraud finding (`decisionAuthority: human_investigator`). GF-M12 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Scope and inputs
- Top level:
  - `asOf`: UTC `YYYY-MM-DDTHH:MM:SSZ`.
  - `scoreSource`: `{modelId, modelVersion}`.
  - `hashBits` and `nearDuplicateThreshold`: passed to slice 1's guard.
  - `imageQualityBuckets` and `captureSourceBuckets`: declared id lists, each 1–50 unique ids.
  - `reliabilityBins`: an integer from 1 to 100.
  - `referralBudgets`: unique integers >= 1.
- `records`: 1–2000 entries `{id, claimId, claimantId, deviceId | null, perceptualHash | null, partition (train | test), score (decimal string in [0, 1] | null), label (bool | null), labelledAt (timestamp, required iff label is not null), imageQuality, captureSource (declared buckets)}`.

## Decision rules (also returned in `rules`)
- Split check: slice 1's `check_split_leakage` runs over all records. It looks for a shared claimant, a shared non-null device, and train/test hashes within `nearDuplicateThreshold`.
  - `leakage_detected` gives `evaluationStatus: blocked_split_leakage` with `metrics: null`. The guard output is returned.
  - `unverified_missing_metadata` computes metrics with `splitVerified: false`.
  - Only `clean` gives `splitVerified: true`.
- Label admission: a label is admitted iff it is not null and `labelledAt <= asOf`. Late or missing labels are counted and excluded.
- Evaluation set: test-partition records with an admitted label and a non-null score. A null test score is an abstention; abstentions are counted and excluded, and the result warns that this exclusion can bias the metrics. Train records are used only for the split check and the baseline.
- Average precision: the distinct scores, in descending order, are the thresholds, so ties form one step. AP = Σ (recall_k − recall_{k−1}) × precision_k. AP is null when there is no positive.
- PR curve: one point per distinct threshold (refer iff score >= threshold), giving TP, FP, precision and recall.
- Brier: the mean of (score − label)².
- Reliability: B equal-width bins on [0, 1], with bin = min(floor(score × B), B − 1), so a score of 1 falls in the last bin. Each bin gives its count, mean score, observed positive rate and gap = observed − mean. Empty bins are listed with null statistics. ECE = Σ count/n × |gap|.
- Referral budget: refer the top k by score (descending), with ties broken by record id ascending. `tiesAtCut` counts the tied records left out. k is clipped to the evaluation-set size (`effectiveBudget`). Each budget gives precision, recall, and false-investigation rate = FP/(FP+TN).
- Baseline: `train_prevalence_baseline` scores every record with a constant equal to the positive rate of the admitted train labels. No test label is used. Its AP equals the test prevalence, and its Brier is the mean of (p − label)².
- Robustness strata: the evaluation set is split by each declared `imageQuality` and `captureSource` bucket. Each bucket gives its count, positives, prevalence, AP and Brier. Empty buckets are listed.

## Units and exactness
Scores are caller decimals parsed exactly. Every metric (AP, precision, recall, Brier, bin means, gaps, ECE) is an exact `{numerator, denominator}` ratio, or null when it is undefined. Budgets are integer record counts. A `units` dict is returned with each result. Inputs are never mutated, and output order does not depend on the order of records, buckets or budgets.

## Failure states
`INPUT_FIELDS`, `INVALID_ID`, `INVALID_TIMESTAMP`, `INVALID_DECIMAL`, `DECIMAL_RANGE`, `SCORE_RANGE`, `INVALID_INTEGER`, `BUCKET_COUNT`, `DUPLICATE_BUCKET`, `UNKNOWN_BUCKET`, `INVALID_BUDGET`, `RECORD_COUNT`, `DUPLICATE_RECORD_ID`, `INVALID_PARTITION`, `INVALID_LABEL`, `LABEL_TIME_REQUIRED`, `LABEL_TIME_WITHOUT_LABEL`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`. Slice 1's guard adds `INVALID_HASH_BITS`, `INVALID_HASH` and `IMAGE_COUNT`, which are raised unchanged.

## Tests
`tests/test_claim_score_eval.py` has 12 methods:
- the hand-computed PR curve with a tie group, and AP = 34/45;
- Brier 31/120 vs the train-prevalence baseline (p = 1/4, AP 1/2, Brier 5/16);
- fixed-bin reliability (gaps 3/10 and −11/40, ECE 17/60), with a score of 1 in the last bin and empty bins listed;
- referral budgets: k = 1 gives P 1, R 1/3; k = 2 cuts a tie (P 1/2, false-investigation rate 1/3, tiesAtCut 1); k = 10 is clipped to 6;
- strata: high-quality AP 5/6 and Brier 19/50, low-quality AP 1 and Brier 41/300, an empty scanner bucket;
- point-in-time labels (a late label and an unlabelled record withheld) and abstention counts;
- split leakage from a shared claimant, a shared device or a near-duplicate hash blocking the metrics;
- missing metadata giving `unverified` rather than `clean`;
- no positives (AP null) and no evaluable records;
- specific error codes;
- `proof_required` blocked;
- immutability, order-independence and the declared units, rules, limitations and not-claimed text.

Observed results: 12/12 for the module. The full quant suite ran 667 tests (including other concurrently added slices), all OK.

## Not claimed
These are deterministic conformance tests of evaluation arithmetic on synthetic fixtures. They are not evidence of fraud detection, manipulation detection, localisation quality, calibration of any real model or predictive utility.

The external scores are not run, versioned or verified here. Image-quality and capture-source buckets are caller-declared; no image is decoded or graded, and no compression or edit perturbation is generated. Labels are investigator outcomes and may be incomplete or biased toward previously referred claims.

Retrieval recall and localisation quality are not computed in this slice; slice 1 covers rule-based retrieval recall. The registered claimant/device holdout dataset, information cutoff, baseline registration and acceptance thresholds must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.

## Declaration (#125)

`declarations/claim-score-eval-1.0.0.json` declares `evaluate_claim_scores`. The producer is unchanged. `evaluation/tests/test_evaluator_declarations_a.py` replays the examples, checks the hand-worked values and every refusal code, and sends seeded random inputs through the schemas.

Known gap, listed in the declaration: the split check does not compare `claimId` or time. One claim whose images carry different claimant ids can be in both partitions, and the split is still reported as clean.

No study has measured this entry. The registered claim-image study failed and measured `claim-anomaly-1.0.0`.

### Corrected version 1.1.0

`gefi_quant/claim_score_eval_110.py` calls 1.0.0 unchanged and also compares claim ids across the split. A claim in both training and test data is now leakage: it is listed in `splitCheck.sharedClaimIds` and no metrics are published. Version 1.0.0 called such a split clean when the records named different claimants.
