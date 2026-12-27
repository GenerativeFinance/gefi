# S15-T07 handoff

This task's part of the [S15 session handoff](../2026-12-14-s15.md), in its own file so that parallel branches do not
conflict. The text is unchanged from the original branch.

| Task | Issue / acceptance item | Delivery state | Files | Tested SHA | Checks / evidence | PR | Remaining blocker (decision owner) | Next action |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S15-T07 | #164 GF-M52 and #170 GF-M58: reversion/pairs retained evidence around #912; pairs strict-gt interval outcome recomputed as inconclusive with break/recall/delayed-fill gates; blockers kept visible. New slice: #170 criterion 1, a model-version declaration for `pairs-trading-1.0.0` | Already on main (done): #912, `1f693c23`, #1015, #1021. New declaration slice: PR-ready (Refs #170). Both issues stay partial. Data, admission, run, envelope and UI items: blocked | `platform/services/quant-engine/declarations/pairs-trading-1.0.0.json`, `...-example.json`, `platform/services/quant-engine/tests/build_pairs_trading_declaration.py`, `platform/evaluation/tests/test_pairs_trading_declaration.py`, `platform/services/quant-engine/PAIRS-FINANCING-HANDOFF.md` (section), this file | `c81db0a6` (base `7ea8ec55`) | Focused: 8/8 passed. `--check`: exit 0. `python3 ci/run.py financial` from `platform/` on a clean checkout: exit 0. All 15 checks passed, including financial-python 1859/1859, financial-typescript 52/52 and model-declarations-tests 4/4. The new declaration verifies 11 pinned files with a complete closure. Its relation is `no_registered_experiment`, the same as the merged pairs-financing and reversion declarations, because no GF-M58 experiment is admitted | branch `work/gefi-2026-12-14/s15-t07-pairs-declaration` | Permitted data: repository owner (#85, #1256), with S07 for dated data. Empirical experiments and scheduled tier: S08, S09 and S02, with thresholds waiting on #1258. Runs and envelope: S06 (#82). UI: S12 and S13. Fill, borrow and recall policy: S01 and the model owner | Review and merge the PR. The owners above decide the blocked items |

## S15-T07: #164 GF-M52 Cross-Sectional Mean Reversion and #170 GF-M58 Pairs Trading

Base: `origin/main` at `7ea8ec5531817c3022e870ff180d952d09533ff6`. No open PR touches GF-M52 or GF-M58.

The brief's T07 items were already done on main before this session. They are recorded here, not redone:

- #912 (merged): the GF-M52 exact exposure check. It covers exact residual exposure after caps and borrow exclusion,
  null missing loadings and the sub-display residual. Files: `evaluation/gfm52_exposure_check.py`,
  `results/gfm52-exposure-check/` and `reversion-exposure-reader.test.mjs`.
- `1f693c23`: `test_cross_sectional_reversion_exit.py`. It pins four exit steps: delisting cash enters gross return,
  net exposure becomes -w(victim), surviving targets stay unchanged until the next rebalance, and the next rebalance's
  turnover comes from the reduced book.
- #1015 (merged): the `cross-sectional-reversion-1.0.0` declaration.
- #1021 (merged): `results/gfm58-frozen-pairs/attempt-1.contract.json`. It recomputes `inconclusive` from the strict
  `> 0` rule on the bootstrap interval [-0.0074, 0.0087]. The retention, break stop, 2-bar delayed fill and early
  recall gates pass.

What this branch adds. `pairs-trading-1.0.0` is the core GF-M58 producer, and it had no model-version declaration.
This branch adds one, with closed schemas, an observed example and a deterministic builder. The producer, retained
attempt, contract, protocol and receipts are unchanged. The pins equal the `pairs_trading.py` hash
(`0c3a98df…2b07`) that the #411 reference plan, the #918 unwind receipt and frozen-pairs attempt 1 already record.

Correction to the survey's expectation: the financial lane reports this declaration as `no_registered_experiment`,
not `admitted_version`. No GF-M58 experiment is admitted, and the sibling declarations report the same relation.

Restart commands:

```
git fetch origin && git worktree add <dir> origin/work/gefi-2026-12-14/s15-t07-pairs-declaration
cd <dir>/platform && PYTHONPATH=services/quant-engine:evaluation python3 -m unittest evaluation/tests/test_pairs_trading_declaration.py
python3 services/quant-engine/tests/build_pairs_trading_declaration.py --check
pnpm install --frozen-lockfile && rm -rf ci-results && python3 ci/run.py financial   # needs a clean checkout
```
