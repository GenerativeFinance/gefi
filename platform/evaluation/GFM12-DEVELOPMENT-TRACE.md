# GF-M12 synthetic development image and referral trace

Refs #125. Start from the registered **failed** #629 experiment and preserve its
original final seed125, development seed12501, protocols, thresholds and report
bytes. This patch adds a separate development-only diagnostic, with population,
transformations, labels, fixed thresholds, baselines and conformance criteria
committed at `599a51d2` before scoring. It does not train a model, tune a threshold,
access the final population or run another holdout comparison.

## What is being traced

Six source groups in three synthetic scene families, 60 actual JPEG payloads,
54 claims: 36 authored review-positive and18 review-negative cases. There is no
real claimant, camera, insurer, loss or investigator adjudication. Each group
includes original/exact-copy, JPEG70/JPEG40 compression, crop8%, rotation3°,
legitimate pre-report brightness edit on the same claim, authorized cross-claim
device-style re-encoding, independent device-style recapture and missing hash/
metadata. Device changes are named synthetic transformations or sidecar IDs,
not validation across physical cameras.

The original generator uses `Image.effect_noise`, with libc-dependent random
state. It is unchanged. The new `synthetic-claim-image-development-1.0.0`
renderer derives every noise pixel from keyed SHA-256 bytes, without ambient
RNG or libc noise. Group/call order cannot change its pixels. Tested encoded
payloads, dimensions, decoded-pixel/file hashes, exact versions and codec
identity are archived because JPEG bytes can still vary by codec build.

The unchanged caller hash `gfm12-dct-phash-64-v1` is computed on the actual
payload bytes. The unchanged `claim-anomaly-1.0.0` producer receives those hashes
as caller metadata. It is a rule-based referral mechanism, not a trained vision,
manipulation, fraud-probability or localisation model.

## Exact means which exact?

- SHA-256 byte equality: identical uploaded file bytes; diagnostic only.
- The accepted `exact_hash_baseline`: identical **64-bit perceptual-hash bits**,
  not identical files or pixels. Different uploads can collide at distance0.
- Fixed near-duplicate thresholds0/2/4/8/16 on that same hash. Every tradeoff is
  reported. No threshold is selected, and no superiority threshold is invented.

Per-image/source traces retain original and transformed identities, actual file
and pixel hashes, dimensions, pHash, bit distance, supplied/missing hash and
cross-claim/within-claim status. Independent bit-string comparison enumerates
all expected pairs without the producer's distance helper. Actual matches and
claim queues are reconciled against the existing `evaluate_screening` contract.
The byte-equality diagnostic uses the same54 hash-available images for a clear
admission denominator; it is not renamed as the original baseline.

## Reuse, fraud and investigation workload

Source-derived transformations have explicit content-reuse labels, independent
of their hash distances. Legitimate edits on the same claim do not become
cross-claim reuse pairs. Authorized sharing can be a true content-reuse match
and still be a review-negative claim. Independent recaptures are distinct-content
hard negatives. None of these labels is a real fraud adjudication.

A reuse match can refer both claims, including the benign original source. The
false-investigation workload counts every referred review-negative claim,
including those source claims, and records their IDs/categories. It is a queue
burden under authored fixture labels, not an estimate of wrongful real-world
investigations. Counts and rates stay separate:

- Claim FP/(FP+TN): denominator18 declared review-negative claims.
- False share of queue: FP/(TP+FP), a different denominator.
- Pair retrieval:210 declared cross-claim content-reuse pairs;162 have hashes on
  both images. Missing hashes remain counted as missed under the existing
  all-declared-pairs metric; the hash-available conditional metric is separate.
- Pair false positives: distinct-content matches, not automatically fraudulent
  or non-fraudulent claims. No independence interval is inferred from pairs
  sharing a source/claim/device/family.

Missing metadata creates abstention, not an adverse reason. A non-referred claim
remains `no_rule_triggered_not_cleared`. Referrals are for human review only;
automated denial is unsupported and actual human review remains unperformed.

## Archived failed result remains failed

The old reports are read, hashed and checked through #629's own contract
translation; no original population generator or scoring stage is called by
this diagnostic. Original unit tests still exercise bounded development-seed
fixtures, separately from a full registered stage. Both archived stages remain
failed, with threshold0. Final:41 of79 screened labelled pairs, F1 difference0,
interval[0,0]. Historical false-investigation counts remain41/348 for all rules
and27/348 for the exact-pHash baseline. These historical observations are not
replaced by the new development results.

Conformance may pass while the original primary experiment remains failed.
The existing #73 criteria/metrics/outcomes/states shape is reused for this
separately named diagnostic, without creating a competing shared envelope.

## Why no new holdout comparison yet

No independently validated alternative hash/vision method, fresh adjudicated
population or investigator workload budget exists here. Therefore no new
holdout is opened and no new success claim is justified. A future comparison
must preregister permitted independently labelled source/scene/reuse groups,
claimants and actual capture devices with disconnected train/validation/holdout
components, information cutoffs, baselines, threshold selection and explicit
false-investigation/calibration criteria before access. Legitimate sharing and
sensor/codec changes must be represented. Development traces are not that gate.

## Replay and focused checks

Supported Python3.12.14, NumPy2.2.6 and Pillow13.0.0 from the existing lock.
From platform/:

```sh
PYTHONPATH=evaluation:services/quant-engine python -m claim_image_development_trace --out /tmp/claim-dev-new.json
PYTHONPATH=evaluation:services/quant-engine python -m claim_image_development_trace --payload-dir evaluation/results/gfm12-development-trace/attempt-2/images --out /tmp/claim-dev-archived-new.json
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_claim_image_development_trace.py -v
PYTHONPATH=services/quant-engine python -m unittest discover -s services/quant-engine/tests -p 'test_claim*.py' -v
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_gfm12_claim_image_experiment.py -v
PYTHONPATH=evaluation:services/quant-engine python -m record_claim_image_development_trace --out /tmp/claim-dev-record-new
```

The recorder requires clean committed source and a new output directory. It
retains every tested payload, full pair/workload trace, source/file identities,
exact library/codec/runtime versions and actual counted-runner logs. Failed
attempts are retained; existing attempts are never overwritten. Canonical
`test_*.py` selection already collects new tests, with no shared CI edits.
Peak RSS, cost, enforced resource bounds and human-review time are unmeasured.

## Original issue criteria and remaining gates

| Criterion | Supplied here | Outstanding |
|---|---|---|
| Model schemas/units/missing/permitted-use declaration | Exact source/hash/version identities and null/abstention semantics | Approved complete model/vision declaration and calibrated task scope |
| Authorized run/snapshot/provenance/artifacts | Public authored synthetic images, immutable plan/source and actual payloads | Permitted claimant/device-separated originals and authorized rights/config/run/artifact admission |
| Distinct GF-M12 evaluation | Actual transformations, independent pair/referral reconciliation, historical failed evidence retained | Independent labelled holdout, stronger method if warranted, localisation, PR-AUC, calibration and real robustness |
| Shared per-attempt evidence | Existing criterion/metric/state shape, append-only development records | Durable shared attempt/retry/result admission |
| Counted PR and broader checks | Existing collector; focused synthetic tests | Hosted checks and preregistered broader approved-data experiment |
| Shared UI | Inspectable development evidence only | S03 authorized workspace, genuine unavailable/referral/evidence states and recovery |

Keep #125 open. No fraud finding, certified insurer performance, new image-model
activation or FZKML work is delivered.

## Actual executed development results

Qualifying implementation: `e458f49af7843c63098922e9419c45ae03a444f7`.
Registration/input commit: `599a51d2d816605e1fa15d4f8848d601a8328627`.
The first full trace was executed only after both were committed. The canonical
worker passed **63 distinct tests**, zero failures/skips:14 new,13 anomaly,
12 score,12 image-evaluation and12 original registered-study checks. No test
counts are accumulated across repeated runs. Local Python3.12.14/macOS,
Pillow13.0.0, NumPy2.2.6, JPEG codec API6.2, zlib1.3.1.zlib-ng. Actual commands,
runtime and source identities are retained in the receipt.

The diagnostic's conformance criteria passed. The primary #629 experiment
still **failed**. All following counts concern the new60-image/54-claim
synthetic development population only:

| Fixed pHash threshold | Reuse pairs found /210 | Distinct-content false pairs | Review-positive claims referred /36 | Review-negative claims referred /18 | False share of queue |
|---|---:|---:|---:|---:|---:|
| 0 (exact pHash bits) | 63 | 8 | 15 | 14 | 14/29 |
| 2 | 84 | 44 | 22 | 18 | 18/40 |
| 4 | 90 | 123 | 24 | 18 | 18/42 |
| 8 | 102 | 562 | 30 | 18 | 18/48 |
| 16 | 146 | 1093 | 30 | 18 | 18/48 |

At threshold0, false-investigation workload is14/18 negative claims: six benign
source claims (also containing legitimate same-claim edits), six authorized
sharing claims and two independent recaptures. At threshold2 it is18/18. These
are workload counts for this deliberately difficult, small synthetic scene mix,
not estimates for real insurers. Threshold2 retrieves21 additional labelled
pairs and adds36 distinct-content false pairs; no threshold was selected.
The literal byte-equality diagnostic refers6 positive and6 negative claims
(6/18 false-investigation rate), distinct from the accepted pHash baseline.

Direct transformed-image versus original source traces (six per variant):

| Variant | pHash distance range | Cross-claim source matches at0 /2 /16 |
|---|---|---|
| Exact copy | 0 | 6 /6 /6 |
| JPEG70 | 0–2 | 5 /6 /6 |
| JPEG40 | 0–2 | 3 /6 /6 |
| Crop8% | 12–20 | 0 /0 /4 |
| Rotation3° | 4–16 | 0 /0 /6 |
| Authorized device-style re-encode | 0–2 | 5 /6 /6 |
| Independent device-style recapture | 0–6 | 1 /4 /6 |
| Legitimate brightness edit, same claim | 0 | 0 /0 /0 (not a cross-claim pair) |
| Missing-hash copy | 0 (computed for trace only) | 0 /0 /0 (supplied hash is null) |

These source-pair counts differ from the full sibling/cross-group pair table.
Same-claim edits do not create a cross-claim reason by themselves, although the
source claim can still be referred because another claim reused its image.
Six missing hashes create six hash abstentions and no reasons on those images.
Changing device IDs alone leaves screening unchanged; physical-device
performance remains unmeasured. No localisation output or calibrated score is
invented from the hash distance.

Every tested image is retained under
`results/gfm12-development-trace/attempt-1/images/`, with a per-image byte/pixel
identity and source relationship in `result.json`. Encoded bytes reproduce in
two fresh local processes and after reversing group order. The complete report
also replayed exactly from the archived payloads;20 named source/input/test/
collector/lock files were verified against their hashes and recorded Git source.

| Artifact | SHA-256 of file bytes |
|---|---|
| `attempt-1/result.json` | `f447f631af0cf68652545272e1b20220282810cc86d66fc3b258e47363d963be` |
| `attempt-1/receipt.json` | `137b7f138b0d42956cd8b36234e383988668a6de38215acd2f9e9dce6b005e3e` |

Canonical digest of the image-row-order array of `{fileName,payloadSha256}`:
`283a1055a95ed8c4e1d11db1225ce40c0a14dc8c83f2aa9e7f9a416f1b6d790a`.
The receipt's compact-JSON result digest is separate from pretty-printed file
hashes. Original #629 report byte hashes remain
`dab5e4ad9c3add967ca828bc896c0cc3e2dd824c64c7a64ce594cd27342b67a9`
(development) and
`0fbf184795dc550e7b68b9382af56452ec88a88c5c79be5a3f8a425320ea7fca`
(final). Their seeds, failed states and outputs remain intact.


## Metadata provenance clarification

Capture/modification times and the supplied `exifPresent` flag are authored
sidecar test inputs, **not extracted camera metadata**. All60 actual encoded
JPEGs have no embedded EXIF. Fifty-four synthetic sidecars declare EXIF present;
six deliberately missing-metadata cases declare it absent. Current image rows
record `encodedExifPresent`, `suppliedExifPresent` and
`metadataOrigin: authored_sidecar_fixture_not_extracted` separately, so the
synthetic flag cannot be mistaken for an observed encoded fact. Actual metadata
extraction/validation is not measured here. Device identifiers are also authored
sidecars, not authenticated capture hardware.

The first committed-source trace remains in `attempt-1`, with its source and
hashes above. A follow-up source adds these provenance observations and assertions
without changing images, labels, thresholds, methods or workload calculations.
Its new execution is retained in `attempt-2`; strict replay must use each
attempt's pinned source. The current-source archived-payload command targets
attempt-2. No original result or first attempt was rewritten.

Current qualifying metadata-provenance source:
`7d2dc98c681b31125d9079956ab24f406149c47e`. Attempt2 passed the same63 distinct
focused tests, zero failures/skips. Its60 payloads are byte-identical to attempt1;
all pair, distance, referral and workload observations are unchanged. Strict
current-source replay from attempt2 payloads and20 source-file identities passed.
The two executions are not120 independent images or126 distinct tests.

| Current artifact | SHA-256 of file bytes |
|---|---|
| `attempt-2/result.json` | `d3d964a024618a992e629d1e4c76484796237bc5f66a9f57ebaeedfa5dcba965` |
| `attempt-2/receipt.json` | `fcfb4f2e9ba483947f1af9570d872ed99769912157f1fffc9550223b9bf0af56` |

The original source/profile and new encoded-versus-sidecar metadata facts remain
separately attributable through both receipts. All original #629 outcomes,
seeds and outputs remain unchanged and failed.
