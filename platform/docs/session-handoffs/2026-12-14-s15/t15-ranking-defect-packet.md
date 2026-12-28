# S15-T15 handoff

This task's part of the [S15 session handoff](../2026-12-14-s15.md), in its own file so that parallel branches do not
conflict. The text is unchanged from the original branch.

| Task | Issue / acceptance item | Delivery state | Files | Tested SHA | Checks / evidence | PR | Remaining blocker (decision owner) | Next action |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S15-T15 | #179 GF-M67 and #180 GF-M68: multifactor readback (PR #949, already merged) and momentum defect packets; duplicate economic splits and identifier-dependent ties only in approved successors, old results readable | PR-ready (Refs #179, Refs #180; both issues stay partial; every behaviour change blocked on owner decisions) | `platform/services/quant-engine/tests/test_gfm68_ranking_defect_characterisation.py`, `platform/evaluation/GFM67-GFM68-RANKING-DEFECT-PACKET.md`, this file | base `7ea8ec55`; branch head in the PR | Focused: 21/21 passed in 0.01 s. `python3 ci/run.py python` from `platform/`: python-quant-engine-tests 1738/1738 passed (21 new), python-relative-value-model-tests 122/122, python-evaluation-tests 1694/1694. Lane exit 1 only from the environment: python-ci-tests 717/718 (`fastapi` not installed here), and the two privacy groups were blocked (no `CI_ACCOUNTANT_PYTHON`/`CI_MECHANISM_PYTHON`). Bare-interpreter discovery of `services/quant-engine/tests`, as `cash-flow.test.ts` runs it: 1880 tests OK in 42 s. No producer, `ranking_eval.py`, declaration, protocol or retained result changed. | branch `work/gefi-2026-12-14/s15-t15-ranking-defect-packet` | Successor versions (`momentum-screener-1.1.0`, `momentum-pit-availability-1.1.0` and a new ranking helper are options only): repository owner as GF-M68 owner. The shared `quantile_spread` tie and cost change also needs the GF-M67 (#179) owner, or a separate function is used. A price-basis label: repository owner. F01–F27 snapshot: S08/#1241, with no fixture bytes in the repository. Successor declarations and catalogue: S09. Runs and admission: S06/#82. Permitted data: S07/#85. Statistical CI tier: S02. Model pages: S11/S12/S13. Empirical studies stay not_run. | Owner answers O1–O6 in the packet. Then write the successor code in new versions, with a successor test asserting the `POLICY` labels while this module keeps pinning 1.0.0. Reconcile with the #1241 snapshot when it lands. |

## S15-T15 detail

- Predecessors (merged): #387 producers, #406 walk-forward and reference studies, #796 GF-M68 point-in-time replay
  (attempt 1 failed 8/15, attempt 2 passed 15/15), #801 GF-M67-WF (development inconclusive, final passed), #926/#927
  readers, #949 GF-M67 backtest readback, #978/#980, #1029/#1031 declarations. No open PR touches the GF-M67/GF-M68
  modules.
- Proven here, against the pinned sources and without changing them:
  - Splits: one split record gives A 0 % with B first. The same split repeated, or under two sourceIds, gives A +100 %
    with A first, on both the direct and the prepared route. Conflicting ratios 2 and 3 are multiplied to +200 %. The
    same record ID twice stays refused on the prepared route.
  - Tied scores: four tied scores give a spread of +0.2, 0.0 or −0.2 depending on labels, and row reversal does not
    change it.
  - Costs and order: a negative cost is accepted. Same-date expectations and announcements follow row order.
    Equal-time adapter records follow record-ID spelling.
  - A zero index start close raises an untyped `ZeroDivisionError`.
  - GF-M67 shows the same tie and negative-cost exposure through `quantile_spread`.
  - The retained GF-M67-WF attempts and both 1.0.0 declarations pin `ranking_eval.py` by SHA-256. A tie or cost fix
    therefore has to be a new function or module, not an in-place edit.

Restart:

```sh
git fetch origin
git worktree add /tmp/s15-t15 origin/work/gefi-2026-12-14/s15-t15-ranking-defect-packet
cd /tmp/s15-t15/platform/services/quant-engine/tests && PYTHONPATH=.. python3 -m unittest test_gfm68_ranking_defect_characterisation -v
cd /tmp/s15-t15/platform && python3 ci/run.py python
```
