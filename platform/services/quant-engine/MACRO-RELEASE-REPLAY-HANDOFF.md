# GF-M55 release-calendar replay — Refs #167

This is a registered, public-authored **synthetic numerical** study, not historical predictive validation. Its retained outcome is **failed**, with 2,068/2,069 mechanical observations matching. Full catalogue GF-M55 remains `not_run`; this study is `not_admitted`. No trading execution, new model, shared registry, API, UI or CI change is included.

## Identity and ownership

- Refreshed base: `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`.
- Branch: `codex/s03/167-release-calendar-replay`; remote checked as `https://github.com/GenerativeFinance/gefi.git`.
- Protocol and complete population committed and pushed before scoring: `e72012e0f871383c4c88a430520a8f3cbea198e3`.
- Scored source: `44d3a7371ad999cbfd231fdca0746cf433418d3b`.
- Protocol SHA-256: `da20923c19de6cb4060f9af9b171b36923f964d0b1f9b8c687c0ba5f4b15c856`.
- Fixture SHA-256: `6cd4019b5c223ad1de0432f99f290debbeb6f59238950b516d6390810411b994`.
- Retained attempt SHA-256: `1226ef8e46cfd09bfb5acc0c6fe411f10c0c1bc67881ecb72e905c710b5f172d`.
- Unchanged accepted producer: #389 `macro-signal-1.0.0`, source closure pinned in the protocol and checked before scoring.
- Separate #411 reference-admission claim, plan, adapter and old receipts are untouched. Its original `macro-signal-2026-12-04` three-case profile was actually rerun and passed; the complete result is embedded in the attempt. #733 is independent GF-M01 forecast work.
- S03 claims on #167/#57: comments 7502089190/7502090696; reference-owner coordination on #411: 7502092590.

## Fixed method

18 events, four series, four assets, 36 first releases, 36 revisions and 36 pre-release consensus snapshots. Three six-event chronological folds cover authored expansion, inflation-stress and reversal regimes in Jan–Sep 2028. Mappings, population, baselines, fee and thresholds were frozen before scoring; no fitting, threshold selection, candidate search or data download occurred. These authored outcome labels are not a statistical holdout supporting generalization.

Each signal is at 12:00 UTC on the 12th/24th, with a fixed two-calendar-day implementation lag and eight-calendar-day return window. Publication **and receipt** must precede the cutoff. A period is excluded until its true first print is received. Consensus must have been available strictly before that print. Latest available revisions remain source metadata; they never replace first-release surprise. Every used first/latest/consensus record includes ID, value, UTC clocks, fixture URI and independently verified content hash. Every projected request can be reconstructed and checked against its digest. Fixture hashes establish identity, not agency authenticity.

The accepted kernel is date-only. Each event gets an independent timestamp-filtered call with actual publication dates. Replaying a full later catalogue through the kernel's date cutoff is unsafe: the planted naive control exposes **10 unavailable source references**. Same-day ambiguous vintages/consensus are refused rather than assigned fictional publication dates. Delayed May employment receipt, April inflation revision receipt and June output publication are present. Future-value and forward-label canaries leave features/positions unchanged.

Persistent target accounting is evaluation-only: zero initial targets per fold, target-to-target turnover, 10bps per unit turnover, and one terminal unwind at each fold's final return-end. No compounding, between-window returns, drift rebalancing, borrow, funding, actual fills, holiday-calendar execution or market impact is inferred. Theme components are gross; costs are separately deducted. A hand reference independently fixes the first event: gross .0073125, turnover .5625, fee .0005625, net .00675.

## Observed results

Fractions below are additive P&L divided by fixed initial paper capital, not annualized returns. Turnover is target notional divided by that capital.

| Method | Gross | Costs | Net | Turnover | Maximum gross |
|---|---:|---:|---:|---:|---:|
| Model | .0282657209952 | .00814450352794 | .0201212174673 | 8.14450352794 | 1 (floating residual 2e-16) |
| Unchanged exposure | .0255 | .006 | .0195 | 6 | 1 |
| Simple surprise, native | .1025 | .018 | .0845 | 18 | 3 |
| Simple surprise, matched | .0341666666667 | .006 | .0281666666667 | 6 | 1 |
| Idle | 0 | 0 | 0 | 0 | 0 |

The native simple-surprise baseline is uncapped in the accepted kernel. Its larger P&L is not an equal-risk comparison. The matched baseline is explicitly an evaluation-only proportional gross cap.

Model observed mean rank IC: **.125073150108** over 18 events; independent exact-rational mean IC: **.132732304962**. Simple baseline mean IC: **.103207293872**, 16 nonconstant events. Constant unchanged/idle ranks have undefined IC (`null`), not zero. Observed model/simple rank agreement is **.95** over 16 events; exact-reference/simple agreement is **.946116549211**. The attempt's `rankAgreementWithSimple` uses exact reference positions; `rank-diagnostic.json` explicitly distinguishes it from observed float ranks without rescoring or replacing the attempt.

Gross theme attribution: growth **.0125875177361**, inflation **.0281494644590**, policy **−.0124712611999**. Sum minus .00814450352794 costs reconciles to net .0201212174673. Model fold nets are **.0106766698473**, **.0199158404687**, **−.0104712928488**; the reversal regime loses money in this paper population.

### Retained numerical failure

Five criteria pass: availability, provenance, ledger, canaries and timing/immutability. `signal-errors` fails once at `2028-07-12.informationCoefficient`:

- Exact rates and equity positions both equal `9/80` (.1125).
- Accepted float kernel produces `.11250000000000027` versus `.11250000000000013`.
- Its exact-float ranking splits the tie: IC **.5999999999999999**, independent tied-rank reference **.7378647873726218**, difference **.13786478737262198** against frozen **1e-10** tolerance.

No tolerance, fixture, producer or old receipt was changed to pass this criterion. A post-observation regression requires the retained failure and its exact source identity. An accepted producer version/tie policy is required before correcting production semantics; preserve this attempt even if a later reviewed version resolves it.

## Reproduction and actual checks

Use Python 3.11 (actual execution 3.11.16); no network is used by the study. From repository root:

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest discover -s platform/evaluation/tests -p 'test_gfm55_release_replay.py' -v
```

**11/11 passed, zero skipped** via the normal `platform/ci/run.py:run_python_suite` entry as well. These assert mechanics and retained negative outcomes, not a passing research criterion. Unchanged producer's `test_macro_signal.py`: **6/6 passed, zero skipped** via the same entry. Shared `node --import tsx --test ../../ci/tests/registered-studies.test.mts` from `platform/apps/api`: **5/5 passed, zero skipped**. Actual discovery binds the protocol bytes to `attempt-1.json`, keeps outcome `failed`, catalogue `GF-M55`, admission `not_admitted`. Frozen pnpm installation did not change the lockfile.

Original scoring command (run once at clean committed `44d3a737`, exit **1**, complete attempt retained):

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests python platform/evaluation/gfm55_release_replay.py platform/evaluation/results/gfm55-release-replay/attempt-1.json
```

To independently reproduce, check out scored revision in another isolated worktree and use a new `/tmp` output path. The recorder refuses an existing file or dirty source. It prints the failed outcome and exits 1; this is expected, not an unavailable test. Frozen input/protocol/source pins are enforced. Do not overwrite retained attempts or rerun to seek a passing result.

The later descriptive diagnostic uses only retained bytes and no producer execution:

```sh
python platform/evaluation/gfm55_release_replay.py --diagnose platform/evaluation/results/gfm55-release-replay/attempt-1.json
```

It reproduces `rank-diagnostic.json` exactly. The retained regression checks that equality and source-attempt SHA. Initial hosted Python 3.12 execution exposed its changed built-in `sum(float)` rounding versus the recorded Python 3.11 diagnostic; the diagnostic now explicitly performs the original left-to-right binary64 addition. No test expectation, research threshold or retained artifact was changed.

## Acceptance disposition and next gates

Delivered: fixed-calendar chronological replay, first/revision/receipt provenance reconstruction, future-information refusals, explicit timing, independent rational references, unchanged and surprise comparators, costs/turnover/exposure/theme reporting, retained negative result and normal CI-discoverable tests. Source/fixture/protocol/environment and per-event observed/expected outputs are retained.

Still required for #167: reviewed tie semantics in a separately versioned producer; model-specific runtime-validated declaration/schema and authorized durable execution; admitted shared per-attempt result envelopes over scoped dataset snapshots; shared UI availability/failure presentation; permitted historical vintage/consensus/market inputs and preregistered empirical evaluation with uncertainty and trading frictions. The retained paper report is not a shared admitted `ExperimentResult`. #411's numerical conformance is not empirical predictive validation. Keep #167 open and use **Refs #167**.
