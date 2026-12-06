# Cash workflow: current-main acceptance and historical access correction

Route: `/reviews/cash`. Base main: `e7e032f64eb2a83017abb9adf0e382b35ff8b0f3`.
Tested product revision: `247dcaf24397f0658825d060aa626d20a36970f3` (the subsequent evidence commit changes no product code).
Existing #444/#466/#448/#535 calculations, edited-input binding, privacy answers and activation views are preserved.

## Actual environment and scope

Next.js 15.5.29 production build, Node 24.22.3, pnpm 10.33.3; local canonical Hono API, actual PostgreSQL **18.6**, Python 3.12 producer in `/private/tmp/s02-ci-python-pinned/bin/python`. API `127.0.0.1:3887`, Next `3886`, local identity/delay proxy `3888`, newly owned disposable database `gefi_s03_design_cash_fresh` on `3889`. The fixture uses synthetic identities, grants, dataset metadata and operator admissions. This is neither provisioned OAuth nor production deployment evidence. No shared or production database was changed.

The user explicitly approved admission of the fixture's v2 model/scenario policy and temporary revoke/restore of only its owner's portfolio grant. The original automatic rejection was respected until that approval arrived. All temporary grant revocations were restored. The committed interactive helper refuses any database destination outside this exact local fixture; it automates no browser interaction. Start with an empty database; seeding is deliberately not idempotent.

## Reproduced defects and correction

1. After an independently approved edit advanced the model to v2, a fresh reviewer selecting retained v1 saw `cash_context_unavailable` and no run buttons on main. `main-reproduction-reviewer-unavailable.txt/.jpg` retains the failure. Current execution discovery returns current admitted contexts, so it cannot be the gate for historical result review. The correction lists authorized project results separately from new-calculation availability. Each open still obtains the authorized run, artifact, explanation and reviews from the actual API. Run/list/project/model/scenario/receipt/version bindings must agree. The verified historical result supplies currency/precision, preventing a current policy from relabeling old monetary values. Missing display names are shown as exact model/scenario IDs.
2. Keyboard retry after access restoration left focus on BODY. The correction returns focus to the authorized project selector after the project read settles. The saved `recovered-focus-*.json` observations wait for the returned run controls, rather than sampling during the asynchronous read.

## Executed normal-UI journey

| Step | Observed outcome |
| --- | --- |
| Open six-period A, v1 | Payments 2,500.00 USD/month; closing 1,000.00 USD; artifact `76cf4638dc0b915f71e2e205bfbbaa247f799ee9b25bae7bbb9da86a4fc39351` |
| Owner proposes 3,000.00 USD/month with source | Change `15e06dc3-ec5b-46d2-85c9-ea056214f4c7`; historical result unchanged |
| Independent fixture model administrator approves; owner applies | Model v2; historical A remains v1, marked Stale, with used/current assumptions shown |
| Recalculate before admission | `cash_use_not_authorized`; no replacement result shown |
| Approved fixture operator admits v2; owner retries normal UI | New C `4076c828-b313-434d-bc21-2715fbeb0d87`, v2; payments 3,000.00 USD/month; closing **−2,000.00 USD**; Current |
| Request exact-result reviews | A review `9eced254-33aa-4473-9b35-c2f184b70631`; C review `ffb64a44-55c2-450d-a3af-ea77b5cc7b6f` |
| Two independent assigned reviewers decide through UI | First approval leaves Pending; second makes Approved for that exact run. A and C approved independently |
| Owner downloads A and C through normal buttons | Actual browser-saved files read independently from their exact expected Downloads paths; hashes, run IDs, manifests and inputs match their own receipts and actual export response headers. The current review's export digest also matches. See `saved-file-identities.json`, `verification.json`, and retained downloaded JSON |
| Revoke fixture owner grant before export | Real API returns `cash_project_permission_required`; financial values, reviews and contexts cleared; focus on Recovery; no new result download initiated |
| Restore original grant and keyboard retry | Authorized project/results return; focus on project selector; owner reopens correct C |

Historical A is `cfc3ecf2-d175-40fb-b786-2ff5c93da32f`; five-period B is `ec0f5ee8-3bae-4793-bb63-7551a4d16a6e`. `fixture-state.json` retains the actual seeded responses, real export status/bytes/header hashes and delay timestamps. `current-run.json` and `current-review.json` are fresh actual API readbacks after restoration.

## Timed switching and downloaded identity

The proxy held the next **actual API response** for 15 seconds; it did not manufacture results or approvals. A→B→A completed before release for review creation, reviewer decision and export. Immediate state and timestamps are in `*-aba-immediate.json`. A fresh read of A may legitimately show a durable review/decision already committed by the API; that is distinct from accepting the superseded mutation acknowledgment. B retained its own run/result and no A approval or export acknowledgment was attached to it.

Held export request: `15:18:58.934Z`; released `15:19:13.996Z`. A→B→A completed `15:18:59.608Z`. The exact expected synthetic file was absent both before and after release, and no Downloaded message appeared. A later deliberate normal-UI download saved that exact file successfully. The documented browser download-event waiter failed without producing a file; it is not counted as a successful download. Successful downloads used the normal button followed by an independent filesystem read of only the expected test file.

## Layout, keyboard and privacy evidence

Actual viewport width was asserted, not inferred from the resize request. At **1440×1000, 1024×1000, 390×1000**, current and historical results/inspector were usable; document scroll width equaled viewport width. Monetary tables retain their own keyboard-scroll region. Each current-result success and revoked-grant/retry recovery ran at all three widths. Enter opened the supporting evidence; focus moved into it; Enter on Close returned focus to its opener. After grant restoration and settled retry, focus was SELECT `portfolio` at every width. `current-layouts.json`, `approved-layouts.json`, `recovery-*.json`, `recovered-focus-*.json` and JPEGs retain observations.

Integrated #448 inspector matches receipt bytes, run/manifest, cited evidence receipt, and dataset snapshots for the selected result. Privacy and proof remain **not_run**; recipients, policy terms and processing location remain explicitly unknown on this base. Reviewers are not presented as recipients. Approval reasons/identities are absent from the result bytes. These checks do not upgrade S04 assurance claims; #567's separately bound policy-term UI still needs its own finishing evidence.

## Commands and results

Run from `platform` with the pinned Node/pnpm on PATH:

```sh
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
pnpm --filter @gefi/web build
```

Actual **116/116 tests pass**, typecheck passes, lint 0 errors/1 existing `pages-entry.mjs` anonymous-default-export warning, production build passes. The two new tests cover retained access with no current execution context, recorded JPY vs current USD precision, and crossed/missing project/model/scenario/run/version bindings. Actual browser/API observations validate rendering, authority refusal, delayed switching and focus, rather than treating these unit tests as browser evidence. Full command outputs retained alongside this record.

Interactive setup after starting a fresh owned PostgreSQL cluster/database:

```sh
GEFI_CASH_DATABASE_URL=postgres://gefi@127.0.0.1:3889/gefi_s03_design_cash_fresh \
GEFI_CASH_PYTHON=/private/tmp/s02-ci-python-pinned/bin/python GEFI_CASH_API_PORT=3887 \
pnpm --filter @gefi/api exec tsx ../web/scripts/cash-acceptance-server.mjs
GEFI_MODE=demo API_INTERNAL_URL=http://127.0.0.1:3887 \
pnpm --filter @gefi/web exec next start --hostname 127.0.0.1 --port 3886
```

Fixture-only actor setup uses `/_fixture/actor/{owner,modelAdmin,reviewerOne,reviewerTwo}` before returning to the normal UI. Operator endpoints are fixture controls, not product interfaces. Code review and exact Pages preview/landing→dashboard readback remain required for this new PR. This evidence supplies S01's browser portion for #88; it does not close S01's separate deployment or backend criteria, nor the entire #94/#96/#98/#101 design scope.
