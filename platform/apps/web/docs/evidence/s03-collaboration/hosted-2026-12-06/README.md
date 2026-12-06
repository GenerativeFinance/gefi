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

## Actual isolated offline execution

After explicit user authorization, the prepared `scripts/collaboration-offline-browser-check.mjs` ran against http://127.0.0.1:4016 in isolated headless Chrome 158.0.8127.108, with all owner-API and external requests blocked and no personal profile or credentials. Actual command:

```sh
WEB_TEST_URL=http://127.0.0.1:4016 \
WEB_TEST_EVIDENCE=docs/evidence/s03-collaboration/hosted-2026-12-06/offline \
CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
node scripts/collaboration-offline-browser-check.mjs
```

All three measured 1440/1024/390 cases passed: navigator offline; keep refused with task-block focused; exact run and both texts retained; no draft kept offline; reconnect required a fresh review; successful keep returned focus to task-comment. No page errors or owner-API/external request attempts occurred. Full JSON and screenshots are in `offline/`; stdout is `offline-command.txt`. This is browser network-offline behavior, distinct from the earlier labelled access-state example.

## Remaining acceptance

Exact corrected preview https://9abed6e4.gefi-1ns.pages.dev, deployment `9abed6e4-ac43-4b56-8413-f4b3e51b0205`, succeeded at 21:33:50.540766Z from `05e12611801739a5c4b7e352bb71f0891764442e`. Fresh connected Chrome/CUA public landing → Demo workspace → Home → Collaboration succeeded. At measured 1440/1024/390, keyboard review/keep returned invitation focus to inv-email and task focus to task-comment. The labelled revoked-access example removed the keep action and review, preserved text, and required a fresh review after restoration. RUN-2292 was selected before these cases. Each document width equalled the viewport; no captured console errors. See corrected-hosted-readback.json and JPEGs. This evidence-only update leaves the tested production source unchanged.

Main integration and the full original design acceptance readback remain. Real invitation/task/message services remain unavailable and all kept records remain explicitly unsubmitted local drafts. #109 stays open, Refs #109, until the remaining design criteria are verified.
