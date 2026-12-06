# Governance #104 browser evidence

Exact source is now deployed and browser-verified: [hosted acceptance](hosted-2026-12-06/README.md). Earlier source/commands/observations and original pending-gate chronology remain preserved below.

Design source: issue #104 Claude Design brief, comment 7411936524 (4 December 2026), plus the user's 6 December case-journey instructions. Base main: 62fc9d2242bc4deb54bfe93ca020dd3633111a96. Implementation: 9bdb7c33e184a032921410672fc383b5ca79c6aa; reader next-actor and fixture correction: b396632f (full SHA in Git history). Evidence captured 6 December 2026 with connected Chrome through CUA, against the Next production build at localhost:3866. No standalone Playwright browser was launched.

## Routes and observed results

- `/governance`: the first case answers intended use, affected financial result, missing evidence and next actor. Technical sample identities and policy applicability remain inspectable. The separate cash-flow example and original static reference catalogue remain labeled and collapsed.
- The page-local, explicitly **simulated** journey passed at **1440/1024/390 × 1000**: missing dataset training permission → blocked research release → author supplies EVD-0091 → independent reviewer resolves/approves research only → separate release authority authorizes → **Authorized, awaiting execution** (`not_executed`) → later policy change blocks release and retains the original decision → renewed evidence requests reassessment. Author self-approval and reviewer release authorization controls were disabled.
- Every action was activated with Enter. After success, staleness, reassessment, access loss and restoration, focus moved to the resulting case heading. No page-level horizontal overflow at any requested width. See `browser-results.json`, `authorized-*.jpg`, `stale-*.jpg`.
- `/reviews/record`: actual canonical Hono governance handlers generated blocked, pending, approved/authorized and policy-stale records. All four records were read through the normal form/proxy at all three widths. Intended use/reason/result/current use/next actor precede the technical disclosure. Current evidence is separate from submitted evidence; stale history retains the independent approval and original scope. A current authorization points to the runtime operator, not back to an already completed authorization step.
- The API's authorized + `not_executed` response displays **Authorized, awaiting execution**. Historical authorization on the stale record is explicitly not current permission. No execution or monitoring success is inferred. Audit disclosure opened by keyboard retains `review.requested`, `decision.recorded`, `release.authorized`, actor IDs and UTC times. See `service-browser-results.json`, `record-stale-*.jpg`, `audit-stale-390.jpg`.
- The disposable in-memory reviewer membership was removed through the local fixture control. A direct read through the actual API returned **403**. Refresh in the UI removed the private record, evidence and history at each width, focused `Review read outcome`, and showed the current-membership/assignment error. The entered ID and public shell remained. Immediately restoring that membership and retrying recovered the stale record with its earlier approval intact. See `access-loss-results.json`, `access-lost-390.jpg`. No shared PostgreSQL or real organization grant changed.
- Chrome error logs: none during these checks.

## Reproduction and actual commands

From `platform`:

```
pnpm install --offline --frozen-lockfile --ignore-scripts
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
pnpm --filter @gefi/web build
pnpm --filter @gefi/api exec tsx ../web/scripts/governance-case-fixture-server.mts
GEFI_MODE=demo API_INTERNAL_URL=http://127.0.0.1:3867 pnpm --filter @gefi/web exec next start --hostname 127.0.0.1 --port 3866
```

Actual results: **87 tests passed, zero failed/skipped; typecheck passed; build passed; lint zero errors, one existing `pages-entry.mjs` anonymous-default-export warning**. Locked dependencies installed from the local pnpm store. Build needed network permission for existing Google Fonts. Logs retained here. API fixture startup asserts the real create/read/independent-review/release responses before serving; it prints the generated review IDs. Only loopback synthetic identities/evidence are used; the repository wrapper is test-only memory, not durable tenant evidence. OAuth, production evidence adapters, database persistence and runtime execution are not claimed.

For access loss, POST only to the disposable fixture's `http://127.0.0.1:3867/__fixture/revoke`, refresh the record normally, then POST `/__fixture/restore` immediately and retry. Never use these fixture controls against another service.

## Design acceptance and service boundaries

The working sample demonstrates the complete #104 design journey, owners/due date/remediation/closure criteria, independent actors, current-vs-historical permissions and policy staleness. The existing draft standards catalogue preserves internal-policy vs external-regulation vs contractual source/version/applicability distinctions; it is not a legal certification. Unsupported correspondence and production actions remain unavailable. The service-backed reader explicitly reports missing project/run/individual dataset version identifiers and due dates rather than inventing them. Viewer access loss clears the displayed record when current authorization is checked; previously seen/downloaded information cannot be recalled from the viewer.

#83 runtime deployment, durable service integrations and owner decisions remain with Session 1. Their absence is not relabeled as a failed design interaction or simulated service success.

Pages preview and hosted revision verification are recorded separately when available; this local execution alone does not establish a hosted preview pass or issue closure.

## Current-main integration and selected-result boundary

Session1's integrated design queue through main **e7e032f64eb2a83017abb9adf0e382b35ff8b0f3** is preserved. Governance candidate **5e61a0be** adds one boundary correction: opening `/governance?run=RUN-2292&model=MDL-0007&compare=RUN-2291&source=demo` keeps that cash-run journey and says no governance case is linked. It does not display GOV-0019's different sample model as if it concerned the selected result. Opening the separate GOV-0019 case requires an explicit link. Missing/repeated/persisted/unknown context remains unavailable without default-run or sample fallback. The reader is still the authorized route for persisted records.

Actual integrated verification: **122 passed,0 failed/skipped; typecheck/build passed; lint0errors with the same existing pages-entry warning**. Outputs retained as `integrated-*-output.txt`. Connected Chrome on the production build checked the selected-run boundary at390 and reran case evidence→independent approval→authorization→policy-stale history at1440/1024/390. Earlier approval stayed visible; focus landed on the stale heading; no page overflow. See `integrated-browser-results.json` and `selected-financial-result-390.jpg`. No API or shared production schema changed. Earlier full journey/access-loss observations remain separately attributed to their tested component revisions.

The first published head e13df2c5 completed15GitHub checks successfully with10conditional skips and0failures. Its native Pages deployment766b220e-cb43-4c1c-a56c-00f1f285768e (https://766b220e.gefi-1ns.pages.dev) remained queued; initialize/clone/build/deploy had not started. This is provider publication pending, not a browser/UI failure or passed hosted test. A refreshed Pages identity is recorded on the PR after the integrated head publishes. Issue#104 remains open pending hosted acceptance and verified main integration; #83 backend implementation is not used as an extra design blocker.

## Final reader scope and policy disclosure

Final UI revision **8dac4e95** includes3fb0cc43: current policy/monitoring/manifest/dataset/evidence identities are inspectable separately from submitted identities, the visible blocker says when the policy differs, and audit event IDs remain inspectable. An `approved` packet with contradictory current evidence is rejected rather than shown as current approval. The service reader's shell now says **Per-record scope / Read only · no execution**, instead of the unrelated shared Paper default; the sample case says **Research-only example**. Neither label establishes a grant or execution.

Final production build:122tests passed, typecheck/build passed, lint0errors/one existing warning; retained integrated output files updated. Actual Chrome re-read current authorized and policy-stale API records at1440/1024/390: exact awaiting-execution text, runtime next actor, original decision preserved, current policy identity available by keyboard disclosure, correct shell scope and no page overflow. `final-reader-results.json` records this readback; `final-case-390.jpg` shows the blocked case's first-screen answers. No backend gap or production capability was silently implemented or simulated as real.

## Additional identity and service recovery

The same final UI8dac4e95 was exercised with two additional failures from the **actual API handlers**, using the dedicated fixture's new controls. Expired synthetic identity claims returned401 `unauthorized`; an injected exception in only the fixture evidence adapter returned503 `evidence_adapter_unavailable`. At1440/1024/390, normal form refresh showed the appropriate sign-in/service-retry instruction, cleared the authorized record, focused `Review read outcome` and had no page overflow. Restoring the synthetic identity/adapter immediately and retrying recovered the original authorization as **Authorized, awaiting execution** at each width. No real credential, identity provider, external service or shared grant changed. The fixture's scoped ESLint check passed; UI source/build was unchanged. See `identity-expired-results.json`, `adapter-outage-results.json`, `service-restored-results.json` and corresponding390screenshots.

Additional controls are POST `/__fixture/expire-identity`, `/__fixture/fail-evidence`, and `/__fixture/restore-service` on the loopback fixture only. The API fixture was left restored after the checks.

## Complete #104 design acceptance audit

UI revision **6f76cdf1** finishes the original design criteria. All **123 tests pass**, with typecheck/build pass and lint0errors/one existing warning. This supersedes the earlier122-test UI revision; earlier evidence remains historical rather than being relabeled.

| Criterion | Implemented and actually observed |
| --- | --- |
| 1 · functional intent and distinct access/error states | Explicitly simulated missing profile, wrong organization, no permission and service failure each identify their own recovery owner. Enter opens each state, removes case contents, focuses its heading and returns focus to the starting case after restoration. The real API deliberately combines several causes as403membership_required, so the live reader stays generic rather than inventing a diagnosis. Actual401/403/503 and restored service retry are separately evidenced above. |
| 2 · version, use, authority and evidence binding | Case header and technical disclosure bind the sample model/version/run/artifact/dataset/use/policy/jurisdiction. Service reader checks exact scope hash, version/artifact/organization/independent reviewer and release bindings; missing project/run/dataset-version IDs remain explicit. Selected cash-run entry never becomes the unrelated sample case. |
| 3 · finding ownership and closure | G-1 has author/custodian, independent finding owner, sample due date, evidence remediation, reassessment and closure criteria. Policy changes invalidate current use without erasing earlier decisions. Service finding due dates not supplied by its response remain unavailable. |
| 4 · source and applicability | Original policy/law/contract references preserve type, version/effective date, applicability and required evidence. Added source-reference/owner/supersession explanations explicitly identify missing documents/URLs/owners. Certification/guidance have no supplied records; none is invented or presented as compliance. All are draft reference examples. |
| 5 · connected case | Missing training permission → blocked research release → new evidence → independent research-only approval → separate authorization/not_executed → changed policy/stale decision → reassessment. Earlier decision and original scope retained. |
| 6 · responsive and keyboard | Fresh Chrome task tab checked **actual** innerWidth1440/1024/390 and height1000 before each run. Success and all four recovery states had no page overflow. Named focusable queue/policy tables are now covered by the shared table-region guard; the governance deferral was removed. Header Standards link reveals the original-reference disclosure. ArrowRight scrolls the policy table at1024and390 while the page remains bounded. |
| 7 · success and recovery execution | Complete case and four distinct recovery states rerun at every measured width on6f76cdf1. Exact focus and widths retained in complete-case-results.json/distinct-recovery-results.json. Actual service reader200/401/403/503 tests retain their separate API-fixture provenance. |
| 8 · scoped capabilities | Page-local actions and actors are explicitly simulated; service reader is read-only and separates current rights, historical approval, authorization and execution. No legal opinion, real organization change, runtime action, external message, payment, production privacy/proof/hardware guarantee or live evidence is manufactured. |

The browser reconnection left the old reused tab at its prior390width despite viewport requests. This was caught before publishing these additional observations; the final added-state/table results were rerun in a fresh task tab, asserting actual dimensions. The earlier saved authorized/job screenshots independently have the correct1440/1024/390JPEG dimensions. The discarded unmeasured trial is not used as evidence. `complete-authorized-*.jpg`, `recovery-*-*.jpg`, `policy-catalogue-keyboard-*.jpg` and `complete-blocked-390.jpg` capture the final measured execution. Catalogue region sizes were771/771px at1440,592/725px at1024 and286/640px at390 (client/scroll width); keyboard scrollLeft increased at narrow widths. No Chrome errors observed.

This is a complete labeled-design/reader candidate, not verified production governance execution. Remaining delivery gates are the exact-head Pages browser check, integration to main and issue-state readback. #83 remains with Session1; unknown live bindings and unsupported services stay disclosed and do not turn a sample action into production acceptance.
