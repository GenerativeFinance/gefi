# 2026-12-15 S02 slice B (lane evidence): hosted evidence for #1213 and reuse-rule options for #1223

Base: `origin/main` `49803a8932c1f57b92a8af2047cb36ede35c4fba`. This note records evidence and choices for the owner. It
changes no gate and dispatches or re-runs nothing. All hosted data below was read through the REST API: run lists, jobs and
job logs. Artifact downloads were not reachable from this session, so the lane reports were read from the `Required` and
lane job logs, which print them in full.

## #1213: the stricter evidence checks on hosted runs

Hosted runs read:

| Run | Event, head | Attempt | Result |
|---|---|---|---|
| [49524526187](https://github.com/GenerativeFinance/gefi/actions/runs/49524526187) | push to `main`, `c2a36e33` | 1 | success, every base lane passed |
| [49172222972](https://github.com/GenerativeFinance/gefi/actions/runs/49172222972) | pull request #1206, `9297145e` | 1 | success |
| [49008571398](https://github.com/GenerativeFinance/gefi/actions/runs/49008571398) | push to `main`, `86c8b37e` (before #1206) | 1 | success |

What the hosted evidence shows, item by item:

- **A complete push run on main under the new readers: observed.** Run 49524526187 (`c2a36e33`, 15 Dec) completed with
  every base lane and `Platform / Required` passing. It is one of six successful main pushes after #1206; 166 of the last 181
  main push runs were cancelled.
- **Financial evidence inventory, attempt 1: observed again on main.** The financial job log on 49524526187 shows
  `financial snapshot checked 186 files` and `financial verify checked 186 files`.
- **Financial job on a re-run: not observable.** None of the latest 500 `platform-ci.yml` runs (11 to 15 Dec) has a
  second attempt. Observing this needs a deliberate re-run ("Re-run all jobs", or a re-run of the financial job) on a probe
  pull request. This session may not trigger one; the repository owner or CI operator decides whether to.
- **`typescript-db` 22 hosted against 24: explained, with no coverage lost.** #1206 added `tests/recap-runs.test.ts` and
  `tests/startup-runs.test.ts` to `POSTGRES_SUITES` in `run.py` (they are absent from the list at `86c8b37e` and present
  at `9297145e`). `typescript-db` excludes every PostgreSQL suite. Without a database, each of the two files registers exactly
  one test, the `if (!database)` branch "pins the declared … version the valuation entry dispatches", so `typescript-db` lost 2
  tests: 24 at `86c8b37e`, 22 at `9297145e`. The files now run as `postgres-recap` and `postgres-startup` (2 collected and
  2 passed each on 49172222972). There the pin check still runs inside each database fixture (`verifyPinnedContract()` is
  called from `runFixture`, recap-runs L116 and startup-runs L220 at `c2a36e33`). On main at `c2a36e33` `typescript-db`
  reports 28, after later test additions.
- **Path-filtered lane reports accepted by Required: not observable yet.** No caller job exists (#966 scope 4), so no leaf
  writes a lane report. On 49524526187 all ten `lane:*` entries read `job_result: missing`, `gated: false`,
  `not gated (…): job_failed`. That wording is wrong: there is no caller job to fail. The slice B PR reports it as
  `caller_missing`, and a skipped caller as `job_skipped`.
- **Producer fields (#1223 part A) on hosted reports: observed.** Each base lane entry in `required.json` on 49524526187
  carries `producer` with `run_attempt: "1"`, `producer_status: current_attempt` and `reused_from_attempt: false`. A
  reused entry has not been observed, because there were no re-runs (see above).

**Owner decision (not taken here): the unique-test-title rule.** No hosted run since #1206 has refused a report for a
repeated title, so the hosted evidence shows the rule has not yet blocked a healthy run. It cannot show whether the rule is
right. Options, from #1213: (a) keep "full test names are unique within a file" and state it in `platform/ci/README.md`;
(b) allow repeated titles and rely on row totals, which gives up refusing a copied row that hides a missing one. Either
choice needs the README or `test_vitest_evidence.py` change written in #1213, made by whoever owns that decision.

## #1223 part B: the producer-attempt reuse rule (research only; owner decision)

Current state on main:

- Part A is delivered. `run.write_report` adds `producer {run_id, run_attempt, job, created_at}` and, for the financial
  lane, `summary_sha256`. `aggregate.producer_of` marks `current_attempt`, `reused` or `producer_unknown`. The summary prints
  `[attempt N, reused]`. `financial_provenance.py` records the job key. Remaining part A gap: `producer.job_id` is filled only
  from `CI_CHECK_RUN_ID`, which no job in `platform-ci.yml` sets. The numeric check-run id is therefore never recorded.
- Base lanes accept an earlier attempt's report of the same commit and source digest when the job's `needs` result is
  `success`. Path-filtered lanes (`lane_gate`) refuse it. The slice B PR keeps that rule and names the refusal
  `report_other_attempt` in the typed verdict, instead of reusing `report_stale`. The typed verdict also refuses
  `report_other_run` (the producer names another run) and a report whose producer attempt disagrees with its own
  `run_attempt`.
- Hosted frequency: 0 of the latest 500 canonical runs reached a second attempt. The 13 Dec research sample found 13 in
  72 hours, all of which ended failed or cancelled. Re-runs are therefore rare now, and no hosted re-run has exercised either
  rule since part A landed.

Options for the owner:

| | Option 1: same-run reuse | Option 2: current attempt only |
|---|---|---|
| Rule | An earlier attempt's report of the same run is accepted when commit, source digest (base lanes) and producer agree, and the job's `needs` result is `success`. | Every lane report must be produced by the current attempt. |
| Effect on "Re-run failed jobs" | Still turns a run green. | Cannot turn a run green; "Re-run all jobs" is needed. |
| Change for base lanes | None to the verdict; new refusals `producer_unknown`, `producer_other_run`, `producer_newer_failed`. | Base lanes start failing reused reports. |
| Change for path-filtered lanes | `lane_gate` relaxes its tested attempt rule (`report_other_attempt` becomes a pass when the producer is this run). | None. |
| Risk | Trusts that the reused job's inputs did not change between attempts. Commit and source digest cover source, not runner image or tool versions. The `runtimes` field in base reports could be compared too. | More CI minutes per flaky failure. A partial re-run of a long lane cannot help. |
| Release tier | No reuse under either option (#1220). | Same. |

Evidence the owner still needs, none of which this session can produce without a re-run:

1. One hosted "Re-run failed jobs" on a `ci-protection-probe/**` pull request with one lane failed on purpose. It would show
   `reused_from_attempt: true` and `[attempt 1, reused]` for the kept lanes, and what `needs.<job>.result` reports for a
   reused job.
2. Whether `needs.<job>.result` of a job reused from attempt 1 reads `success` in attempt 2. GitHub documents this, but it
   has not been observed here. Option 1 depends on it.
3. The report-only pilot (#1223 rollout: at least 30 pull requests, including real partial re-runs), comparing the current
   decision with the chosen option.

Not decided or implemented here: the reuse rule, its enforcement date, and wiring `CI_CHECK_RUN_ID` (a workflow edit owned
by the CI workflow writer).
