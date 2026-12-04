# GF-M12 claim image/document anomaly screening and referral queue (issue #125)

`gefi_quant.claim_anomaly.screen_claims`, `check_split_leakage` and `evaluate_screening`, version `claim-anomaly-1.0.0`. This is a deterministic, rule-based slice of the Claim Fraud Vision catalogue item. It screens structured claim records together with caller-supplied image metadata.

It decodes no image and computes no perceptual hash. It trains and runs no vision or manipulation model, and it produces no localisation overlay. Results carry `visionModel: none_metadata_rules_only`.

The output is a referral for human review (`action: refer_for_human_review`, `decisionAuthority: human_investigator`, `automatedDenial: not_supported`). It is never a denial or a fraud finding. GF-M12 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Scope and inputs
- Top level:
  - `asOf`: UTC `YYYY-MM-DDTHH:MM:SSZ`.
  - `currency` and `minorDigits`.
  - `hashBits`: 64, 128 or 256.
  - `nearDuplicateThreshold`: an integer in [0, hashBits/4].
  - `maxImageBytes`.
  - `peerGroups`: `[{id, outlierMultiple (decimal > 1), minPeers (>= 1)}]`.
- `claims`: 1–5000 entries `{id, claimantId, peerGroup (declared), lossDate (<= date of reportedAt), reportedAt, amountMinor (> 0), currency (= top level)}`.
- `images`: 0–2000 entries `{id, claimId, uploadedAt (>= the claim's reportedAt), captureTimestamp | null, modifiedAt | null, exifPresent (bool), perceptualHash (lowercase hex of hashBits/4 chars, caller-computed) | null, byteSize}`.
- `check_split_leakage`: `images [{id, claimantId, deviceId | null, perceptualHash | null, partition train|test}]`, plus `hashBits` and `nearDuplicateThreshold`.

## Decision rules (also returned in `rules`)
- Admission: a claim is admitted iff `reportedAt <= asOf`. An image is admitted iff its claim is admitted and `uploadedAt <= asOf`. Withheld ids are listed and excluded from every comparison, from peer medians and from evaluation labels.
- Image-size limit: an image with `byteSize > maxImageBytes` is not screened. It is recorded as an `image_size_limit` abstention.
- Reuse: for admitted, in-limit, hashed images on different claims, `d = popcount(a xor b)`. `d == 0` gives `image_reuse_exact`, and `1 <= d <= threshold` gives `image_reuse_near_duplicate`. Both claims get the reason, with the other image/claim id, the distance and `sameClaimant`. Same-claim matches are listed in `withinClaimDuplicates` for information only.
- Timeline:
  - `date(captureTimestamp) < lossDate` gives `photo_before_loss_date`.
  - `captureTimestamp > uploadedAt` gives `capture_after_upload`.
  - `modifiedAt > claim reportedAt` gives `edited_after_report`. An edit made before the report is legitimate and is not flagged.
- Amount outlier: peers are the other admitted claims in the same peer group (leave-one-out). With fewer than `minPeers` peers, the check abstains (`insufficient_peers`). Otherwise `amount > outlierMultiple * median(peers)` gives `amount_outlier`, using an exact median (an even count takes the mean of the middle two) and an exact `ratioToPeerMedian`.
- Missing metadata (capture time, modification time, EXIF or hash) never creates a reason. The dependent check is skipped and an abstention is recorded.
- Referral queue: every admitted claim with at least one reason. It is ordered by the number of distinct reason kinds (descending), then amount (descending), then claim id. All other admitted claims are `notReferred` with status `no_rule_triggered_not_cleared`.
- Shared view: claimant ids, device ids and raw hashes are omitted from `screen_claims` output. Claim and image ids are kept for provenance.
- Leakage guard: these count as leakage:
  - a train/test image pair with distance <= threshold;
  - a claimant in both partitions;
  - a non-null device in both partitions.

  Status is `leakage_detected` if any of these exist. Otherwise it is `unverified_missing_metadata` if any hash or device is null, and `clean` if not.
- `evaluate_screening`: takes cases `{id, input, claimLabels {claimId: bool}, reusePairs [[imageA, imageB]]}`.
  - Referral metrics: TP/FP/FN/TN, precision, recall, and false-investigation rate = FP/(FP+TN).
  - Retrieval metrics: recall of the labelled pairs among the screened images, plus a count of unlabelled detections.
  - Baseline: `exact_hash_baseline` refers a claim iff it has a cross-claim reuse at distance 0, and retrieves with threshold 0.
  - Labels for withheld claims, and pairs whose images were not screened, are counted and excluded.
  - PR-AUC, calibration, localisation and robustness by image quality are reported as `notComputed`.
  - No thresholds are declared.

## Units and exactness
Money is held as integer minor units, with display text from `format_money`. Medians, multiples and rates are exact `{numerator, denominator}` ratios. Hamming distance is in bits. Image size is in bytes. A `units` dict is returned with each result. Inputs are never mutated, and output order does not depend on input order.

## Failure states
`INPUT_FIELDS`, `INVALID_ID`, `INVALID_TIMESTAMP`, `INVALID_DATE`, `INVALID_AMOUNT`, `AMOUNT_RANGE`, `INVALID_CURRENCY`, `INVALID_INTEGER`, `INVALID_DECIMAL`, `DECIMAL_RANGE`, `INVALID_HASH_BITS`, `INVALID_HASH`, `PEER_GROUP_COUNT`, `DUPLICATE_PEER_GROUP`, `OUTLIER_MULTIPLE_RANGE`, `CLAIM_COUNT`, `DUPLICATE_CLAIM_ID`, `UNKNOWN_PEER_GROUP`, `LOSS_AFTER_REPORT`, `NONPOSITIVE_AMOUNT`, `CURRENCY_MISMATCH`, `IMAGE_COUNT`, `DUPLICATE_IMAGE_ID`, `UNKNOWN_CLAIM`, `UPLOAD_BEFORE_REPORT`, `INVALID_BOOLEAN`, `INVALID_PARTITION`, `CASE_COUNT`, `DUPLICATE_CASE_ID`, `INVALID_LABEL`, `INVALID_REUSE_PAIR`, `DUPLICATE_REUSE_PAIR`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`.

## Tests
`tests/test_claim_anomaly.py` has 13 methods:
- the hand-computed referral queue order and reasons (C4, C2, C1, C3);
- Hamming distances 0 and 4, `sameClaimant`, and a threshold of 3 dropping the 4-bit (compression-like) match;
- point-in-time admission (a withheld claim, a late upload, and exclusion from the peer median);
- leave-one-out medians (25/3 with an odd peer count, 100/11 with an even count) and the `insufficient_peers` abstention;
- timeline rules, including a legitimate pre-report edit and capture after upload;
- missing metadata never creating a reason;
- the image-size limit excluding an otherwise exact reuse;
- within-claim duplicates being informational only;
- the shared view omitting claimant ids and hashes;
- the train/test leakage guard (near-duplicate, claimant overlap, clean, unverified);
- `evaluate_screening` against the exact-hash baseline (precision 3/4, recall 1, false-investigation rate 1/2 vs baseline recall 2/3; retrieval recall 1 vs 1/3);
- specific error codes;
- `proof_required` blocked for all three functions, plus immutability and order-independence.

Observed results: 13/13 for the module. The full quant suite ran 341 tests (243 at baseline, plus this and other concurrently added slices), all OK.

## Not claimed
These are deterministic conformance tests of metadata rules. They are not evidence of fraud detection, manipulation detection, localisation quality, calibration or predictive utility.

Perceptual hashes are caller-supplied, so their robustness to compression, crops and legitimate edits belongs to the caller's hash and is not verified here. Metadata timestamps can be missing or rewritten. Peer groups and multiples are caller-declared.

No claimant/device holdout dataset, data split, information-cutoff registration or acceptance thresholds exist yet. These must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.
