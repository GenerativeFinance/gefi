# GF-M12 claim-photo reuse experiment (#125)

**Question.** On a declared synthetic population of insurance claims with rendered photos, does the claim-anomaly
screen find more reused photos across claims with a perceptual-hash near-duplicate threshold than with the exact-hash
baseline? The threshold is chosen on training claimants only. The comparison is pair F1.

**Short answer: no, under this protocol. Final attempt 1 has status `failed`.**

Training chose threshold 0, which makes the near-duplicate rule the same as the exact-hash baseline. Both methods
therefore produced the same pairs on the holdout:

| Holdout (450 claims, 1,103 photos, 79 screened labelled pairs) | Found | Missed | Unlabelled detections | F1 |
|---|---|---|---|---|
| Near-duplicate rule, threshold 0 (chosen on training) | 41 | 38 | 1 | 0.678 |
| Exact-hash baseline | 41 | 38 | 1 | 0.678 |

The registered F1 difference is **0**. Its 95% image-cluster bootstrap interval is **[0, 0]**, over 63 clusters.
The upper end is not above 0, so the primary criterion fails, and so does the plan status under #73. This is the
registered rule applied as written.

All six invariant criteria passed:
- `check_split_leakage` reports clean on the registered split, and catches a planted shared hash, claimant and device;
- no photo over `maxImageBytes` is used, and every oversized photo is counted as an abstention;
- no reason fires on missing metadata;
- screening at the point-in-time cut-off gives the same output as screening only the data available then;
- the runner reproduces `evaluate_screening`'s retrieval counts;
- `proof_required` returns blocked / `UNSUPPORTED_CAPABILITY` on all three entry points.

This describes **this synthetic population and this caller hash only**.

## Why training chose 0

The training grid on the final seed (68 screened labelled pairs):

| Threshold | Found | Unlabelled | Missed | F1 |
|---|---|---|---|---|
| **0** | 26 | 2 | 42 | **0.542** |
| 2 | 33 | 25 | 35 | 0.524 |
| 4 | 36 | 81 | 32 | 0.389 |
| 8 | 43 | 403 | 25 | 0.167 |
| 16 | 63 | 2,223 | 5 | 0.054 |

Raising the threshold to 2 finds 7 more reused pairs but adds 23 unlabelled ones. These unlabelled pairs were not
broken down by source. The population's designed source of close but unrelated photos is the popular scene families:
different claims photographing the same scene with small jitter. Development seed 12501 showed the same pattern: F1
0.675 at 0 against 0.642 at 2.

The holdout Hamming distances of labelled pairs, which are descriptive only, show where the hash fails:

| Transform | Pairs | Found at 0 | Distances |
|---|---|---|---|
| exact copy | 14 | 14 | all 0 |
| downscale 0.6 | 8 | 7 | 0–2 |
| brightness/contrast | 11 | 8 | 0–2 |
| JPEG q40 / q70 | 14 | 8 | 0–4 |
| crop 8% | 7 | 0 | 6–18 |
| rotate 3° | 9 | 0 | 2–16 |
| downscale + crop + JPEG | 7 | 0 | 4–12 |
| two copies of one source (sibling pairs) | 9 | 4 | 0–12 |

Re-encoding, rescaling and tonal changes stay within 0–4 bits. Crops and rotations mostly move 6–18 bits; on
training, thresholds that reach that range bring hundreds to thousands of unlabelled pairs. No threshold on this hash separates them. The limit is in the caller
hash, not in the producer's rule. A different hash (crop-robust or keypoint-based) might change this; this attempt
does not test one.

## Referrals (descriptive, no criterion)

`evaluate_screening` on the holdout, with claim-level fraud labels:

| | Referred fraud | Missed fraud | Referred non-fraud | Precision | Recall |
|---|---|---|---|---|---|
| All rules (threshold 0) | 66 | 36 | 41 | 0.617 | 0.647 |
| Exact-hash reuse only | 40 | 62 | 27 | 0.597 | 0.392 |

Besides exact reuse (84 reasons), the holdout reason counts are: photo before loss date 16, amount outlier 18, edited
after report 9. Referrals by declared fraud kind:
- image reuse: 39 of 71;
- old photo: 16 of 18;
- inflated amount: 11 of 13;
- no fraud: 41 of 348.

The 41 non-fraud referrals were not broken down by reason in this attempt. A referral is a reason to investigate, not
a fraud finding.

## What was evaluated

**Protocol**
- `protocols/gfm12-claim-image-reuse-v1.json` was committed in `b5785a0d` before any scoring ran on any seed.
- Before registration, only structural statistics of development seed 12501 were inspected. No retrieval number was
  looked at.
- Protocol sha256: `04c44681…e8b1`.

**Producer**

`gefi_quant.claim_anomaly` `claim-anomaly-1.0.0` was used unchanged (sha256 `6298bafd…1d71101`).

**Caller hash**

`gfm12-dct-phash-64-v1`: greyscale, LANCZOS to 32×32, orthonormal 2-D DCT-II, 8×8 low frequencies, and a bit per
coefficient above the median of the 63 AC terms. The full definition is in the protocol.

**Population**

`synthetic_claim_image_dgp.py` (`synthetic-claim-image-dgp-1.0.0`, parameters sha256 `7d9acefc…ea2c6b`) generates
the data. The final seed is 125.
- Photos are 160×120 scenes of gradients and shapes, rendered with Pillow, with blended noise, uploaded as JPEG q90.
- Fraud shares are 15% image reuse, 3% old photo and 3% inflated amount.
- A reused photo is an earlier upload after one of eight declared transforms. When the claimant has an earlier
  photo, it is their own half the time.
- 35% of claims draw their scene from 25 popular scene families. These are the hard negatives.
- 2% of photos that are not reuses are uploaded as oversized PNGs, which exceed `maxImageBytes` 40,000.

**Split**
- Training claims are reported from 2027-01-01; the training partition is screened as of 2027-07-01.
- Holdout claims are reported from 2027-07-01 and are screened as of 2028-01-01.
- Claimant and device prefixes differ between the two partitions.

**Runs**
- Each stage took about 11 s of CPU and 61 MB of memory.
- The final stage ran from a clean tree (`treeDirty: false`).

## Attempts

| Attempt | Seed | Threshold chosen | F1 difference | Interval | Status |
|---|---|---|---|---|---|
| `development-attempt-1.json` | 12501 | 0 | 0 | [0, 0] | failed |
| `final-attempt-1.json` | 125 | 0 | 0 | [0, 0] | failed |

The protocol was not changed after the development attempt.

## Reproducibility note (found after the final attempt)

`Image.effect_noise`, used in `_render`, draws from the C library's `rand()`, not from the seeded Python generator.
Within one process, a second call to `population` with the same arguments therefore gives different photo bytes.

The stored attempts still reproduce. In a fresh process, `rand()` starts from its default seed and the generator calls
it in a fixed order. Re-running each stage's generator in a fresh process gave the stored `photoBytesSha256` for both
partitions of both seeds.

Reproduction depends on the C library's `rand()` sequence (glibc here) and on nothing else in the process calling
`rand()` first. On another platform, the photo bytes, and so the hashes and counts, may differ. Claims, labels and
timestamps come only from the seeded generator and do not depend on this.

A future version should draw the noise from the seeded generator. That would be a new generator version and a new
protocol version; it is not done here. `tests/test_gfm12_claim_image_experiment.py` checks reproduction across fresh
processes.

## Limitations
- Synthetic population only. Rendered scenes are simpler than real claim photos, and the transforms are a declared
  list. Nothing here is a claim about real claim fraud or real photographs.
- One caller hash was evaluated. The result is about this hash with the producer's Hamming rule.
- The producer has no vision or manipulation model. Localisation, calibration and PR-AUC are not evaluated, because
  the producer emits binary referrals.
- The producer caps one call at 2,000 images, which bounds the population size.
- Proof stays `not_run`, because complete-workload proof is unsupported.

## Re-running

From `platform/`:

```bash
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm12_claim_image_experiment.py --stage development
```

```bash
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm12_claim_image_experiment.py --stage final
```

Each run appends a new attempt file and never overwrites one. The final stage refuses to run on an unregistered
protocol, an uncommitted protocol, a dirty tree, or producer and generator versions that differ from the registered
ones.
