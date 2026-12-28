# GF-M12 slice 3: localisation quality and perceptual-hash robustness (issue #125)

`gefi_quant.claim_image_eval.evaluate_localisation` and `evaluate_hash_robustness`, version `claim-image-eval-1.0.0`. This is a new, evaluation-only module for the Claim Fraud Vision catalogue item. It works from caller-supplied evidence only:
- localisation quality from predicted and reference regions: exact-ratio IoU per region, hit rate at a declared IoU threshold, and abstentions when either side is missing;
- robustness of caller-supplied perceptual hashes to declared perturbations (compression, legitimate edits, crops): Hamming distance from the original and match retention at slice 1's threshold, by perturbation type and image-quality bucket.

No image is decoded, no region or hash is computed, no perturbation is generated, and no model is trained or run. A predicted region is a place to look, not a proven explanation of a model decision (`decisionAuthority: human_investigator`). GF-M12 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

Slice 1 (`claim-anomaly-1.0.0`, `gefi_quant/claim_anomaly.py`) and slice 2 (`claim-score-eval-1.0.0`) are unchanged. This slice reuses from slice 1: `_ts` (timestamp parsing), `_hash` (hex hash parsing), `_hash_config` (hashBits and the `nearDuplicateThreshold` range [0, hashBits/4]), `_distance` (popcount Hamming distance) and `MAX_IMAGES`. The retention threshold is therefore exactly slice 1's near-duplicate threshold, validated by slice 1's own code.

## Scope and inputs
- `evaluate_localisation`: `{regions, iouThreshold, asOf, requestedAssurance}`.
  - `iouThreshold`: decimal string in (0, 1].
  - `asOf`: UTC `YYYY-MM-DDTHH:MM:SSZ`.
  - `regions`: 1–2000 records `{id, imageId, predicted, reference, referenceAnnotatedAt}`. `predicted` and `reference` are `[x0, y0, x1, y1]` decimal strings in [0, 1] with x0 < x1 and y0 < y1, or null. `referenceAnnotatedAt` is required iff `reference` is not null.
  - Each record is one caller-declared predicted/reference pair. No matching or assignment between several regions is done here.
- `evaluate_hash_robustness`: `{originals, variants, perturbationTypes, imageQualityBuckets, hashBits, nearDuplicateThreshold, requestedAssurance}`.
  - `perturbationTypes`: 1–50 `{id, category}` with category `compression`, `legitimate_edit` or `crop`.
  - `imageQualityBuckets`: 1–50 unique ids.
  - `originals`: 1–2000 `{id, perceptualHash | null, imageQuality}`.
  - `variants`: 1–10000 `{id, originalId, perturbationType, perceptualHash | null}`. A variant takes its quality bucket from its original.

## Decision rules (also returned in `rules`)
- Reference admission: a reference is admitted iff `referenceAnnotatedAt <= asOf`. A later reference is withheld, counted and listed (`reference_withheld_after_asOf`); it is not an abstention.
- Localisation abstention: an admitted record with `predicted` null, `reference` null or both is an abstention (`predicted_missing`, `reference_missing`, `both_missing`). It is counted and excluded from the IoU statistics. `abstentionRate = abstentions / admitted records`.
- IoU: inter = max(0, min(x1) − max(x0)) × max(0, min(y1) − max(y0)); union = area_p + area_r − inter; IoU = inter / union, exact. Boxes that only share an edge have IoU 0.
- Hit: IoU >= `iouThreshold` (equality is a hit). `hitRate = hits / evaluated`. The result also gives mean, min and max IoU.
- Localisation baseline: `whole_image_baseline` predicts [0, 0, 1, 1] on the same evaluated records, so its IoU equals the reference area.
- Hash distance: d = popcount(original xor variant), using slice-1 hash parsing.
- Retention: retained iff d <= `nearDuplicateThreshold` (slice 1). `retentionRate = retained / evaluated`.
- Hash baseline: `exact_hash_baseline` retains iff d = 0, the same baseline as slice 1's `evaluate_screening`.
- Hash abstention: a null original or variant hash is an abstention (`original_hash_missing`, `variant_hash_missing`, `both_hashes_missing`). It is counted and excluded.
- Strata: variants are grouped pooled, by perturbation type, by category, by the original's image-quality bucket, and by type × quality. Each group gives variants, abstentions, evaluated, retained, retention rate, baseline retention and rate, and the min, max and exact mean distance. Empty groups are listed with null rates.
- Ordering: records and variants by id; groups by sorted declared id (categories in declared order).

## Units and exactness
Regions are normalised image coordinates parsed as exact fractions. IoU, means and rates are exact `{numerator, denominator}` ratios, or null when the denominator is zero. Hamming distances are integers. A `units` dict is returned with each result. Raw hashes are not echoed (`sharedViewPolicy`). Inputs are never mutated, and output does not depend on the order of records, originals, variants, types or buckets.

## Failure states
`INPUT_FIELDS`, `INVALID_ID`, `INVALID_TIMESTAMP`, `INVALID_DECIMAL`, `DECIMAL_RANGE`, `IOU_THRESHOLD_RANGE`, `REGION_COUNT`, `INVALID_REGION`, `DUPLICATE_REGION_ID`, `ANNOTATION_TIME_REQUIRED`, `ANNOTATION_TIME_WITHOUT_REFERENCE`, `PERTURBATION_COUNT`, `DUPLICATE_PERTURBATION`, `INVALID_PERTURBATION_CATEGORY`, `BUCKET_COUNT`, `DUPLICATE_BUCKET`, `UNKNOWN_BUCKET`, `ORIGINAL_COUNT`, `DUPLICATE_ORIGINAL_ID`, `VARIANT_COUNT`, `DUPLICATE_VARIANT_ID`, `UNKNOWN_ORIGINAL`, `UNKNOWN_PERTURBATION`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`. Slice 1's helpers add `INVALID_HASH_BITS`, `INVALID_HASH` and `INVALID_INTEGER` (threshold outside [0, hashBits/4]), raised unchanged.

## Tests
`tests/test_claim_image_eval.py` has 12 methods:
- hand-computed IoU: 1/7 (two offset quarter squares), 1 (identical), 0 (disjoint), 1/2 (containment, exactly at the threshold, so a hit); hit rate 1/2, mean IoU 23/56; threshold 0.51 removes the equality hit;
- abstentions (one of each kind) and a reference annotated after `asOf`, withheld rather than abstained (abstention rate 3/7);
- whole-image baseline: IoUs 1/4, 1/25, 1/4, 1/4, no hits, mean 79/400;
- IoU geometry: a shared edge gives 0, containment gives the area ratio, and an asymmetric overlap gives 3/11 in both directions;
- localisation error codes;
- hash retention, pooled and by type: distances 0, 4, 16, 2, 8; retention 3/5 vs exact baseline 1/5; mean distance 6; per-type results with abstentions;
- category, quality and type × quality strata: compression retention 1 (baseline 1/3), high quality 2/3 with mean distance 20/3, low quality 1/2, and an empty `medium` bucket with null rates;
- slice-1 threshold semantics: threshold 16 retains all 5, threshold 0 equals the baseline, and 17 is rejected by slice 1's range check;
- robustness error codes;
- `proof_required` blocked for both entry points, and an invalid assurance value rejected;
- immutability and order independence for both entry points;
- declared units, rules, limitations, not-claimed text and the shared view (no raw hash in the output).

Observed results: 12/12 for the module. The full quant suite ran 1184 tests, all OK; that count includes other concurrently added slices.

## Not claimed
These are deterministic conformance tests of evaluation arithmetic on small synthetic fixtures. They are not evidence of localisation quality, manipulation detection, hash robustness of any real hash function, fraud detection or predictive utility.

Regions, their pairing and perceptual hashes are caller-supplied. Perturbation types, categories and image-quality buckets are caller-declared; nothing is generated or graded here. Retention measures robustness to the declared perturbations only. The false-match rate between distinct images needs labelled negative pairs and is not computed (`notComputed.falseMatchRate`). The IoU threshold and slice-1 threshold are caller-declared; no acceptance threshold is declared or selected. The registered claimant/device holdout, information cutoff, baseline registration and acceptance thresholds must be preregistered before any statistical run. No latency is measured for this slice.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.

## Declarations (#125)

`declarations/claim-image-eval-localisation-1.0.0.json` declares `evaluate_localisation`. `declarations/claim-image-eval-hash-robustness-1.0.0.json` declares `evaluate_hash_robustness`. Both entries belong to version `claim-image-eval-1.0.0`, and the producer is unchanged. `evaluation/tests/test_evaluator_declarations_a.py` replays the examples, checks the hand-worked values and every refusal code, and sends seeded random inputs through the schemas.

Known defect, listed in the declaration: `evaluate_hash_robustness` raises an untyped `TypeError` when `originalId` or `perturbationType` is a list or an object. The input schema refuses both.

No study has measured either entry. `claim-image-eval-1.1.0` is declared for both entries. It differs from 1.0.0 only in stating the decision authority on the hash-robustness result.
