# GF-M09 vendor incident-replay experiment (#122)

**Question.** On a declared synthetic vendor population, the composite vendor-risk score is given the same number of
reviews per checkpoint as the incident-history baseline. Does it flag vendors before more of their material
incidents than the baseline does?

**Short answer: not shown either way. Final attempt 1 has status `inconclusive`.**

Both policies reviewed 912 vendor-checkpoints over 9 monthly holdout checkpoints:

| Holdout (430 approved vendors, 147 material incidents) | Detected before occurrence | Missed | Alerts followed by a material incident within 90 days |
|---|---|---|---|
| Composite `balanced` (chosen on training only), matched workload | 68 (46.3%) | 79 | 124 of 912 (13.6%) |
| `incident_history_baseline` | 69 (46.9%) | 78 | 107 of 912 (11.7%) |

The registered detection-rate difference is **−0.007**. Its 95% vendor-cluster bootstrap interval is **−0.082 to +0.068**,
over 115 vendors with incidents. The interval contains 0, so the primary criterion is inconclusive, and so is the plan
status under #73. All five invariant criteria passed:
- expired evidence is never current;
- the score decomposes exactly;
- assessments are point-in-time;
- the runner reproduces `replay_incidents`;
- `proof_required` returns blocked.

This describes **this synthetic population only**.

At the same workload, the composite alerts somewhat more often just before an incident (precision 13.6% against
11.7%). This difference is descriptive, with no interval and no criterion. Precision counts alerts, so a vendor alerted
at several checkpoints before the same incident counts each time. Detection counts each incident once. The two can
therefore move apart, as they do here; this attempt did not measure how much repeat alerts contribute.

## What was evaluated

**Protocol**
- `protocols/gfm09-vendor-incident-replay-v1.json` was committed in `eea33737` before any scoring method ran on any seed.
- Before registration, only structural counts of development seed 900 were inspected. The vendor count was raised
  from 600 to 1,200 on those counts alone.
- Protocol sha256: `0278eea90f90e09c5a720231f666a8f4956c723f93fea209e20ede628f6e3463`.

**Producer modules, unchanged**

| Module | Version | sha256 |
|---|---|---|
| `vendor_risk` | `vendor-risk-1.0.0` | `a5129619…7257b` |
| `vendor_identity_eval` | `vendor-identity-eval-1.0.0` | `77611c13…3f8ff` |

**Population**

`synthetic_vendor_risk_dgp.py` (`synthetic-vendor-risk-dgp-1.0.0`) generates the data. Its parameters have sha256
`5fb2d3c6…7012`, and the final seed is 122. The dataset sha256 is `eb599522…79b3`.

The population has 1,200 vendors over 36 months (2026-01 to 2028-12), with these properties:
- Each vendor has a latent monthly fragility (AR(1) on the logit scale).
- Material and minor incidents are drawn from that fragility and reported 0–30 days late.
- Financial evidence tracks the monthly path, with noise. Its cadence depends on the category: 6 or 12 months, with
  skipped cycles.
- Cyber evidence is yearly, only for some vendors, and reflects a posture correlated with the vendor's mean rather
  than with the month.
- Spend is independent of risk.

| Partition | Vendors (approved) | Evidence | Incidents (material) | Use |
|---|---|---|---|---|
| Training (hash mod 10 ≥ 4) | 717 (640) | 2,530 | 1,955 (512) | 15 checkpoints, 2026-07-01 to 2027-09-01; records dated on or before 2027-12-31 only |
| Holdout (hash mod 10 < 4) | 483 (430) | 2,585 | 2,119 (544) | 9 checkpoints, 2028-01-01 to 2028-09-01; 90-day horizon |

**Fixed rules:**
- `evidenceMaxAgeDays` 400 for both financial and cyber evidence;
- lookback 90 days;
- incident points 0.6 for material and 0.25 for minor;
- `reviewThreshold` 0.35, used only by the producer's own threshold policy below.

**Weight selection (training only).** The criterion is the detected-incident difference at matched workload, over
313 training material incidents. The baseline detected 160 of them.

| Grid entry (financial / operational / cyber / concentration) | Composite detected | Difference | Precision, composite vs baseline |
|---|---|---|---|
| **balanced** 1/1/1/0 (chosen) | 175 | +15 | 0.158 vs 0.132 |
| financial-heavy 2/1/1/0 | 168 | +8 | 0.152 |
| operational-heavy 1/2/1/0 | 172 | +12 | 0.150 |
| with-concentration 1/1/1/1 | 170 | +10 | 0.153 |

The training advantage (+15 of 313) did not carry over to the holdout (−1 of 147).

**Matched workload.** At each checkpoint the composite alerts the k vendors with the highest score, where k is the
number the baseline alerted (86–113). A null composite ranks last. Ties at the cut are resolved against the
composite: vendors without an upcoming incident are taken first. Ties occurred at 7 of the 9 checkpoints.

## Registered criteria (final attempt 1)

| Criterion | Rule | Observed | Outcome |
|---|---|---|---|
| detection-rate-difference | interval lower > 0 | −0.007 [−0.082, +0.068] | **inconclusive** |
| expired-evidence-as-current-count | = 0 | 0 | passed |
| decomposition-mismatch-count | = 0 | 0 | passed |
| point-in-time-mismatch-count | = 0 | 0 (every vendor at all 9 checkpoints re-assessed on records dated on or before the checkpoint) | passed |
| replay-reproduction-mismatch-count | = 0 | 0 of 15 | passed |
| isolation-failure-count | = 0 | 0 of 4 | passed |

The contract records proof as `not_run`. `proof_required` requests to `assess_vendors`, `replay_incidents`,
`evaluate_identity_merges` and `replay_alias_incidents` all returned `blocked` / `UNSUPPORTED_CAPABILITY`.

## Descriptive results

**Material incidents detected, by category (holdout):**

| Category | Incidents | Composite | Baseline |
|---|---|---|---|
| cloud | 20 | 8 | 9 |
| consulting | 18 | 6 | 7 |
| facilities | 19 | 6 | 8 |
| logistics | 19 | 5 | 4 |
| payments | 24 | 12 | 14 |
| software | 47 | 31 | 27 |

**Source coverage, from `replay_incidents`:** the current share of (vendor, financial or cyber, checkpoint) slots is:
- cloud 0.92, payments 0.91, software 0.89;
- consulting 0.53, logistics 0.52;
- facilities 0.35, where 0.50 of slots are missing and 0.15 expired.

**The producer's own threshold policy** alerts on `risk_review` at a composite of 0.35 or more, using the chosen
weights. Its workload differs from the baseline's, so it is reported descriptively only.

| Policy | Alerts | Precision | Missed incidents | Mean lead | Mean reactive delay |
|---|---|---|---|---|---|
| Composite threshold policy | 341 | 0.158 | 112 of 147 | 51.4 days | 37.9 days |
| Baseline | 912 | 0.117 | 78 | 48.7 days | 32.6 days |

The threshold policy reviews about a third as many vendors and misses more incidents.

**Compute:** the run took 7.2 s of wall time, with a 110 MB maximum RSS. Both are within the declared bounds of
1,800 s and 4 GiB.

## Limitations

- **Synthetic only.** The results are not evidence about real vendors, incident rates or evidence quality. In this
  process, recent incidents and the composite's operational component draw on the same signal, and the evidence is
  noisy. A different process could favour either policy. Its parameters were fixed before any scoring, but they are
  still a modelling choice.
- **A ranking comparison at the baseline's workload.** It is not an evaluation of the producer's threshold policy.
- **Identity merges are not tested.** Every synthetic vendor has a unique name and tax id, so the issue's
  supplier-identity merge test is not addressed here. Slice 3 (`vendor_identity_eval`) covers it on fixtures.
- **Not evaluated:** calibrated incident probabilities and material-change case handling. Complete-workload proof
  stays `unsupported_complete_workload`.
- **Vendors are independent.** The bootstrap resamples vendors, and the process has no shared shocks across vendors.
- **Development attempt 1 came first.** It ran on development seed 12301 under the same protocol, with no change after
  it. Its difference was −0.035, interval [−0.118, +0.043], status `inconclusive`. The only code change after it
  passes spend to the producer as an integer string, which leaves the values unchanged.

## Reproduce

From `platform/`:

```
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm09_vendor_replay_experiment.py --stage development
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm09_vendor_replay_experiment.py --stage final
```

Each run appends a new `results/gfm09-vendor-incident-replay/<stage>-attempt-N.json` and never overwrites one.

A final run is refused unless all of these hold:
- the protocol is registered and committed;
- the tree is clean;
- the producer and generator versions equal the registered ones.

Final attempt 1 ran at source revision `21af9b38`.
