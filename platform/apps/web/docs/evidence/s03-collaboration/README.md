# S03 collaboration evidence — #109 / #464

Latest hosted readback and keyboard correction: [6 December follow-up](hosted-2026-12-06/README.md). The original execution below remains historical evidence.

Author head preserved: `2d6cf6ad952ba140e9d9bc7a9f5a39e8396154f3`. Initial overview implementation: `ca8c996fc33c9c952193da253d3154c77ae2362b`. Final paragraph-layout correction: `8268c0528b337a1e70feb20bd478364e1a48f82a`. Local production checks use Next 15.5.29, Node 24.22.3, pnpm 10.33.3 and the connected Chrome/CUA browser on 2026-12-06.

## Route and identity

`/collaboration` retains the author's independent invitation and task forms, timezone conversion, per-project editor storage and exact-run draft review. The new overview is driven by that same selected fixture project. PRJ-014 is the fictional Atlas Runway Plan; PRJ-011 has no supplied analyses or members. No server identity is inferred from those names. A separate link opens `/workspace/access`, the current owner-API identity/grant reader.

Membership, dataset permission, financial review, federation participation and investment/license relationships remain distinct. Resource references have type-specific version/rights/expiry/cost disclosures and links to existing workspaces. No generic raw-data download, live membership change, server message, sent invitation, audit event or task assignment is claimed. Historical references do not prove current rights. Unsupported real service actions remain unavailable; explicit examples cover artifact loss/staleness, invitation states and upload failure.

## Commands and provenance

From `platform`: `pnpm install --frozen-lockfile`; `pnpm --filter @gefi/web test` (**77 passed, 0 failed**); scoped `pnpm --filter @gefi/web exec eslint` on the three changed files (passed); `pnpm --filter @gefi/web build` (production lint/type/build evidence in `build.txt`). Tests cover the existing independent invitation timezone/DST and scope guards; no replacement model calculation or production schema was introduced.

The initial test/build invocation started before installation completed and failed with missing dependencies/`next: command not found`. It was rerun after the locked install completed. A subsequent build caught one unescaped apostrophe in the new copy; corrected before the successful build. The author's standalone Playwright scripts were preserved, not executed by S03. Browser evidence below is actual connected Chrome/CUA, not recorded results reused as a current run.

## Actual success and recovery observations

- Discussion filled, Remediation empty, source RUN-2292: focus `task-remediation`, `aria-invalid=true`, description `task-remediation-help`. Discussion stays intact and `aria-invalid=false`; RUN-2292 stays selected. Inverse case focuses Discussion, preserves Remediation and marks only Discussion invalid. See `field-errors.json`.
- Blank invitation isolates its email error from both task fields. Valid reviewer@example.com / Reviewer / PRJ-014 review displays selected role, report/source-run scope, visibility and **2026-12-08 17:00 America/New_York = 2026-12-08T22:00:00Z**. Keep produces an unsubmitted invitation draft, with no email/token/permission claim. See `invitation-review.txt` and `retained-drafts.txt`.
- A source-linked task draft keeps RUN-2292 / MDL-0007 v1.3 / ASM-0007 v4 + A-03 override / Downside. It remains unsubmitted; no owner/due date/notification is invented. Kept drafts count reaches two (one invitation, one task), and refresh is explicitly documented to clear kept records separately from editor text.
- Switching to PRJ-011 closes the open review and shows empty recipient/source, no cross-project run. Returning to PRJ-014 restores the original editor text and RUN-2292. Revoked, expired and no-access examples block review, withhold member/resource previews and keep original editor text. Recovery requires active fixture access and a fresh review. See `scope-recovery.json`.
- Inaccessible/deleted/superseded/upload-failed/stale resource examples show precise limitations and a Return to frozen references recovery action. No replacement version, upload or delivery receipt is fabricated. Superseded discussion stays on its original model version. See `resource-recovery.json`.
- Invitation lifecycle selector was keyboard-opened and changed to revoked: visibly labelled status example, not a received/sent invitation or actual grant change.

## Layout and keyboard

1440 / 1024 / 390 at height 900 had no document horizontal overflow (`layouts.json`). Keyboard Enter exercised review, keep, resource recovery and disclosure. Tab moves Project → access, Discussion → Remediation; visible focus is captured in screenshots. Exact run/version helper text remains readable at 390 even when the native select label is shortened. An initial visual check found a flex paragraph splitting the access notice into columns; one correction restores normal text flow. Final confirmation screenshots are labelled separately.

## Current service-grant reader and navigation

Following the new link through the normal UI reached the real supported S01 Hono API at exact source `7ef2e09a479004f6dc97772e95758765c9eaa593` (#522), backed by the retained local PostgreSQL 17.12 fixture. A localhost-only proxy supplies the existing public `Bearer gho_cashowner` fixture identity; this is **not provisioned organization sign-in** and the API response is not mocked. The reader returned organization `11111111-1111-4111-8111-111111111111`, role `owner`, and project `portfolio`. Selecting it triggered the normal recheck and showed “Active project portfolio.” This does not rename PRJ-014, grant rights or submit an invitation. See `actual-api-grant-reader.txt` / JPG.

Actual project-grant revocation was **not executed**: automatic approval review rejected the temporary fixture owner permission change because that exact mutation scope had not been explicitly authorized. The separate fixture-dropdown revoked/expired/no-access cases above did execute. A specific user question remains pending for the optional real-API revoke/restore check; no safer alternative was used to bypass the rejection.

The exact-run contextual link opened `/reviews?model=MDL-0007&source=demo&run=RUN-2292`, showing MDL-0007 v1.3, ASM-0007 v4 + A-03 override and RUN-2292. Browser Back restored the source-linked discussion/remediation. A full reload likewise restored editor text but closed reviews; kept in-memory draft records are distinct. Local landing → Demo workspace → `/home` passed. Readbacks are adjacent.

Final paragraph correction confirmed `display:block` and 324 px width at 390 with no document overflow; see `collaboration-mobile-confirmed.jpg`. Initial screenshots are retained to explain the single visual correction, not presented as the final state.

## Remaining gates

The hosted Pages preview must be deployed, its exact commit verified and landing-to-dashboard navigation checked before issue closure. Current local source is not hosted-preview evidence. Actual offline browser execution has not been performed by S03; offline guard unit checks pass, and no real offline delivery is claimed. Real invitation/task/membership/message services are not connected. #109 remains open (Refs #109), with unsupported services explicitly scoped rather than represented by successful UI receipts.
