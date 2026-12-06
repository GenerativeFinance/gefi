# S03 shell and first-use evidence — #95 / #492

Latest current-main route-style and exact-result checks: [6 December follow-up](route-style-2026-12-06/README.md). Original execution records below remain preserved.

Existing author `a10eb4cb7606d59194d7bdcf91e9841a289da2b9` is preserved. Current-main integration `53a04c3238d26efd00988ce5940478030a801918` has main parent `c29824404f29acb0d06474031d1862cc2760e7b2`. Initial task/scope implementation `2e3db224ea22f4902e7751f4ece83f478f7687ac`; exact financial navigation fix `f0dfc38f427ae6b289e268a6aee466228e92fbee`; final browser-tested source **`a4e5a71ae37d6b4fbff321d8c099b2c41e1d8bb9`**. Tested 2026-12-06 with connected Chrome/CUA against a local production Next 15.5.29 build.

## What changed

The existing first-use/resume and distinct Projects/Collaboration destinations remain. Phone scope details are collapsed by default, with the current project and Demo/Paper classification visible before the long detail stack; all four independent axes remain keyboard-expandable. The first-use primary task and resume card identify the fixture context. Old fabricated activity/member/notification counts were removed; live attention data stays unavailable. Missing account-state contracts have explicitly planned recovery guidance, not guessed backend diagnoses.

Two actual browser failures were corrected:

1. Contextual review kept a changed run, but sidebar Reviews opened bare `/reviews` and selected RUN-2291. A bounded financial-navigation helper now carries only model/source/run/compare between financial views. Unknown identities remain for explicit recovery; unrelated/private query data and nonfinancial routes never inherit them. Link-level Suspense preserves server-rendered surrounding pages. See `sidebar-before.json` / `sidebar-after.txt` and the focused unit tests.
2. Going to the service grant reader unmounted the workspace provider, losing a local analysis without reload. The existing demo-only provider now lives above route layouts. No authorization, credential or API review state was added to it. Before/after service-navigation evidence is retained. Full reload still deliberately expires local runs and offers recovery.

## Commands actually run

From `platform`, Node 24.22.3 / pnpm 10.33.3:

- `pnpm install --frozen-lockfile` completed before checks.
- `pnpm --filter @gefi/web test`: **73 passed, 0 failed**, after the exact-navigation fix. The prior integration passed 70 tests; three targeted regressions were added. See `unit.txt`.
- Scoped `pnpm --filter @gefi/web exec eslint` passed for shell/home/access/overview; final production build also validates all changed TypeScript/JSX. See `lint.txt`.
- `pnpm --filter @gefi/web build`: passed after the final provider move, including lint and type validation. See `build.txt`.
- CUA performed browser interactions; the author's standalone Playwright scripts were preserved but not rerun by S03.

## First-use, exact result and recovery

At 1440 / 1024 / 390 / 320, final document width equals viewport width. Home's primary task top is approximately 307 / 409 / 399 / 415 px, fully visible in a 900 px viewport. Fixture counts and mobile scope details begin closed. Current project remains visible. Keyboard Enter expands scope to show Data/Demo fixture, Compute/Simulated, Verification/Not integrated and Environment/Paper. Escape from a navigation link closes the phone menu and returns focus to its toggle.

Using the ordinary local sample: set A-03 growth to 3%, calculate, and obtain **`LOCAL-RUN-7ed93d80-e0eb-4e36-a764-cb6d86dff296`**, MDL-0007 v1.3 / ASM-0007 session revision 1. Actual closing cash is USD **−927,715**, runway **20** full non-negative months, first negative **September 2028**. These remain fictional deterministic model results. Sidebar Reviews and Scenario Studio, plus page-search Reviews, retained that run and comparison RUN-2292; exact URLs and selected options are in `navigation-identities.json`.

Home Resume names PRJ-014 / Atlas / model / assumption version / exact run. Navigating to `/workspace/access` and returning through M8 workspace preserves the same analysis; Resume opens its exact result. A full reload on that URL then explicitly says that run is unavailable in this session. Home offers Start with the local sample and does not resume another result. See `service-navigation-after.txt`, `reload-expired-run.txt` and `reload-home-recovery.txt`.

## Real supported API and clearly separated fixture failures

Local production web3267 is fronted by a loopback-only proxy3268. The existing public fixture bearer `gho_cashowner` is injected for the actual S01 Hono API at source `7ef2e09a479004f6dc97772e95758765c9eaa593` (#522), backed by PostgreSQL17.12. This is **not provisioned organization sign-in**, and healthy identity/grant/run responses are not mocked.

The reader returned organization11111111-1111-4111-8111-111111111111, role owner and permitted project `portfolio`. Selecting it rechecks the grant and labels the choice local/not saved. The new next action opens supported cash review, rechecks API project/version discovery, then reads actual run `62b675ee-cb67-4212-8149-6a4bc2403c0d`, Burn plan v2, closing **−2,000.00 USD**, **3165** result bytes, SHA-256 **`5da66b77845021e4a7473aca78e14f2506fb0aea53a5def7fe58ed436b2f0219`**. No export or financial transaction was performed in this check. Actual readbacks are adjacent.

Removing only the proxy's injected fixture identity produces the signed-out web state and hides the next action. Restoring it and pressing Check access again reads the actual grant again. A separate labelled **HTTP503 transport fixture** (not an observed owner-API outage) hides project selection/next action and recovers through a fresh healthy API check. The fixture was restored. No owner grant was changed. Both service selection and home were checked at all four widths with no horizontal overflow. Local landing → Demo workspace → Home also passed on the final source.

## Remaining acceptance gates

- Exact-head hosted Pages preview/deployed commit and landing-to-dashboard check remain pending; local production evidence is not hosted evidence.
- **Actual grant loss and recovery now passed after explicit user authorization on 6 December.** Only the disposable owner/project grant described below was temporarily revoked and restored. The real API returned no projects, the UI cleared its selection and next action, and fresh recheck/selection recovered access. Actual expiry and generic denied cases remain unexecuted; no expiry or organization membership mutation was authorized or performed.
- No-organization, missing-profile and invitation-expiry causes lack distinct accepted owner-API responses; they are labelled planned guidance. No project names are invented from service IDs.
- The full cash edit/independent-review/export flow and cash-specific service scope wording remain in existing #444, with its API dependency #522. This PR preserves separate UI ownership and does not duplicate those kernels/components.

Refs #95 / #94 / #96; no issue closure or merge is claimed. Final screenshots use `first-use-final-*`; earlier screenshots and before-state readbacks are retained as defect evidence.


## User-authorized real grant-loss check

The user explicitly authorized temporary revoke/restore only for local database `gefi_s03_cash_test`, organization `11111111-1111-4111-8111-111111111111`, project `portfolio`, fixture owner `22222222-2222-4222-8222-222222222222`. The existing fixture helper updates only that row's `revoked_at`. Before mutation, the real API confirmed the original active project. After revocation, `/v1/projects` returned `projectIds: []`; normal **Check access again** showed “Your previous project is no longer available in this session,” removed the next supported action and left only Select a project. The grant was immediately restored and the same API returned portfolio again. A fresh UI check/selection restored the action.

An independent 45-second watchdog restored/verifies the same grant even if browser control stalls; manual restoration occurred first. Its final `restoredAt` is the backup verification time, not a claim that the grant stayed revoked for 45 seconds. [API audit](authorized-grant-recovery/api-before-revoked-restored.json), [lost-access UI](authorized-grant-recovery/revoked.txt), [fresh recovery](authorized-grant-recovery/restored.txt), screenshots alongside. No role, expiry, other user, other project or production grant changed. Earlier automatic rejection was respected; this later action followed the user's specific authorization.


## Current-main integration refresh

Main `f33630fa06456e24970c66b054db2fc88f0b2188` integrated cleanly as `34e48e09f988495629122a619f1b2a43db2d95c2`. The shell/home/access/provider/navigation files were unchanged by this merge; the existing actual browser sources remain identified above. The integrated candidate passed 73/73 web tests and production lint/type/build. [Unit output](integration-unit.txt), [build output](integration-build.txt).
