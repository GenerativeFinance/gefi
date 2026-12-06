# Administration: effective access and release verification

Tested production source: `6241a625ff4b9a796c1137fbaea41cf3796792b4`, stacked on existing shell PR #492 head `71039793cf2d58a95fc6215f97a0be09335c140c`. Main was refreshed to `f288f0e60230c6ccb89cc669f473b22dd6f77818`; #492 remains open. Existing #488 implementation, historical observation JSON and shared workbench are preserved. Refs #112 #94 #96; this bounded slice does not complete #112's entire cross-module integration criterion.

Observed 6 December 2026 UTC / 7 December Europe/Istanbul using connected Chrome/CUA and measured 1440/1024/390 by 900. Browser build is not exposed by that surface and is not guessed. The source initially showed effective access correctly but the final public-site traversal exposed a real contrast defect; before/after evidence is retained separately.

## Changed behavior

- `/admin` starts with the existing actual access reader, returned user/organization IDs and workspace roles. It states explicitly that these fields do not provide project-role/permission lists or administrative authority. Sample account, identity and membership selectors are in a closed disclosure and cannot change the service user or grant.
- Administrative writes are unavailable. The old reference's fixed receipt, GitHub connection, credentials and settings no longer imply a current service action or saved configuration. Content moderation stays separate from model/data-rights approval. The original sample controls remain in their own closed disclosure.
- `/integration-review` retains its nine-operation register and dated historical observations. Governance is correctly a read-only submitted-record GET; current evidence and decision history stay distinct. A release guide links public landing, dashboard, current access and the authorized cash task, requiring exact deployment/revision/environment and result/download identities without claiming to execute those checks.
- Normal public landing → Demo workspace → Home → Administration reproduced a public `.card` stylesheet collision: white background `rgb(255,255,255)` under workspace text `rgb(241,243,252)`. The public card selector family is now scoped with `:where(.site)`, preserving specificity. Final access/register cards render `rgb(18,22,40)` with `rgb(241,243,252)` text. No shared workbench, portfolio, backend, schema or CI change.

## Actual API and authorization scope

The existing disposable PostgreSQL18.6 database is `gefi_s03_design_cash_fresh` at localhost3889. Organization11111111-1111-4111-8111-111111111111, owner22222222-2222-4222-8222-222222222222 and project `portfolio` are synthetic fixtures. `scripts/admin-access-acceptance.mjs` uses the canonical Hono runtime/repository and serves only real GET `/v1/auth/me` and `/v1/projects`. It neither migrates nor seeds, and refuses API writes. Its local proxy injects a fixture bearer identity; this is not an OAuth/browser-login or provisioned-hosted-runtime test. Only this explicitly authorized disposable fixture was used.

Actual trace: `actual-owner-api-trace.jsonl`, 94 canonical Hono/PostgreSQL GET responses at capture. It records route/status/time, no credential. The scoped grant helper revoked only the existing owner's `portfolio` row, then restored its original null revoked_at and unchanged permissions. Final audit records revoke21:32:50.272Z and restore21:33:14.444Z. The initial shorter window restored before the browser read and is retained as `initial-window-restored.json`; it is not counted as a passing loss case. No production permission changed.

## Actual journeys and recovery

At all three measured widths:

- Real200 reads and an explicit portfolio selection revealed the next supported cash-run link. Independent sample suspended/expired/removed states left actual access unchanged. Workspace/header demo roles are explicitly unrelated to that grant.
- Holding an actual200 response for8seconds immediately withheld prior private definitions, project selection and the next link. Fresh release restored current access; focus remained on Check access again.
- The actual temporary grant revoke removed portfolio and the next link. Fresh checks after restoration and explicit reselection recovered the same project. Focus remained on the check control during refusal; the final keyboard check moves from Check access again to Inspect authorized cash runs after successful recovery.
- Injected local transport503 and omission of fixture identity (real Next401) cleared private details and selection. Fresh checks after restoring the local mode recovered portfolio. These are accurately labelled fault injection/signed-out-fixture cases, not an observed owner outage or a deployed sign-in flow.
- Final corrected source repeats503 refusal at all three widths with no private definitions/next link, focus on Check access again, dark readable card, and document scroll width equal to viewport width.
- The release checklist and nine-operation register fit all widths, retain historical inventory closed, and preserve historical Failed dataset Back observations. Keyboard Tab from public landing link reaches dashboard. Normal checklist → dedicated access reader required a new explicit project selection and produced the supported cash-run link; no demo project was silently selected.
- Expanded historical reference tables remained within named keyboard-scroll regions: 771/771 at1440;592/640 at1024;286/640 at390. ArrowRight retained region focus and moved the overflow table from0→48 at1024 and48→128 at390. Final widths remained1440/1024/390. Reference receipt/connection/credential labels were inspected; no actual suspension or credential was created.

Full observed JSON/JPEG records are adjacent. `before-public-card-collision-390.jpg` is the observed defect, not a successful final screenshot. Earlier `release-checklist-*` and `historical-reference-*` files predate the card correction; use `final-*` and `corrected-*` for final visual/layout results. Final captured console errors: none.

## Actual commands

Node24.22.3 and pnpm10.33.3, from `platform`:

```sh
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
pnpm --filter @gefi/web build
```

160 tests passed, zero failed/skipped; typecheck, lint and production build passed. Lint retains the existing pages-entry.mjs anonymous-default-export warning. Full actual outputs are test.txt, typecheck.txt, lint.txt and build.txt. From apps/web, `pnpm exec eslint scripts/admin-access-acceptance.mjs scripts/admin-grant-recovery.mjs` passed (fixture-lint.txt).

Local runtime commands (pinned PATH used):

```sh
GEFI_CASH_DATABASE_URL=postgres://gefi@127.0.0.1:3889/gefi_s03_design_cash_fresh pnpm --filter @gefi/api exec tsx ../web/scripts/admin-access-acceptance.mjs
GEFI_MODE=demo API_INTERNAL_URL=http://127.0.0.1:4127 pnpm --filter @gefi/web exec next start -H 127.0.0.1 -p 4125
```

Browser used proxy http://127.0.0.1:4126. The fixture helper's mode file selects pass, actual-response hold, injected503 or omitted fixture identity. The separately authorized `admin-grant-recovery.mjs` has a45second maximum restoration timer, early-restore file, matching-revocation guard and permission-immutability assertions. It is not required for ordinary UI use and must not target another database.

## Remaining original issue criteria

The exact new Pages preview and final main integration need readback. This PR is stacked on #492 and must target main after that parent merges. No hosted owner session or positive administrative write is claimed.

#112 remains open: complete financial and eligible ML cross-module consistency, every-module responsive/keyboard/recovery acceptance, and original resource-linked support/security investigation, moderation appeal and durable administration contracts are not established by this bounded reader. The sample retains explicit unavailable controls and fixed-reference states. Dataset Back failure remains visible as historical evidence until #100 is independently resolved. Native zoom and screen-reader speech remain separate manual checks. No verification/compliance/payment/live execution/message receipt is inferred.
