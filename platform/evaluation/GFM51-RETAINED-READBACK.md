# GF-M51 retained decision and evidence readback — Refs #163

This finishes the retained-record validation slice of existing PR #803, whose
original head was `b7dc3a41bf48d6a7e9209ce452fb89810b71cf90`. Work started from
main `6625746095e8f4ce96f0085d9c2d002ed41f4d4f` on isolated
`codex/s03/163-retained-decision-readback`. Origin fetch/push were both verified
as `https://github.com/GenerativeFinance/gefi.git`. The original commits and
protocol/development/final bytes are preserved. **No final population was
regenerated, no final holdout was rescored, and no new experiment was registered.**

## Retained scientific result

| Record | Training nomination | Primary net Sharpe difference | 95% market-bootstrap interval | Decision |
| --- | --- | ---: | --- | --- |
| Development attempt 1, seed 5101 | Channel breakout, 55 bars | 0.0771501889682303 | −0.08840019656260034 to 0.22947036819202332 | inconclusive |
| Final attempt 1, seed 51 | Time-series momentum, 250 bars | 0.057642915458113925 | −0.16637651784937882 to 0.29085863921150834 | inconclusive |

These are authored synthetic futures, not historical or live-market outcomes.
The final trend-world record says 36/80 markets beat buy-and-hold; median net
return −0.09721393770784487 versus −0.10510751840096193 for buy-and-hold;
median maximum drawdown 0.4341690699895 and mean turnover 39.275. The null control
is −0.1237829998926209, interval −0.2975229134616447 to 0.06888746211570673.
All are read from the archive, not recomputed. A positive point estimate is not
a passed criterion. The eight criterion decisions are seven invariant passes
and an inconclusive primary. The original threshold `gte 5e-324` (smallest
positive IEEE double) is preserved, including its original boundary behavior.
No tolerance, policy or result is changed.

## Trace from protocol to reader

1. Registration commit `de0b5172cc8118a05cde4755f5dd18f35ec6c3d8` precedes both
   reported source revisions. A local full-history read verified registration
   ancestry, identical protocol blobs, nine pinned current/original source or
   artifact blobs, the recorded producer digest and both source-tree digests.
   The source-tree calculation uses the original runner's working directory and
   paths. The runner's disclosed pre-score fix remains intact.
2. Each original seven-row training grid has 40 markets per candidate. The
   validator independently applies maximum mean training net Sharpe with the
   registered candidate-order tie rule. The nomination equals both archived
   `selection.chosen` and `holdout.parameters`. It never reads holdout returns
   to choose a rule or window.
3. The declared final population is TR-M000…039 (training, trend), HO-M000…079
   (holdout, trend) and NU-M000…079 (null holdout), each with 1,000 weekday bars
   from 2016-01-04 and 15 rolls. IDs are disjoint by declared construction.
   `retained-readback.json` lists every declared ID and archived dataset digest.
4. For final momentum/250, the first defined signal and exposure start index is
   250. Under the accepted convention, a signal at the close labels exposure
   over the next interval; lag is 1. The declared first scored interval is
   **(2016-12-19, 2016-12-20]**, the last **(2019-10-31, 2019-11-01]**:
   **749 intervals per market**. Development breakout/55 instead declares 944
   intervals, starting (2016-03-21, 2016-03-22]. Dates exclude weekends only;
   no exchange holiday calendar is claimed.
5. Net simple return is exposure × next roll-aware return minus absolute
   exposure change × **5/10,000 = 1/2,000**. The baseline uses the same scored
   intervals and pays its entry cost on the first. These are declared flat
   turnover costs; slippage, financing, margin, capacity and fills are unmeasured.
   The audit does not infer gross returns or realized cost cash from aggregate
   Sharpe/mean turnover. Original #386/#409 arithmetic/sensitivity remains intact.
6. Raw metric value, interval, denominator and unit must equal the embedded
   shared-contract projection. Criteria must equal the frozen protocol. An
   independent decision rule reproduces every criterion and overall
   `inconclusive`. Shared `discoverRegisteredStudies` independently verifies
   the embedded contract, and `experimentCoverage` retains that decision beside
   **not_admitted**, no admitted experiment and unavailable model activation.
7. The existing web `checkExperimentReceipt` is exercised through the normal API
   Vitest entry point. JSON round-trip preserves nomination, flat costs,
   `Number.MIN_VALUE`, interval, `wire.status` and `states.computation`. Source
   review of `ExperimentReceiptReader` confirms its heading renders
   `result.wire.status` and its computation field renders
   `result.states.computation`; both supplied values remain inconclusive.
   This is library integration/source review, **not browser-route acceptance**.

## Artifacts and refusal evidence

`fixtures/gfm51-retained-artifacts-v1.json` pins nine original files. Important
raw-byte digests:

| Artifact | SHA-256 |
| --- | --- |
| Protocol | `e211a4030183334c9aae7ddd0ab3393d967306d52b46dca0331f2bc5128c161e` |
| Development attempt 1 | `9bd0e86861bebff81f3c248b93af6481592d0a894c76130b830a584b4c680279` |
| Final attempt 1 | `21243cceb3db70c443bcb0d124bbf7c45dac4d61f33286588092d3c88ecd7258` |
| Derived retained-only readback | `da37b443060f25835f12a86845cdd0fb900580e048a1717abffe66029aa77a24` |

The original reports bind the **canonical JSON** protocol digest
`5a2227e87bce4f6657748eebba938ae4c333d1e7ec78ac80a3b729572ba43517`,
not its raw-byte digest; the two are deliberately distinguished.

Missing and altered copies of every pinned file are refused. Unknown additional
attempts are refused rather than silently reporting an old outcome. Semantic
mutations exercise protocol/version/seed/environment/population/grid/nominated
parameters, criteria, denominator, interval and promoted status. Missing final
discovery yields no outcome; development never substitutes for final. Changed
or truncated archive bytes are refused by `ManifestRepository.recordOutput`.
Missing receipt metadata, wrong attempt/version and promoted wire status are
refused by the actual reader.

The existing reader is a **metadata** reader. An inconclusive record with both
artifact references and receipts absent remains accepted as metadata-only;
the test records this behavior explicitly. It is not an artifact byte check or
historical admission. The pinned model-local audit supplies the missing-file
check for this study. No generic reader/admission rule is changed here.

The reader test's scope, IDs, receipt time and execution times are explicitly
synthetic transport fixtures. They are not historical attempt times, dataset
snapshot admissions, durable records, service authorization or activation.

## Actual checks and reproduction

CPython 3.12.16, Node 26.8.1, Vitest 4.1.12 locally. From repository root:

```sh
python platform/evaluation/gfm51_retained_readback.py --verify-git > /tmp/gfm51-retained-readback.json
cmp /tmp/gfm51-retained-readback.json platform/evaluation/results/gfm51-trend-following/retained-readback.json
PYTHONPATH=platform/evaluation:platform/services/quant-engine python -m unittest discover -s platform/evaluation/tests -p 'test_gfm51_retained_readback.py' -v
```

The full-history CLI ran successfully and its output was retained byte-for-byte.
Without `--verify-git`, shallow-checkout readback still checks all pinned bytes
and semantics but explicitly says `sourceHistory:not_checked_requires_full_git_history`.
It never claims to have executed a missing history check. PR CI needs no network
fetch and does not change its checkout policy.

Python suites ran via **`platform/ci/run.py`'s `run_python_suite`**:

| Pattern | Collected / passed / failed / skipped |
| --- | --- |
| `test_gfm51_retained_readback.py` | 11 / 11 / 0 / 0 |
| `test_gfm51_trend_experiment.py` (existing, development-only calls) | 13 / 13 / 0 / 0 |
| `test_trend_following.py` (unchanged core) | 7 / 7 / 0 / 0 |
| `test_directional_sensitivity.py` (unchanged; 3 trend, 2 reversion, 3 breakout) | 8 / 8 / 0 / 0 |

From `platform/apps/api`, `npm test -- src/model-results/trend-retained-reader.test.mjs`:
**6 collected, 6 passed, 0 failed, 0 skipped**. This invokes the package's normal
`vitest run` test script; hosted API collection includes the new `.test.mjs` file.
The tests use real shared schemas, manifest/receipt byte checks, discovery,
coverage and web reader functions, without a database or external action.

Initial local setup observations are not hidden: Node strip-only execution in
the web harness refused schema parameter-properties, so the integration test was
placed in the existing Vitest harness. Offline install lacked a tarball; online
frozen installation completed dependency linking but pnpm 11 reported ignored
build scripts. Its unsolicited workspace migration was reverted. No dependency,
lockfile, build approval or CI setting changed. Normal-entry tests above passed.

## Issue acceptance and remaining gates

| Original criterion | Evidence / remaining gate |
| --- | --- |
| Declared version, units, horizon, limitations | Existing producer/protocol retained; this slice traces exact nomination, windows and net costs. Full operational model-version acceptance remains separate. |
| Authorized runs and retained artifacts | Original source/environment/dataset digests and two attempts retained; no durable authorized run/snapshot admission claimed. |
| Meaningful collected GF-M51 checks | Original 13 experiment/core/sensitivity checks preserved plus new retained-readback/mutation tests. No new scored holdout. |
| Shared results, criteria, observations and uncertainty | Embedded shared projection and actual reader/discovery agree with inconclusive. Missing observed membership and bootstrap inputs remain explicit. |
| PR numerical validation versus statistical work | Only development controls and retained records run here; original final result and compute receipt unchanged. |
| UI availability and evidence links | Actual reader function tested and presentation source reviewed; no real activated model, authorized run or browser acceptance is claimed. |

**Keep #163 open.** The original archive does not retain per-market scored rows,
window receipts, bootstrap inputs/draws or absolute start/completion times.
Declared membership and window reconstruction cannot prove observed membership,
and aggregate metrics cannot independently reproduce the interval. Do not
manufacture those receipts, backdate historical execution, rerun the final
holdout for a better outcome or silently replace earlier attempts. S01/S02 need
a reviewed artifact/admission policy, current rights, population snapshot and
attempt/holdout ancestry before durable adoption. A prospective permitted-data
study would need its own pre-score protocol and exposure policy.

Broader model acceptance also needs permitted point-in-time investable histories,
reviewed adjustment/roll/borrow/financing/implementation-lag policies, realistic
cost/capacity uncertainty, regime/walk-forward validation and genuine project
activation/execution/product exposure. Synthetic aggregate evidence is not
historical predictive performance, execution readiness or profitability.
