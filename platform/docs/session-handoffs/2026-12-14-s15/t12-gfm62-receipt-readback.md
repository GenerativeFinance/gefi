# S15-T12 handoff

This task's part of the [S15 session handoff](../2026-12-14-s15.md), in its own file so that parallel branches do not
conflict. The text is unchanged from the original branch.

| Task | Issue / acceptance item | Delivery state | Files | Tested SHA | Checks / evidence | PR | Remaining blocker (decision owner) | Next action |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S15-T12 | #174 GF-M62 FX triangular reference and receipt acceptance. Adds a read-only readback of the values recorded in both retained receipts (frozen study `fx-triangular-2026-12-04`, declaration scenarios `fx-declaration-2026-12-07`). Each is compared with an independent exact-rational recomputation covering reciprocal conversion and no synthesis, bid/ask orientation, bid and ask-before-fee quantity limits, stale legs (equal-to-max is fresh), net-after-cost bps, final amount and P&L, and unmarked partial residuals. The recorded synthetic passed checks are preserved unchanged. This is residual evidence and does not close a criterion | PR-ready (Refs only) | `evaluation/gfm62_receipt_readback.py`, `evaluation/tests/test_gfm62_receipt_readback.py`, `evaluation/results/gfm62-receipt-readback/readback.json`, `evaluation/GFM62-RECEIPT-READBACK.md`, `services/quant-engine/FX-TRIANGULAR-DECLARATION-HANDOFF.md` (section) | base `7ea8ec5531817c3022e870ff180d952d09533ff6`; tested head `e424f4b1` (code). This handoff commit changes docs only | Readback passed: 7 study cases and 9 scenarios, 24 cycles, 72 legs, 14 partial fills, 4 refusals, 25 hand checks, 1368 fields compared, 0 mismatches, 0 pin failures. New unittest 12/12; focused GF-M62 tests (`test_gf_m62`, `test_fx_triangular_declaration`, new) 26/26. The `python-evaluation-tests` group, run through `ci/run.py`'s `run_python_suite`, passed 1706/1706. Financial fixtures untouched, so the financial lane was not rerun | see the PR for branch `work/gefi-2026-12-14/s15-t12-fx-receipt-readback` | Permitted synchronized three-leg quotes, fees and data rights: repository owner (#85, #1255/#1257) and S07. Authorized run path, durable attempt binding and registry activation: S06/S04 (#82), S09/S13. Preregistered empirical study: evaluation/reference-admission owner under #1257, so empirical GF-M62 stays `not_run`. JS clock and partial-scenario ID policy: S01/S02. Model-page availability: S11/S12/S13. Depth-ladder declaration, if exposed: S09 plus an owner decision. Complete-workload proof stays unsupported; live execution is prohibited (#1250) | Review and merge. The owners above decide the gated items |

## Restart commands (S15-T12)

```sh
git -C /path/to/gefi fetch origin
git -C /path/to/gefi worktree add /tmp/s15-t12 origin/work/gefi-2026-12-14/s15-t12-fx-receipt-readback
cd /tmp/s15-t12/platform
python3 evaluation/gfm62_receipt_readback.py
(cd evaluation && PYTHONPATH=../services/quant-engine python3 -m unittest tests.test_gfm62_receipt_readback tests.test_gf_m62 tests.test_fx_triangular_declaration -v)
```

S15-T12 fully satisfies no issue, and #174 stays open. Its remaining criteria need the owner (data rights and
thresholds), the S01/S02/S04/S06/S07/S09/S11–S13 integrations, and future empirical observation.
