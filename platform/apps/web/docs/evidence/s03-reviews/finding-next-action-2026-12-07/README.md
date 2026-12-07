# Review finding next action — actual browser evidence

Refs #98, #94 and #96. This is a bounded follow-up to the existing financial review packet, not full issue closure. Tested UI source **670d239ed87f4f4c13418b1b1e1c7f135b754bc5**, isolated branch `codex/s03/98-finding-next-action`, base **0f37f517e6e215a2e8ac3f89ee75daebe4d53189**. Evidence-only commits after that source do not change the tested implementation. Source file SHA-256 digests are in `source.json`.

## Observed defects and changes

The actual published baseline at https://d70d893d.gefi-1ns.pages.dev/reviews?model=MDL-0007&source=demo&run=RUN-2292&compare=RUN-2291 showed implication, source, origin, remediation and uncertainty, but no finding owner/status. Provider metadata binds that baseline to a9518b57f82406e7a457a9c35885df10667093a1. `before-hosted.json` and `before-summary-390.jpg` preserve what was observed; they are not corrected hosted acceptance.

Each finding now has an explicit unassigned owner and suggested next-action role. Liquidity, source diligence and scope stay open. Arithmetic says “No arithmetic action required · browser check only” when its check passes. None is assigned to a person, resolved by a local decision draft, or presented as a recorded test, provider response or approval. The existing sources, rationale, category, severity, remediation, uncertainty and citation navigation remain.

A meaningful mutation found another defect: changing only month 1 cash by USD100 left the terminal C-01 identity passing, and the old finding still claimed every monthly bridge reconciled. `before-monthly-check-tests.txt` retains the actual failed test. The finding now checks all24 consecutive, finite monthly cash bridges and the unchanged terminal identity before making that statement, at the existing strict USD0.50 tolerance. It also refuses incomplete periods and duplicate month indices. This changes the review finding, not the producer, shared summary, result amounts, monetary policy or financial authority.

## Actual commands and results

Run from `platform` with Node24.22.3/pnpm10.33.3:

```sh
CI=true pnpm install --frozen-lockfile --ignore-scripts
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
pnpm --filter @gefi/web build
GEFI_MODE=demo pnpm --filter @gefi/web exec next start --hostname 127.0.0.1 --port 4196
```

**228/228 tests passed**, zero failed/skipped. Typecheck, lint and build passed. Existing `pages-entry.mjs` anonymous-default-export warning remains. The initial offline install failed because Playwright1.65.1 was not cached; the locked normal registry install succeeded. The first localhost start omitted explicit `GEFI_MODE` and refused startup; the corrected demo-mode start passed. No headless browser script ran. `before-monthly-check-build.txt` is an earlier stage and is excluded from final build evidence. Repeated executions are not added to the228 count.

Run from `platform/apps/web`:

```sh
node --import ./scripts/ts-extension-hook.mjs docs/evidence/s03-reviews/finding-next-action-2026-12-07/observe-fixtures.mjs > docs/evidence/s03-reviews/finding-next-action-2026-12-07/fixture-observations.json
python3 docs/evidence/s03-reviews/finding-next-action-2026-12-07/verify-fixtures.py > docs/evidence/s03-reviews/finding-next-action-2026-12-07/independent-decimal.json
python3 docs/evidence/s03-reviews/finding-next-action-2026-12-07/verify-browser.py > docs/evidence/s03-reviews/finding-next-action-2026-12-07/browser-verification.json
```

Independent Python3.9.6 Decimal evaluated96 cash bridges over three existing runs plus the corrupted mutation; all4 expected/observed finding statuses match. Inputs, all residuals, outputs and source hashes are retained. This checks cash continuity, not forecast validity or a spreadsheet oracle. Saved actual browser observations pass **97/97 assertions** across31 states; this Python script reads saved files and does not control a browser.

## Normal Chrome walkthrough and layout

The normal connected Chrome browser used the committed local demo at127.0.0.1:4196. No personal profile data, credentials, owner API, provider request or access mutation was used. Browser version is unavailable through the read-only DOM bridge; do not attribute an invented version or Headless Chrome execution.

At1440×900,1024×900 and390×900:

1. Inspect RUN-2292/MDL-0007v1.3, ending Dec2028 at USD−1,446,713, runway19; first shortfall Aug2028 USD−258,662. All4 findings have owner/status. Initial summary bottoms are483.77,585.77,787.98px respectively, within the900px viewport.
2. Native Enter on Keep with an empty reason refuses, focuses `decision-reason`, and shows the error. Conditional draft without F-1 refuses and keeps the text. Native Enter on Read F-1 focuses `finding-F-1` with a visible2px outline. Summary-to-findings Enter focuses `findings` at all3 widths. Native select changes used `selectOption` and are not represented as keyboard-only actions.
3. Click the exact RUN-2292/A-03 citation; verify the builder URL, then native browser Back. Choice and typed rationale survive with the same run/comparison. `citation-retention.json` retains exact outcome/text at each width. One premature wide Back before destination commit returned Home; it was discarded as an acceptance attempt and repeated after waiting for the exact destination. A label locator did not resolve the native select; its observed accessible combobox was used successfully.
4. Keep a draft naming F-1; the status says no approval was recorded. All3 actionable findings stay open and all4 owners unassigned. Swap to RUN-2291: new review unresolved, earlier RUN-2292 draft visible; return retains the original draft. This is historical local draft continuity, not an immutable service decision.
5. Frozen baseline fields read6% per month,72% of revenue,1% per month. No page overflow or captured console errors. Native semantic labels/list/definition pairs and visible focus were checked; no screen-reader certification, native zoom, alternative browser or locale claim.

Local public landing→“Open the demo workspace”→Home→the exact downside review was tested at1440px (`landing-dashboard.json`). This is not Pages qualification of the corrected source. Phone screenshots `summary-390.jpg` and `finding-390.jpg` use readable390px source-coordinate clips; the finding clip is1000px tall rather than a claimed900px viewport capture. Tabs closed, viewport restored and owned server stopped after verification.

## Decision-state mapping for design handoff

| State | Visible result / next action | Authority |
|---|---|---|
| Open finding | Unassigned; suggested accountable role; cited source and remediation | Local deterministic guidance only |
| Arithmetic passes | No arithmetic action required; browser check only | No recorded test receipt or overall approval |
| Empty rationale | Required reason error; focus reason | No draft saved |
| Critical condition unnamed | F-1 blocked; keyboard link to finding | No draft saved |
| Valid conditional rationale | Draft kept with exact run; no approval recorded | Browser memory only |
| Another artifact/run | New unresolved review; earlier draft retains original run | No approval carried forward |
| AI provider absent | Provider not connected; deterministic origin per finding | No model response or AI self-approval |

## Remaining original #98 acceptance

This slice addresses explicit finding owner/status and truthfulness of monthly arithmetic claims, and rechecks current prototype rationale/citation/changed-run continuity. It does not finish the entire issue. Remaining design work includes the complete formula/code/schema/data-rights/evaluation/proof packet and missing-evidence context, discussion and reasoned resolve/disagree states, missing-input/conflict/assignment and provider failure/rate-limit mappings. Labeled prototype work is permitted by the issue and may continue independently of service availability. Production human decisions and immutable submitted history use S01's existing scoped service; this local draft cannot satisfy those service requirements. Previously retained real cash/service evidence is not rerun or reattributed here.

**Corrected exact-source Pages success and landing→dashboard readback, main integration and issue closure remain pending.** #98 stays open; no Closes footer. Report #108 browser verification remains pending per user instruction, and no report fallback automation was run. Preserve other authors' report, workbench, portfolio, backend and workflow changes.
