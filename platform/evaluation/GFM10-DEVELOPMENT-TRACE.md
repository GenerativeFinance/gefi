# GF-M10 paired development attribution and reviewer workload

Refs #123. The registered #617 experiment remains **failed**. Its final held-out
AP, interval, selected profile, seeds123/12301 and report bytes are preserved.
This is a separately registered development-only diagnostic of the same rule,
not a replacement experiment, feature selection or new holdout score.

The fixed population, independent hand scores/ranks, cutoffs, amount baseline,
budgets and zero-error criteria were committed at `2da8b998` before execution.
Fifteen authored synthetic panels:13 computed, each with the same four target
payments, and two expected input refusals. Panels are paired interventions on
one small constructed graph, **not52 independent observations**. There is no
real customer, transaction, fraud adjudication or investigator review.

## Existing rule and exact mechanical attribution

Use #617's unchanged `device-and-links` weights3/2/1/2/0 and thresholds
2/1/5/3/1000000 for shared device/account, fan-out/in and component size.
Primary confidence0, replay reject and no device cap remain unchanged. Evidence
is bounded to four targets and two hops. No producer module is edited.

The base panel contains a legitimate household H, synthetic mule M, unseen
synthetic bust-out B and unseen legitimate C. Hand expectations:

- H: two other accounts share a device (+3); one account link (+2); score5.
- M: two co-users (+3), five distinct historical payees (+1); score4.
- B and C have no admitted history, so use the producer's unseen defaults,
  score0 and `new` history. These are not observed zero-feature records.
- Current payment amounts H100/M200/B10000/C50 EUR cents. Graph order H,M,B,C;
  amount order B,M,H,C. Labels are authored for the fixture only.

An independent plain-set adjacency/BFS oracle computes pre-cutoff features,
integer point contributions and supporting source-edge IDs. Every target lists
actual rule reasons, evidence subgraph, feature origin and deltas from base.
Each intervention records changed edges/labels, feature values and point changes.
This attributes **mechanical rule behavior**, never a causal reason for fraud.

Panels move a device link to exactly/after the decision, move all history to an
older date, change current and historical amounts, collapse distinct payees,
remove a household link, separate device identities, inject a known identity
bridge before/at/after the decision and delay a label to evaluation end.

Current and historical amounts must be distinguished. Current amount can change
amount-baseline ranking and fraud-value denominators without changing payer
points. Historical outflow can change while fan-out cardinality stays fixed.
Old history is still admitted: this rule has no recency decay or rolling window.
None of these observations establishes that an amount/recency-aware candidate
would improve on independent data.

## Timing, identity and availability

Every target is scored before all edges with the same timestamp are added.
Exact-cutoff and later edges cannot enter its score/reason/subgraph. Labels
become available only strictly before evaluation end. Unknown labels remain
explicit: total review workload can exceed labelled TP+FP.

The explicit TRAIN identity component is a **structural development probe**,
not a newly scored holdout. A shared device bridge admitted before the target
joins H to TRAIN with a source path. A bridge at/after the target is excluded at
that decision, but the later-cutoff probe can become connected. A claim of
permanent disconnection would be false. This check does not authenticate entity
identity or establish deployment privacy. Current panels have confidence1 and
no replay/device-cap exclusions; the structural checker does not apply those
filters outside this bounded profile.

The canonical edge schema has `at` only, **no separate observation/availability
time**. The frozen `availableAt` example is rejected with `INPUT_FIELDS` at
`edges`. An event backdated to08:59 but first observed09:01 cannot be represented
as such by this model-local kernel. S01/S02 must enforce trusted snapshot-record
availability before projecting edges, or adopt the smallest versioned edge
contract with event and availability timestamps. Event-time filtering alone is
not full real-world information-cutoff validation. A foreign-tenant edge is
separately rejected before scoring; that does not test service authentication.

## Reviewer workload and baseline

Fixed budgets1/2/3/4 are reported for graph and amount order. An independent exact
ledger reconciles TP, FP review volume, unlabelled alerts, precision/recall and
fraud-value capture in EUR minor units. Amount baseline ranking is descending
amount with timestamp/id tie-breaks, without labels in selection. Score ties
and unseen history remain inspectable; no calibrated risk or automatic
escalation/denial is emitted.

The original #617 AP comparison is read from its immutable reports, with its
own contract translation and producer source pins checked. It is not recomputed.
Original unit tests separately exercise bounded development fixtures, not the
full registered training/holdout stages. The new conformance contract reuses the
existing #73 criteria/metrics/outcomes/states shape. A passed mechanical trace
cannot change the original failed primary result.

## Candidate and remaining evaluation decision

No new feature is promoted and no fresh holdout is opened. These small authored
panels can identify sensitivity and missing information, not justify a predictive
upgrade. Any availability/recency/transaction-amount-aware candidate first needs
an independent registered method, permitted dated labels/data, disconnected
identity/source components and time windows, baseline/selection procedure,
review-capacity and calibration thresholds, and a genuinely isolated holdout
before scoring. The original final holdout is never reused for selection.

## Replay and focused checks

Supported Python3.12.14 and the existing `ci/requirements.lock`. From platform/:

```sh
PYTHONPATH=evaluation:services/quant-engine python -m fraud_graph_development_trace --out /tmp/fraud-graph-dev-new.json
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_fraud_graph_development_trace.py -v
PYTHONPATH=services/quant-engine python -m unittest discover -s services/quant-engine/tests -p 'test_fraud_graph*.py' -v
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_gfm10_fraud_graph_experiment.py -v
PYTHONPATH=evaluation:services/quant-engine python -m record_fraud_graph_development_trace --out /tmp/fraud-graph-dev-record-new
```

The recorder requires clean committed source after registration and a new
output directory. It retains full observations, source/configuration/edge IDs,
source-file pins, exact counted-worker commands/logs and runtime. A failed or
empty/skipped suite cannot qualify. Existing `test_*.py` selection collects the
new test without shared CI edits. Peak RSS, cost, serving p95 and investigator
time are unmeasured. Earlier batch latency is not relabeled as per-transaction.

## Original issue criteria and owner gates

| Criterion | Supplied by this slice | Remaining |
|---|---|---|
| Versioned schema/units/missing policy | Existing producer/profile pins; exact reason/default/timing/amount semantics | Approved full declaration, event/availability binding and calibrated risk/review policy |
| Authorized model/config/snapshot/provenance | Frozen authored inputs and complete source/edge/result identity | Trusted source rights/snapshot/model/run/artifact admission and real entity confidence |
| Distinct GF-M10 validation | Independent paired mechanics, time/identity/referral probes; failed AP preserved | Permitted delayed adjudications, independent future holdout, new/established empirical comparison, calibration |
| Shared per-attempt evidence | Existing criterion/metric/state shape and append-only diagnostics | Durable shared attempt/retry/result integration |
| Counted PR/broader CI | Existing canonical focused collector | Hosted checks and any justified registered broader experiment |
| Shared product view | Inspectable reasons/source-edge changes and unlabelled workload | S03 authorized workspace, real unavailable/uncalibrated states and recovery |

Keep #123 open. No FZKML, shared API/CI/UI change, real-data fraud finding,
calibrated risk, automatic escalation or model performance improvement is claimed.


## Actual executed outcome

Qualifying implementation `d1820673c207b4b050499e1a0a456c20ce104f07`, preregistration
`2da8b9983ea6a8e879de3944a3ccb8a6dc69bc73`. Local Python **3.12.14** on macOS;
exact runtime and commands are in the receipt. The canonical worker collected
and passed **56 distinct tests**, zero failures/skips:14 new,11 graph,11 curves,
11 graph-latency/isolation and9 original-study tests. Repeated runs are not
added to that total.

All **15/15** expected panel outcomes matched:13 computed panels ×4 targets
(52 paired target readbacks), plus two exact typed refusals. All five declared
zero-error conformance criteria passed, with no source-edge cutoff leaks,
feature/point discrepancy or budget-ledger mismatch. The full deterministic
report replayed exactly, and20 named source/input/test/collector/lock files were
verified against hashes and recorded Git source.

Base-panel reviewer workload (two labelled positive/fraud examples, two labelled
negative/legitimate examples, all synthetic):

| Review budget | Graph TP /FP /unknown | Amount TP /FP /unknown | Graph labelled-fraud value capture | Amount capture |
|---|---|---|---|---|
| 1 | 0 /1 /0 | 1 /0 /0 | 0 | 50/51 |
| 2 | 1 /1 /0 | 2 /0 /0 | 1/51 | 1 |
| 3 | 2 /1 /0 | 2 /1 /0 | 1 | 1 |
| 4 | 2 /2 /0 | 2 /2 /0 | 1 | 1 |

At budget1 the unmodified graph rule reviews the legitimate household first.
Removing its account link or separating its devices moves the mule example to
the first position (TP1/FP0). Moving H3's device edge to exactly09:00 or09:00:01
removes the same3 shared-device points, leaving H score2. Moving all old history
to January leaves the graph ranking unchanged: no recency feature was implied.

Changing B's current amount10000→1 leaves graph ranks/alerts unchanged. At budget2,
graph labelled-fraud value capture changes1/51→200/201 **only because the value
denominator changed**; this is not a model improvement. Increasing M's five
historical amounts100→10000 changes outflow500→50000, not its4 rule points.
Changing five distinct payees to one preserves five payments/outflow500 but
removes the one fan-out point. These are attributable arithmetic/rule effects,
not empirical explanations of why fraud occurs.

The admitted TRAIN bridge produces the explicit path TRAIN→HD→H. Cutoff-equal
and one-second-future bridges are excluded at09:00 but are connected under the
later09:30 probe. B and C remain genuine unseen-default branches before their
payments; this verifies code behavior, not a new-versus-established population
performance result. The panel's ordinary slice-one temporal component-leakage
field can mark H/M's own pre-split history as reused; it is not the external
TRAIN separation probe and is not represented as a new disjoint holdout.

With B's label delayed to exactly evaluationEnd, budget3 has3 reviews but only
TP1/FP1 plus one unlabelled review. Labelled-fraud value capture becomes1 on the
observed label subset; it does not clear or adjudicate the unlabelled payment.
The future `availableAt` input remains rejected because event time is the only
supported edge timestamp; the source-availability owner gate remains explicit.

| Artifact under `results/gfm10-development-trace/attempt-1/` | SHA-256 of file bytes |
|---|---|
| `result.json` | `0ff742f08a8508fd7600bc3bb70c8b339515ad9776f10a6765783222077e80fb` |
| `receipt.json` | `9173d27187520d97028500b93809c3eca588dfa5c70e27d21cdbf214dc07edb3` |

The receipt's canonical compact-JSON result digest is separate from pretty-
printed file-byte hashes. Original development/final report byte hashes remain
`9dd433c71166871dce5908e9c69f804c7e1faaa05ff362ef0c1bb0b179fbc0c6`
and `cc3471f885f248e164d58cc7a685ff4620d713f9e08e6148322a45a8e7125075`.
Final graph AP stays0.07916042871166547, amount AP0.42182701938902745; registered
primary difference−0.3587918810607768, interval[−0.42410784494362824,
−0.27812767904090424], status **failed**. No original threshold, seed, criterion,
producer, observation or final output was rewritten.
