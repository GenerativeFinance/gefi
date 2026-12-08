# GF-M54 alarm-threshold development diagnostic

Refs #166. This bounded diagnostic reuses the accepted #389 producer and #411
reference cases. It does not train a detector, revise the reference admission,
audit another chronological split or rescore #880's registered population.
All results are **previously inspected synthetic development mechanics**.

## Registration and ownership

Base main is `9fbae2dc9d5dd0e72390589f3dd4c6d2123c0d21`. The population, nine
thresholds, metrics, baselines and zero-error mechanical criteria were committed
and pushed before execution. Final registration:
`b32fa60f5df88f7ebfad2981c724eeb5893f1db0`, protocol SHA-256
`0694288d4d06a1a6c0a655f77ee3292310e5362074a85369abed170c40137515`.
The initial grid/population commit `b009e30f` is also preserved. The final
registration pins only the owned entry in the shared admission plan, allowing
unrelated plan additions; whole shared-file digests are registration context.

The issue and #57 were checked for claims. #411's owner received the bounded
handoff without any plan/adapter edits. Open #880 at
`d6c4bfd5aa71055356598d7091080c13d5798dec` owns the chronological split audit,
causal replay and original score results. Its protocol, population and retained
attempt hashes are recorded in the new registration; its runner is unexecuted.
Open #744's documentation/public-method work is also untouched.

## Population and scope

Only the two computed cases from `reversal-detector-2026-12-04` enter this grid:

- `hand_labels_purge_and_trade`: 18 authored closes, nine test-role bars, one
  scorable supplied signal, eight null-signal abstentions, caller regime `calm`.
- `zigzag_perfect_signals`: 72 authored closes, 36 test-role bars, all scorable;
  18 `calm` and 18 `volatile` test-role observations.

These producer `test` partitions are **development-only in this diagnostic**.
No independent population approval exists. The zigzag's high supplied scores
were authored at future local extrema, and the hand case is outcome-aligned.
They are oracle-like numerical fixtures, not causal predictions or calibrated
probabilities. Their apparently perfect high-threshold matches are not a
measure of forecasting quality. There is no random sampling or seed.

The other two accepted cases remain noncomputed controls. The unchanged #411
reference adapter reruns all four, preserving the overlap refusal and unsupported
request outcome. Neither is included as a zero-alert evaluated population.

## Fixed rule and independent reconciliation

Thresholds are `0.05`, `0.1`, `0.100000000001`, `0.5`, `0.8`,
`0.800000000001`, `0.9`, `0.900000000001`, `1`. Alarm inclusion is **score >=
threshold**, including equality. Every cell is retained; no winning threshold
is selected. The original threshold 0.5 and an unconditional no-alarm control
are the baselines. Counts use the same eligible population in every cell.

Only `evaluation.threshold` changes. Prices, regimes, supplied score values and
directions, event definition, feature lookback, partitions, embargo, horizon,
matching tolerance, entry delay and costs remain identical. Labels, native
partition audit, training base rate, Brier and calibration values must remain
identical across the grid. Threshold 0.5 reproduces the exact original archived
output; archives and original score results are never rewritten.

The independent oracle uses rational source prices to reconstruct strict prior
extrema, invalidation and the first confirming bar. Alarm membership uses exact
decimal score/threshold comparisons. Each alert matches the nearest
same-direction test-role turning label within one bar; ties choose the earlier
turn. Multiple alerts may match one event, as in the accepted evaluator.

Per case and **signal-bar regime**, report:

- All test bars, scorable bars, abstentions, threshold-suppressed eligible bars,
  raw alert identities and exact load fractions against both denominators.
- Matched and unmatched alerts, lead-observation coverage and cross-regime
  matches. Unmatched alarms have no invented lead time and remain in alert load.
- Signed turning lag `signalBar - turningBar` (negative = early) and signed
  confirmation lead `confirmationBar - signalBar` (positive = before confirmation).
- Every matched pair, complete sorted samples, histograms, exact rational mean,
  range and nearest-rank quartiles. Empty distributions are null, not zero.
- Upper median using the native aggregate-lag convention, separately named
  because it differs from the nearest-rank median for some even sample sizes.
  Per-regime confirmation-lead statistics are independent diagnostic values,
  not statistics emitted by the native producer.
- Alert/load and matched-sample/histogram deltas against 0.5.

The native evaluator exposes aggregate turning lag; it agrees with the exact
independent reconstruction. Native per-regime alert counts and overall eligible/
abstention counts also reconcile. Confirmation-lead distributions are derived
from independently verified first confirmation bars and hand references.

## Observed development sensitivity

The two inputs × nine thresholds produce 18 cells / 27 regime rows. All **453**
expected/observed comparisons and six zero-violation mechanical criteria pass.
The unchanged four-case reference admission also passes. The new grid makes 18
producer calls; the separate existing admission replays its four reference cases.

| Case / signal regime | Threshold | Alerts / scorable bars | Matched / unmatched alerts | Confirmation-lead samples (bars) |
| --- | --- | ---: | ---: | --- |
| Hand / calm | <= 0.8 | 1 / 1 | 1 / 0 | [3] |
| Hand / calm | > 0.8 | 0 / 1 | 0 / 0 | unavailable |
| Zigzag / calm | <= 0.1 | 18 / 18 | 6 / 12 | [3,3,3,4,5,5] |
| Zigzag / volatile | <= 0.1 | 18 / 18 | 6 / 12 | [3,3,3,4,4,5] |
| Zigzag / calm | > 0.1 through 0.9 | 3 / 18 | 3 / 0 | [3,3,4] |
| Zigzag / volatile | > 0.1 through 0.9 | 3 / 18 | 3 / 0 | [3,4,4] |
| Zigzag / either | > 0.9 | 0 / 18 | 0 / 0 | unavailable |

Intervals in the table refer only to the frozen grid's cells, not a continuously
evaluated threshold search. At 0.1 versus 0.5, each zigzag regime gains 15 alarms
and three matched lead observations. Threshold raising cannot add an alert.

At low thresholds calm turning lags are `[-1,-1,0,0,0,1]`; volatile lags are
`[-1,0,0,0,1,1]`. At 0.5 through 0.9 they are `[0,0,0]` in each regime. This
is a conditional composition change in an outcome-authored fixture, not a
causal warning-timing improvement. Calm low-threshold confirmation leads have
nearest-rank median 3, native-style upper median 4 and exact mean 23/6 bars.

The alert at bar 53 has signal regime `calm`, matched turn 54 in `volatile`,
confirmed at 58. It stays in the calm lead distribution, with both regimes
inspectable. The last native label turns at 66 and confirms at 70, but its full
declared target window ends at 72 beyond the last observed bar 71. At low
thresholds three matched alerts use that label, at higher thresholds one. These
counts are explicit; the original labels and the separate split audit are not
changed to hide or reinterpret this reference boundary.

## Reproduction and evidence

Use repository-locked Python dependencies. From repo root:

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine python -m unittest discover \
  -s platform/evaluation/tests -p test_gfm54_threshold_diagnostic.py
PYTHONPATH=platform/evaluation:platform/services/quant-engine python \
  platform/evaluation/gfm54_threshold_diagnostic.py --verify \
  platform/evaluation/results/gfm54-alarm-threshold-development/output.json
PYTHONPATH=platform/services/quant-engine python -m unittest discover \
  -s platform/services/quant-engine/tests -p test_reversal_detector.py
```

The new 12 methods and original seven run through the counted
`platform/ci/run.py:run_python_suite`. Tests cover exact threshold ties, both
denominators, hand-reconciled distributions, unmatched/cross-regime/censored
labels, null and no-alarm controls, frozen scores and partitions, monotone sets,
immutable inputs, preregistration mutation refusal, and injected count/lead
errors that must make the diagnostic fail. No existing test is weakened.

The retained output includes complete requests/producer responses, independent
labels/pairs/regime distributions, baseline deltas and expected/observed checks.
Actual UTC execution times, Python/OS, source SHA/dirty state and checker digest
are separate from reproducible numerical results. Evidence/source checksums
are retained. Original receipts, reference admission and #880's attempt remain
separately identifiable; there is no new shared registry or mutable result store.

## Remaining acceptance gates

This development check is not admitted empirical GF-M54 evidence. Full GF-M54
remains `not_run`; no threshold is nominated, no calibration/utility claim is
made and uncertainty is not estimated from these constructed overlapping rows.
No new P&L comparison is presented from the native raw return fields.

An owner must provide a reviewed alarm/matching/availability policy, permitted
independent point-in-time population and a separately preregistered evaluation
before a useful threshold can be judged. Trained/calibrated predictions,
reviewed versioned contracts, authorized durable snapshots/runs/artifacts/shared
admission, genuine product availability and realistic execution assessment also
remain. No API, shared schema, UI, CI/protection or live-execution changes are
included. Leave #166 open.
