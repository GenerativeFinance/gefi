# GF-M54 purged event replay — Refs #166

The registered **synthetic mechanics** study passed all six criteria and **43,987/43,987** expected/observed comparisons. Its supplied warning rules nevertheless have poor precision/calibration and negative cost-adjusted outcomes on these authored panels. A mechanics pass is not a predictive-performance pass. Full catalogue GF-M54 remains `not_run`; the new study is `not_admitted`.

## Immutable identity and coordination

- Verified origin: `https://github.com/GenerativeFinance/gefi.git` (fetch/push).
- Refreshed base: `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`.
- Isolated branch: `codex/s03/166-purged-event-replay`.
- Registration commit `d677606e` contains the complete population, baselines, splits, costs, metrics and thresholds; it was pushed before scoring.
- Scored source: `9d1a71984de67b16184ae8afb463264abb9d26bb`.
- Protocol SHA-256: `0cac16e3028c549eb7791aae7a70c379d758024c616b0044ebed675df453d5ac`.
- Fixture SHA-256: `cc7b0f4fa96c5e2b70f7b1c36d4a6e3fe53ffcb7ef9e6b5c673cda4834310248`.
- Attempt SHA-256: `d0ece3b0bf9ca2dedbddf6157b30749deec8636bfd03c521687b9abeefc7e244`.
- Accepted #389 `reversal-detector-1.0.0` and its five-file source closure are pinned and unchanged. No numerical producer edits.
- Separate #411 reference admission, adapter, plans, four frozen cases and all old receipts remain unchanged. The existing profile actually reran and passed under Python 3.12; its full report is retained in the new attempt.
- #744 documentation/UI head `2163e32abc2c91ba8675a206084c6695d341bfb3` was inspected; its five paths are untouched. This replay does not implement the trained model described in that research proposal.
- Claims: #166 comment 7503271401; #57 comment 7503275146. Reference-owner coordination: #411 comments 7503273282 and 7503489282.

## Population, clocks and separation

Four public-authored seeded panels (`oscillation`, `persistence`, `liquidity-shock`, `whipsaw`), 160 integer-cent-derived prices each. Seeds 54001–54004 describe the authored generator, not historical data or trained model provenance. Exact frozen fixture bytes are authoritative. Calm/stressed 40-bar blocks are supplied scenario labels, not an estimated market regime.

Two expanding origins: train `[0,64)` / test `[64,96)`, then train `[0,112)` / test `[112,148)`. Later training may contain earlier completed test observations, as in a chronological deployment; no warning rule or threshold is refit. Test intervals and their full target windows are disjoint. All held-out labels and delayed trade exits have complete observed horizons.

Event definition: strict prior-three-bar extremum, 1.5% opposing close within six bars with no earlier invalidation. Record both turning bar and first confirmation bar. A label is unavailable before confirmation. The exact-rational auditor independently traces extrema, invalidations and first confirmations. Separate hand fixtures fix top 5/confirmation 9 and bottom 10/confirmation 13 under the original 3% example.

For each fold, independently enumerate closed target windows `[t−3,t+6]`; even touching a test window purges the training bar. Nine training bars per panel/origin are removed: **72 training instances** across eight replays, not 72 unique bars across the dataset. No retained training/holdout target intersection remains. Retained training targets end before the first held-out target begins, and all training prices are received before fitting the unconditional base rate. Declared post-test embargo is two bars; training lies before test. The full raw overlap plant and kept/removed lists are retained.

The feature projector admits only each four-bar-lookback window's source ID, original bar, source bar, receipt bar, price and fixture URI. Both source and receipt must be available at the decision. All nested `futureOnly` values, confirmation hints and hashes of those future fields stay outside features. The complete raw manifest is retained separately. One two-bar-delayed source per panel causes eight held-out abstentions; 264/272 candidate decisions remain: 88 calm, 176 stressed. No forward fill.

At bar 83, the deliberate source shift substitutes bar 84's value and provenance with a fresh valid content hash. It is refused as `shifted_source`. Naive shifted return `.00919855171739` differs from safe `.0120364027791`. Future-only metadata and all later prices can be replaced without changing earlier projections or deterministic warning scores. Content hashes establish identity, not vendor authenticity or permission; maliciously backdated real feeds still require trusted source admission.

The accepted kernel receives the full path **only for retrospective label/outcome scoring**, plus separately generated causal scores (null on unavailable decisions). It is not a source-admission service or a trained predictor. No label, future-only field or held-out outcome enters either warning rule.

## Frozen warning rules and metric definitions

Primary `slowdown`: contemporaneous lookback direction, fixed .005 return floor and .001/.01 momentum-deceleration thresholds giving supplied scores .15/.65/.8. Baseline `simpleExtreme`: absolute lookback return .01 gives .65, otherwise .15. Both use only four price features. `noSignal` supplies zero scores. These numbers are **uncalibrated scores**, not validated predictive probabilities. The kernel's unconditional training-base-rate Brier comparator uses completed, purged training labels. No predictive model was fitted or selected.

Operating threshold .6 was frozen; descriptive PR points at .2/.6/.8 are retained without selecting a winner. Event precision counts matched warnings; several warnings may match the same nearest same-direction turning point within one bar. Recall and missed counts use unique direction/turning-bar labels. Calibration instead uses the **exact-bar direction target**, so an early warning may match an event while receiving target zero for Brier. Five fixed bins, mean score/frequency and per-panel/fold ECE are retained. Reported aggregate ECE is the scored-count-weighted mean of those within-panel/fold ECE values, not a newly pooled calibration fit. Empirical uncertainty and generalization are unmeasured.

Warning lag = signal minus turning bar (negative early, positive late). Confirmation-warning lead = confirmation minus signal; warning before confirmation does not imply warning before the turning point. Complete distributions and every missed event ID are retained by regime.

## Observed primary results

| Regime | Scored | Warnings | Matched warnings | Precision | Recall | Missed / reversals | Brier | Weighted ECE | Median turn lag | Median confirmation lead |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Calm | 88 | 19 | 3 | .157895 | .500000 | 3 / 6 | .155114 | .210227 | 0 bars | 4 bars |
| Stressed | 176 | 67 | 27 | .402985 | .894737 | 2 / 19 | .236847 | .278977 | +1 bar | 2 bars |
| All | 264 | 86 | 30 | .348837 | .800000 | 5 / 25 | .209602 | .248106 | +1 bar | 2 bars |

Simple-extreme baseline: overall precision `.293532`, recall `.92`, two missed reversals, Brier `.306212`; calm precision `.2`, recall `.833333`, one missed; stressed precision `.324503`, recall `.947368`, one missed. It emits 201 warnings. No-signal misses all 25 events, has undefined precision and recall zero, but lower exact-bar Brier `.094697`. The training-base-rate comparator's scored-count-weighted Brier is `.0844378590060`. A higher warning score is not established calibrated confidence.

Costs: one-bar entry delay, six-bar holding window, .001 per side initially, .003 per side under cost stress. The numbers below are **sums of independent per-alert unit-notional outcomes**, including overlapping alerts. They are not a capital-constrained portfolio return, compounding, or executable market P&L. No market liquidity, impact, borrow, funding or observed fill evidence is inferred.

| Rule / regime | Gross sum | Base cost | Base net | Stressed-cost net |
|---|---:|---:|---:|---:|
| Slowdown / calm | .027771091 | .038 | −.010228909 | −.086228909 |
| Slowdown / stressed | −.687846468 | .134 | −.821846468 | −1.089846468 |
| Slowdown / all | −.660075377 | .172 | −.832075377 | −1.176075377 |
| Simple-extreme / all | −1.722849939 | .402 | −2.124849939 | −2.928849939 |
| No-signal | 0 | 0 | 0 | 0 |

These losses, false warnings, misses and weak calibration are preserved. No performance threshold was invented after observing them; the preregistered pass criteria are six mechanical error counts, each exactly zero.

## Actual commands and checks

Scored once from clean committed `9d1a7198`, Python **3.12.16**/macOS, **1.1884s**, 48 kernel calls over eight panel/origin replays; no network/GPU. Complete requests, outputs, source projections, hashes and all 43,987 expected/observed comparisons are in `platform/evaluation/results/gfm54-purged-replay/attempt-1.json`. All criteria passed. The recorder refuses an existing attempt or dirty source.

From repository root, with Python 3.12 and full Git history:

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests python platform/evaluation/gfm54_purged_replay.py /tmp/gfm54-new-attempt.json
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest discover -s platform/evaluation/tests -p 'test_gfm54_purged_replay.py' -v
```

First command uses a **new path**; it does not replace the retained attempt. Source revision/environment/wall time vary on a reproduction. Fixed fixture/protocol/source pins are enforced. Full source identity for the original execution is the scored revision above; later retention tests and this handoff do not constitute another scoring attempt.

Focused tests via the normal `platform/ci/run.py:run_python_suite` entry: **11/11 new replay/retention methods**, **7/7 unchanged producer methods**, zero skipped under Python 3.12. The retained test binds exact attempt bytes and request/feature digests, source revision and purged population. Separate existing shared-study tests run with `node --import tsx --test ../../ci/tests/registered-studies.test.mts` from `platform/apps/api`; discovery must preserve protocol-bound `passed` / `not_admitted`, not promote this to an admitted `ExperimentResult`.

### Preserved runtime-specific reference failure

Python 3.11.16 passes all initial ten new audit methods and six of seven original producer methods; the old strict archive replay fails three float observations: training-base-rate Brier `.13894139886578452` vs `.1389413988657845`, Brier `.010000000000000007` vs `.010000000000000002`, and calibration-bin mean `.10000000000000005` vs `.1`. Original archive records Python 3.13.18/Linux. Python 3.12.16 matches all four complete archived cases and passes all seven original methods. Complete 3.11 actual/archived outputs and differences are retained in `reference-python311.json`; producer bytes match the clean starting base. No archive, adapter, numerical tolerance or test assertion was relaxed to conceal the difference. The new registered replay uses the existing Python 3.12 CI runtime.

## Acceptance disposition

Delivered: collected purged chronological event replay, independent label/confirmation/feature/purge/metric references, future-only and shifted-source controls, source-receipt abstention/recovery, immutable reproducible inputs/outputs, calibration/precision-recall/lead-time/misses by regime and explicit per-alert costs. The original reference-admission owner's work is preserved and actually exercised.

Still required for #166: permitted point-in-time market feeds/corporate actions and trusted source availability; a separately registered trained/calibrated predictive method and genuine empirical evaluation; reviewed versioned model contracts, authorized durable execution/snapshot/receipt and shared per-attempt result admission; shared product availability/failure presentation; realistic execution/capital/borrow/funding/liquidity assessment and independent review. Neither the negative paper findings nor a numerical pass establish real-market predictive accuracy. Keep #166 open; **Refs #166**.

## Evidence packet (S15-T06)

GF-M54's purged label-feature separation is mapped to its collected tests: `purge-errors` 0/1,040, `label-reference-errors` 0/3,036, `feature-provenance-errors` 0/9,364 and `future-control-errors` 0/22,418. The packet carries `reference-python311.json` forward as **failed** with its three differences and refuses it if relabelled. The full GF-M54 experiment stays `not_run`, and a successor version would need owner approval. The packet, the blockers and their decision owners are in `platform/evaluation/GFM51-53-54-EVIDENCE-PACKET.md`. **Refs #166**.
