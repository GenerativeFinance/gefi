# GF-M10 fraud-graph ranking experiment (#123)

**Question.** The population is a declared synthetic payment population with delayed labels, about 3% fraud,
legitimate shared devices and an entity-disjoint holdout. On it, does the GF-M10 graph rule score rank fraudulent
payments above legitimate ones better than ranking by payment amount?

**Short answer: no. Final attempt 1 has status `failed`.**

| Measure | Graph rule (`device-and-links`) | Payment amount |
|---|---|---|
| Holdout average precision | 0.079 (tie bounds 0.063–0.140) | 0.422 (tie bounds 0.4218–0.4218) |

- **Primary difference.** The registered difference is graph tie-lower minus amount tie-upper: **−0.359**. Its 95%
  identity-cluster bootstrap interval is **−0.424 to −0.278**, over 1,191 clusters and 1,000 replications.
- **Chance level.** Fraud prevalence among labelled holdout payments is 2.9%, which is the average precision of a
  random ranking.

The interval lies entirely below 0, so the primary criterion fails. Under the #73 rule this makes the plan status
`failed`. All four invariant criteria passed: no future-edge leakage, a disconnected holdout, exact ranking
reproduction, and proof and tenant isolation.

This is a result about **this synthetic population only**. It is not evidence about real payment fraud, and the
graph rule did not fail any arithmetic check. On this population the rule carried some signal: it beat the
prevalence. But in this process the amount carries much more.

## What was evaluated

**Protocol**
- `protocols/gfm10-fraud-graph-v1.json` was committed in `97657fd8` and pushed before any scoring method ran on
  any seed.
- Before registration, only structural statistics of development seed 900 were inspected: counts, prevalence and
  late labels.
- Protocol sha256: `20de418bbd687aaa8fac964029e7650cc289addabe890e4267bcdd0d8e425a24`.

**Producer modules, unchanged**

| Module | Version | sha256 |
|---|---|---|
| `fraud_graph` | `fraud-graph-1.0.0` | `0ab2cb20…5a4` |
| `fraud_graph_eval` | `fraud-graph-eval-1.0.0` | `3d6085b4…9a1` |
| `fraud_graph_latency` | `fraud-graph-latency-1.0.0` | `0b7388cb…27b` |

**Population**

`synthetic_fraud_graph_dgp.py` (`synthetic-fraud-graph-dgp-1.0.0`) generates the data. Its parameters have sha256
`39a7e02e…c324`, and the final seed is 123. Each population is active for 60 days, followed by a 60-day
label run-off. A population contains:
- 1,400 legitimate accounts, each with its own device;
- households of 2–4 accounts that share a device and are linked;
- 6 kiosk devices, each used by 8–25 unrelated accounts;
- 40 businesses with many payers and suppliers;
- 12 mule rings that share device-farm devices;
- 4 account-takeover crews, each attaching one device to 3–8 victims;
- 25 bust-out accounts.

| Population | Active | Edges | Payments | Fraud payments | Dataset sha256 |
|---|---|---|---|---|---|
| Training (`tr`) | 2027-01-01 to 2027-03-02 | 15,248 | 13,264 | 323 | `9ce003e6…01f2` |
| Holdout (`ho`) | 2027-05-01 to 2027-06-30 | 15,136 | 13,116 | 384 | `c8859e18…d40b` |

**Labels**
- A fraud label arrives 1 day plus an exponential delay (mean 14 days) after the payment.
- A legitimate label arrives when the 45-day chargeback window closes.
- Two holdout fraud payments were still unlabelled at evaluationEnd (2027-08-29). They are left out of precision and
  average precision, as the producer defines them.
- Holdout average precision covers 13,114 labelled payments: 382 fraud and 12,732 legitimate.

**Rule selection (training only)**

Each grid entry was scored on the training population with labels written before 2027-05-01 (= splitAt). The entry
with the highest tie-lower AP was chosen.

| Grid entry | Training AP tie-lower | Value | Tie-upper |
|---|---|---|---|
| **device-and-links** (chosen) | 0.0503 | 0.0646 | 0.1300 |
| device-heavy | 0.0436 | 0.0595 | 0.1225 |
| flow-heavy | 0.0341 | 0.0490 | 0.1496 |
| uniform | 0.0337 | 0.0515 | 0.1399 |

**Baseline:** holdout payments ranked by amount, largest first. It uses no graph feature and no label.

## Registered criteria (final attempt 1)

| Criterion | Rule | Observed | Outcome |
|---|---|---|---|
| ap-difference | interval lower > 0 | −0.359 [−0.424, −0.278] | **failed** |
| future-edge-leakage-mismatch-count | = 0 | 0 of 200 sampled payments | passed |
| holdout-connection-count | = 0 | 0 (`components_disjoint`, `disconnected_holdout_verified`) | passed |
| ranking-reproduction-mismatch-count | = 0 | 0 of 24 comparisons | passed |
| isolation-failure-count | = 0 | 0 of 7 checks | passed |

The criteria are already in #73 form (`gte`/`eq`), so the stored contract needs no translation.
- The primary threshold is the smallest positive double, so #73 `gte` passes exactly when the lower end is above 0.
- The contract records proof as `not_run`.
- `proof_required` requests to all five producer entry points returned `blocked` / `UNSUPPORTED_CAPABILITY`.

## Where the difference comes from (descriptive)

Results at selected alert budgets on the holdout:

| Budget | Graph TP / FP | Graph precision | Graph recall | Graph value capture | Amount TP / FP | Amount precision | Amount recall | Amount value capture |
|---|---|---|---|---|---|---|---|---|
| 100 | 11 / 88 | 0.11 | 0.03 | 0.04 | 62 / 38 | 0.62 | 0.16 | 0.41 |
| 400 | 56 / 343 | 0.14 | 0.15 | 0.11 | 181 / 218 | 0.45 | 0.47 | 0.76 |
| 1600 | 151 / 1,448 | 0.09 | 0.40 | 0.34 | 314 / 1,284 | 0.20 | 0.82 | 0.96 |

The rule scores the payer, not the payment, and it fires on any payer whose account sits in a dense neighbourhood.

**Fraud from structured payers.** The rule finds mule forwarding: 116 of 139 at budget 1600, and 47 already within
the top 200.

**Fraud from ordinary payers.** Scam payments sent by legitimate victims (16 of 140) and bust-out payments from fresh
accounts (0 of 60) come from payers with ordinary features. The rule cannot see them, but their amounts are large.

**False positives.** Legitimate households, kiosk users and businesses also have shared devices, links and high fan.
All 20 top-ranked alerts (score 8) are legitimate payments.

Recall at budget 400, by generator typology (truth is used only for this table):

| Typology | Fraud | Graph | Amount |
|---|---|---|---|
| mule_forwarding | 139 | 47 | 51 |
| scam_victim_payment | 140 | 6 | 54 |
| account_takeover | 43 | 3 | 25 |
| bust_out | 60 | 0 | 51 |

**Adversarial duplicate-device settings (descriptive, chosen rule):**
- `deviceAccountCap = 5`: 172 device edges excluded; AP 0.076 (tie bounds 0.060–0.138). This is about unchanged,
  because the cap trims kiosks and rings alike.
- `minLinkConfidence = 0.8`: 208 device links and 28 account links excluded; AP 0.044 (0.034–0.072). This is worse,
  because farm, ring and kiosk links are drawn with confidences down to 0.5–0.6.

**Latency (descriptive; single environment: 4-CPU x86_64, CPython 3.13; no service-level claim):**
- The primary holdout `evaluate_alert_curves` call took 1.08 s for 30,384 edges and 13,116 scored payments. That
  is about 0.08 ms per scored payment, but it is a batch replay, not per-decision latency.
- `measure_scoring_latency` gave a p95 of 0.191 s for one full `evaluate_time_split` on 9,200 edges, and 0.665 s on
  29,300 edges. Each figure comes from 5 samples after 1 warm-up.

**Compute:** the run took 151 s of wall time and 151 s of CPU, with a 171 MB maximum RSS. All are within the
declared bounds of 1,800 s, 1,800 s and 4 GiB.

## Corrections and limitations

- **Every holdout payer was "established."** The protocol's fourth limitation says each holdout payer is new at its
  first payment. That is wrong for this process. Every account registers a device (a `uses_device` edge) before its
  first payment, and the producer counts any prior edge as history. So the new-versus-established split is
  degenerate here: 0 fraud payments by new payers. The issue's new-versus-established comparison is therefore
  **not** answered by this attempt. The protocol is not edited after the final attempt.
- **Development attempt 1 came first.** It ran on development seed 12301 under the same protocol, with no change
  after it. It gave the same picture: graph AP 0.069 (0.051–0.130) against 0.396 for amount, status `failed`.
- **The comparison is narrow.** There is one tabular baseline, and one fixed family of uncalibrated rules chosen
  from a four-entry grid. A learned graph model, or rule features used together with amount, are not evaluated. The
  result says the declared rule alone ranks worse than amount here. It does not say graph information is useless.
- **The process decides how much each signal carries.** Fraud amounts are drawn larger than legitimate ones, and
  three of the four fraud typologies leave no structural trace on the payer. Another process could reverse the
  result. These parameters were fixed before any scoring, but they are still a modelling choice.
- **Not evaluated:** calibrated risk estimates, escalation decisions, real fraud data, real label delays and graph
  privacy. Complete-workload proof stays `unsupported_complete_workload`.

## Reproduce

From `platform/`:

```
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm10_fraud_graph_experiment.py --stage development
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm10_fraud_graph_experiment.py --stage final
```

Each run appends a new `results/gfm10-fraud-graph/<stage>-attempt-N.json` and never overwrites one.

A final run is refused unless all of these hold:
- the protocol is registered and committed;
- the tree is clean;
- the producer and generator versions equal the registered ones.

The final population is deterministic, so a repeat reproduces the ranking digests:
- graph `aa1eed22…c433`;
- amount `eaa54539…d010`.

Final attempt 1 ran at source revision `ff70a2dc`.
