# S15-T09 handoff

This task's part of the [S15 session handoff](../2026-12-14-s15.md), in its own file so that parallel branches do not
conflict. The text is unchanged from the original branch.

| Task | Issue / acceptance item | Delivery state | Files | Tested SHA | Checks / evidence | PR | Remaining blocker (decision owner) | Next action |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S15-T09 | #169 GF-M57: independent reference readback of borrow, funding and delisting constraints at the public `stat_arb_causal` entry point. Covers fill-bar whole-basket refusal; no refusal when borrow is unavailable only at the decision bar or on a long name; nonzero borrow and funding costs; the net identity and summary totals; and a short-constrained delisting that settles once. This is residual numerical evidence and does not close a criterion. #172 GF-M60: numerical residue complete, remaining gates blocked (decision owners in Remaining blocker); no code delivered (coupon/accrual, hedge units, financing, non-convergence already have independent references #730/#830/#920/#961/#1046) | PR-ready (Refs only) | `evaluation/fixtures/gfm57-borrow-funding-cases-v1.json` (committed alone first, `4d2c379e`), `evaluation/gfm57_borrow_reference.py`, `evaluation/tests/test_gfm57_borrow_reference.py`, `evaluation/results/gfm57-borrow-reference/report.json`, `evaluation/GFM57-BORROW-REFERENCE.md`, `services/quant-engine/STAT-ARB-CAUSAL-HANDOFF.md` (section) | base `7ea8ec5531817c3022e870ff180d952d09533ff6`; tested head `fb036879` (code). This handoff commit changes docs only | readback passed: 7/7 cases, 4,717 checks, 0 failed. New unittest 8/8; focused GF-M57 tests 28/28. `ci/run.py python`: python-evaluation-tests 1702/1702, python-quant-engine-tests 1717/1717; python-ci-tests 717/718, the 1 failure being a local missing `fastapi` import, unrelated; privacy groups blocked because no interpreter is configured. `ci/run.py financial`: 15/15 checks passed (financial-python 1859/1859, financial-typescript 52/52) | see the PR for branch `work/gefi-2026-12-14/s15-t09-gfm57-borrow-reference` | Financial-tier admission needs entries in `evaluation/owner_references.py` and `ci/financial-owner-reference-plans.json` (shared registries), handed off to S02 and S09. Permitted point-in-time prices, delistings and borrow (GF-M57), and bond, repo and funding marks (GF-M60): owner and counsel (#85, DEC-04 #1257). Registered experiment, admitted attempt and per-window inference preregistration: S08/S09 under DEC-05 #1258. Registry version and authorized runs: S04/S06/S07. Catalogue status: S09. UI availability: S11/S12/S13. Scheduled lane: S02. GF-M60 stub, business-calendar and settlement-lag successor input contract: quant-model owner approval (none exists). Cointegration and crowding models do not exist. Full GF-M57 and GF-M60 stay `not_run` | Review and merge. S02/S09 apply the bounded registration patch described in `GFM57-BORROW-REFERENCE.md`. Owners decide DEC-04 and DEC-05 |

## Restart commands (S15-T09)

```sh
git -C /path/to/gefi fetch origin
git -C /path/to/gefi worktree add /tmp/s15-t09 origin/work/gefi-2026-12-14/s15-t09-gfm57-borrow-reference
cd /tmp/s15-t09/platform
PYTHONPATH=services/quant-engine:evaluation python3 evaluation/gfm57_borrow_reference.py
(cd evaluation/tests && PYTHONPATH=../../services/quant-engine:.. python3 -m unittest test_gfm57_borrow_reference -v)
pnpm install --frozen-lockfile && rm -rf ci-results && python3 ci/run.py financial
```

S15-T09 fully satisfies no issue. #169 and #172 stay open. Their remaining criteria need an owner and counsel
(data rights, thresholds), the S02/S04/S06/S07/S09/S11–S13 integrations, and future empirical observation.
