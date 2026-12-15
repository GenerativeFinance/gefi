# Fork preview probe matrix (#964, #965)

No fork PR has ever run the preview pipeline here: every `pages-build.yml` run so far was `skipped` for a
same-repository head, and no `pages-fork-pr-*` ref has existed since the 4 Dec qualification. The offline fixtures in
`platform/ci/tests/test_pages_*.py` are the only evidence until these probes run. This page lists, for each probe, the
exact action and the exact evidence that counts as a pass. **Nothing here has been run.** Every probe creates a real
preview deployment and a real PR and needs the authorization below. Nothing in this repository runs any of them.

## Before any probe (repository owner)

| # | Decision or setup | Why |
|---|---|---|
| A1 | Written approval to run hosted fork probes, naming the probe IDs below | each probe opens a fork PR and creates a Cloudflare preview deployment |
| A2 | A disposable fork account and fork of this repository | the build runs only for a head repository other than this one |
| A3 | Confirmation that the Cloudflare `gefi` project ignores `pages-fork-pr-*` and `gefi-pr-previews` builds only that prefix | `Workers Builds: gefi` failed on a reserved branch during qualification |
| A4 | A `ci-protection-probe/<name>` base branch for the probe PRs | keeps `main` and its ruleset out of the probe |
| A5 | Accept or change the 15-minute publisher timeout and the 12-hour pending deadline | probe P2 measures against them |
| A6 | Optional: set the repository variable `PAGES_SWEEP_MAX_AGE_HOURS` | without it the publisher's sweep-age report says `unjudged` |
| A7 | For P11 only: the shared-head policy (fail closed, publish to all, or bind from trusted data) | P11 checks the chosen behaviour |

Record before starting, as the rollback point: `gh api repos/OWNER/REPO/git/matching-refs/heads/pages-fork-pr-`
(expected `[]`) and the newest run id of each Pages workflow.

## Evidence commands (read-only)

Replace `N` (fork PR number), `SHA` (fork head), `MIRROR` (mirror commit) and `RUN` as each probe records them.

```bash
gh api "repos/GenerativeFinance/gefi/commits/SHA/statuses?per_page=100" --jq '[.[] | select(.context == "Cloudflare Pages / fork preview") | {state, description, target_url, created_at}]'
```

```bash
gh api "repos/GenerativeFinance/gefi/git/matching-refs/heads/pages-fork-pr-N" --jq '[.[] | {ref, sha: .object.sha}]'
```

```bash
gh api "repos/GenerativeFinance/gefi/git/commits/MIRROR" --jq '{message, parents: [.parents[].sha], author: .author.name}'
```

```bash
gh api "repos/GenerativeFinance/gefi/commits/MIRROR/check-runs" --jq '[.check_runs[] | {name, app: .app.slug, status, conclusion, external_id, completed_at}]'
```

```bash
gh api "repos/GenerativeFinance/gefi/actions/runs/RUN" --jq '{name, event, status, conclusion, run_attempt, head_sha, created_at, updated_at}'
```

`statuses` lists newest first: the first entry is the current state.

## Probes

| ID | Action (fork side unless stated) | Pass: exact evidence | Fail if |
|---|---|---|---|
| P1 success | Open PR N from the fork at SHA | `Build fork Pages preview` run `success` on SHA. `Publish fork Pages preview` `success` within 15 min. Statuses on SHA: `pending` ("Waiting for Cloudflare to publish this exact build", target `https://pages-fork-pr-N.gefi-pr-previews.pages.dev`), then `success` ("Landing page and dashboard verified") whose target is `https://<8 hex>.gefi-pr-previews.pages.dev`. The mirror commit has no parents, author `github-actions[bot]`, trailers `GeFi-Preview-PR: N` and `GeFi-Preview-Source-SHA: SHA`, and no `GeFi-Preview-Replaces-SHA`. `pages-verify` `check_run` run `success` | any status other than these two, a mirror with parents, a `success` naming the alias rather than the immutable URL |
| P2 delay | As P1, at a time when Cloudflare is slow, or with A1 approval to pause the `gefi-pr-previews` project | The provider check run stays incomplete past the deadline. The next sweep run (`pages-verify`, `event: schedule`) posts `error` "Cloudflare did not publish this build within 12 hours". The publisher did not exceed 15 min. Record the sweep's start time against the deadline: the gap is the schedule's lateness | `pending` remaining after a successful sweep that ran past the deadline |
| P3 broken build | Push a commit whose `/home` page chunk is removed or empty (fork-only change) | `failure` "Published preview failed its website checks", target the `pages-verify` run URL | `success` |
| P4 supersession | Push SHA2 while SHA's provider check is still queued | SHA ends `error` "Superseded: the PR closed or moved to a new head". SHA2 ends `success`. Neither SHA ever shows `success` from the other's deployment | `success` on SHA, or SHA left `pending` |
| P4a settle before push (#965 a) | Same as P4, then read the SHA2 publisher's log | SHA's `error` is created **before** the SHA2 mirror push (compare the status `created_at` with the push step's end time). The SHA2 mirror commit carries `GeFi-Preview-Replaces-SHA: SHA` | SHA's `error` only appears after the next sweep (the settle step did not run or failed). Record which. The trailer still lets the sweep end it |
| P5 closure (#964) | Close PR N while its provider check is queued | No `success` on SHA. `matching-refs/heads/pages-fork-pr-N` returns `[]` after the cleanup's grace period. No `pending` is left on SHA after the next sweep. `pages-fork-cleanup` runs end `success` with no `startup_failure` | a `success`, a surviving mirror, or any other ref deleted |
| P6 two attempts (#965 b) | Re-run the fork's `Build fork Pages preview` run for the same SHA (attempt 2) | The mirror is replaced by the attempt-2 commit (`GeFi-Preview-Run-Attempt: 2`, no `Replaces` trailer: same head). Only the attempt-2 check run's result is posted. A late attempt-1 result posts nothing (`pages-verify` run log: `{"result": null}`) | an attempt-1 result after the attempt-2 mirror push |
| P7 publisher re-run after success (T12) | After P1 passed: re-run the **publisher** run (owner, with A1) | The push step logs "Rechecking the deployment already requested for this exact artifact". The link step summary says `kept: the unchanged tree already has a 'success' status`. The status list of SHA is unchanged (same count, newest still `success`) | a new `pending` on SHA |
| P8 workflow_run payload (#965 c) | Any of the above: read the publisher run's event | `gh api repos/GenerativeFinance/gefi/actions/runs/RUN --jq '.pull_requests'` for the **build** run and record it verbatim (GitHub documents it may be empty for fork PRs) | nothing to fail. This is evidence for owner option 3 of the shared-head policy |
| P9 sweep age (T14) | Read the P1 publisher run's summary | It contains the `sweep_age.py` JSON with both workflows, `last_success` and `age_hours`. Verdicts are `unjudged` without A6, or `fresh`/`overdue` with it | the summary lacks the report, or a verdict of `fresh` without a threshold |
| P10 shared head (T15; needs A7) | Open PR N (base `ci-protection-probe/a`) and PR M (base `ci-protection-probe/b`) from the **same** fork branch and SHA | Matches the policy chosen in A7: fail closed means no mirror and a summary naming both bases; publish to all means both mirrors with documented caveat; bound means only the triggering PR's mirror | behaviour other than the chosen policy |

## Not probeable on hosted runners

- **Settle cannot reach GitHub.** This cannot be induced safely. It is covered offline by
  `test_the_sweep_ends_a_replaced_head_whose_settle_never_reached_github` and the mirror trailer check in P4a.
- **Schedule cadence.** The sweep cannot report its own absence. P9 and `sweep_age.py` give its age. Whether the
  cadence is acceptable is the owner's call (#965 owner decisions).

## After the probes

Delete the probe PRs' preview deployments in Cloudflare (owner action; the cleanup deletes only the Git ref). Compare
`matching-refs/heads/pages-fork-pr-` with the rollback point. Record each probe's ID, run ids, SHAs and the exact
status entries on #965 (and P5 on #964).
