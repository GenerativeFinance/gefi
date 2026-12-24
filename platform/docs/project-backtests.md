# Project backtests (#1548)

An analyst can save, preview, get approved, run, reopen and compare a strategy backtest in a project. The data is synthetic, nothing trades, and a good result is no evidence of future profit.

There is one execution path, assembled from parts that already existed:

| Step | Part |
| --- | --- |
| Definition, versions, approval | `model-definition-versions.ts` (#1542) |
| Attempts, retries, reopening | `approved-runs.ts` (#1542) |
| Producer input, benchmarks, capacity, cut-off | `evaluation/bias_control.py` |
| Fills, costs, funded cash, intervals | `evaluation/evaluation_study.py`, `evaluation/backtest.py` |
| Signal | GF-M51 `signal_at` |

New here: `evaluation/backtest_run.py` joins the Python parts, `backtest-studies.ts` joins the API parts, and migration `0045` stores the exact input, so a reviewer approves what will run.

## Routes

All are under `/v1/projects/:projectId/backtests`. They answer `503 backtests_unavailable` unless `GEFI_BACKTEST_PYTHON` names a Python 3.11 or later interpreter by absolute path.

| Route | Needs | Does |
| --- | --- | --- |
| `GET /` | `models:read` | Lists studies and whether each is approved now |
| `POST /previews` | `models:write` | Counts decisions, exclusions and spend. It never returns performance, and does not say which orders would lack cash, because that depends on earlier results |
| `POST /studies/:id/versions` | `models:write` | Saves a version |
| `GET /studies/:id/versions/:v` | `models:read` | The exact input, history and, with `runs:read`, the runs |
| `POST /studies/:id/versions/:v/reviews` | `results:review` | Approves, rejects or withdraws. The author cannot approve |
| `POST /studies/:id/versions/:v/runs` | `runs:write` | Runs the stored input under the `Idempotency-Key` |
| `GET /runs/:key` | `runs:read` | Every attempt under one key |
| `POST /comparisons` | `runs:read` | Two builds on one to four feeds |

## Rules

- **Scope.** Any change to the input, including one cost, makes a version that needs its own approval. A run cannot change anything.
- **Decisions.** They fall on every `holdBars`-th bar, whatever the rule. Each is listed as traded, flat, not yet possible or excluded with a reason.
- **Fills.** At least one bar after the signal. Orders share the volume of a bar, need free cash and need an asset in the universe that day. A plan with no costs is refused.
- **Decisions need data.** A result can pass or fail only on at least 20 blocks. A preview says how many a study could have.
- **Load.** Four previews or comparisons run at once in one API process. The next is answered `429 backtest_busy`.
- **Attempts.** The same key returns the saved attempt. One that lost its process reads as `abandoned` after 60 seconds and stays in the history.
- **Comparison.** Costs, cut-off, benchmark, horizon, calendar, universe, currency and runtime must all match. Only decisions both builds could make are paired, and the others are listed. A build leads on a feed only when the interval excludes zero and rests on at least 20 blocks of dates. The difference covers paired decisions only, so it can point the other way from the two net results. Feeds are never averaged.

## Screen (#1549)

`/workspace/backtests` covers the whole path: configure, preview, save, review, run, reopen and compare. The address holds the project, study, version, run and compared runs, so a reload or shared link reopens them once access is checked. If an answer is lost, the page looks the run up under its key and never starts a second one. Lost access clears everything on the page.

A run starts at once, so there is no queued state. Browser check: `pnpm --filter @gefi/web test:project-backtests-browser` after a web build.

## Limits

- One signal family with three rules. Forecast, reconciliation and scenario studies are refused here.
- An input holds at most 2,000 bars, 500 orders and 224 KB, and a calculation stops after ten seconds. There is no cancel button for that reason.
- The input is stored with the study and is not a project dataset. Withdrawing the approval stops new runs; a dataset revocation does not reach it.
- Several registered plans on the same feed are not counted against each other. The held-out register (#1547) does that for final data.
- ADR-0003 still reads as proposed. The owner chose its option C on 24 December 2026 in a working session, but the decision register needs a comment on #1258 to record it.

Tests: `bash scripts/test-backtest-studies.sh` and `evaluation/tests/test_backtest_run.py`.
