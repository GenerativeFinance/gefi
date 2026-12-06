# Collaboration #109 hosted readback and keyboard correction

Observed on 6 December 2026 using connected Chrome/CUA. Existing author and S03 evidence in the parent directory is preserved.

## Exact hosted source

Cloudflare deployment `b7c97b88-a931-4e1a-b0d2-2d50c902492e` succeeded at 11:22:10Z. Its immutable URL is https://b7c97b88.gefi-1ns.pages.dev and its source is `0a3b9bd7f606f630215bb85d463d8f1a8a6310fc`. The collaboration component, overview and typed draft kernel are identical between that source and current main `3f701e327109a1f58df3fc97352fd3fbb492a320`. This is preview evidence, not a claim that a newer main deployment was browser-tested.

The normal public landing → Demo workspace → Home → Collaboration navigation succeeded. All records below are fictional PRJ-014, not the separately authorized service project.

## Actual hosted observations

At measured 1440/1024/390 by 900:

- Discussion filled and remediation empty focused `task-remediation`, with aria-invalid=true and aria-describedby=task-remediation-help. Discussion remained valid and retained its text; RUN-2292 remained selected.
- The inverse focused `task-comment`, preserved the remediation text and marked only discussion invalid.
- Reviewing the completed task focused its review heading. Selecting the labelled revoked-access example closed the review, withheld project previews and retained the original text and RUN-2292. Active access required a fresh review before keeping an unsubmitted local draft.
- Document scroll width equalled viewport width in every recorded state.
- Keeping the reviewed task removed the focused button and left focus on BODY. This real residual is retained in `hosted-success-recovery.json`; it is not presented as a passing focus check.

## Corrected candidate

Source `ae5f8070d2d9927d3ad42d278677a302e2b8ccd4` changes two production lines: after keeping an invitation or task, return focus to its corresponding editor. No financial behavior, permission contract, shared workbench or portfolio component changes.

Local production build at http://127.0.0.1:4016 followed the same public landing → Home → Collaboration route. At each required width, normal keyboard review/keep restored invitation focus to inv-email and task focus to task-comment. RUN-2292 and both task texts remained exact. Invitation review showed reviewer@example.com, Reviewer scope and visibility, 2026-12-08 17:00 America/New_York and 2026-12-08T22:00:00Z. Document width remained contained; no captured page errors. See `fixed-keep-focus.json` and JPEGs.

Commands ran from platform with Node24.22.3 / pnpm10.33.3: `pnpm --filter @gefi/web test` (157 passed, zero failed/skipped), `typecheck`, `lint` (zero errors, existing pages-entry.mjs warning), and `build` (passed). Full actual outputs are adjacent TXT files.

## Remaining acceptance

The new exact-head Pages deployment and main integration need readback. Actual offline execution is pending an explicit answer for the prepared loopback-only `scripts/collaboration-offline-browser-check.mjs`; the earlier Learning-only authorization is not reused. No offline execution result is claimed here. Real invitation/task/message services remain unavailable and all kept records remain explicitly unsubmitted local drafts. #109 stays open, Refs #109, until the remaining design criteria are verified.
