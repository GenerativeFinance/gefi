# Authorized cash: normal UI evidence

Refs #88, #82, #94, #96, #101. This is evidence for the bounded cash journey, not closure of those whole design issues.

See the [6 December main reconciliation](resumed-main/README.md) for the fresh integration run, exact current sources and retained browser-tool limitations. Earlier results below keep their original identities.

## Tested sources and runtime

- Original PR #444 head: `00a016a5bda24eb09b688dbd600b5e4ee3c15cfa`.
- Baseline integration with main, before the new response guards: `3565b181`.
- UI implementation: `6881b20e`; production build and responsive/reviewer/export checks: `91fb4ecf5a6e6a3cffdd9af9e1e5d3dcecd88f28`, incorporating main `8962b56b`.
- Proposal, independent input approval, apply and recalculation used the existing real owner API at the integrated baseline. The assigned `reviewer` role's cash read refusal was then reproduced and sent to S01. Final reviewer decisions, downloads, privacy inspector and grant recovery used S01's exact API revision `7ef2e09a479004f6dc97772e95758765c9eaa593` (#522), in a separate API checkout. No API policy change was authored in this PR.
- Node 24.22.3, pnpm 10.33.3, Python 3.12.16, PostgreSQL 17.12, Next 15.5.29. Disposable loopback PostgreSQL database `gefi_s03_cash_test`; real Hono routes, repository and Python cash producer. The production web build was served with `next start`, port 3217; the API on 4517.
- Chrome extension control through the Codex browser tool. All described product actions were actual UI controls. Fixture bearer identities were injected by a loopback-only test proxy on 3218. This was **not a provisioned login or a production deployment**. Actor changes, initial run creation, version admission, scoped grant setup/revocation/restoration and response delays were explicit fixture arrangements, not UI capabilities.

## Actual commands and results

From `platform`, with the pinned Node/pnpm toolchain:

```sh
pnpm install --frozen-lockfile
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web test:runtime
pnpm --filter @gefi/web exec eslint src/components/m8/authorized-cash-editor.tsx src/components/m8/authorized-cash-review.tsx src/components/m8/shell.tsx 'src/app/(workspace)/reviews/cash/page.tsx' src/lib/m8/authorized-cash.ts src/lib/control-proxy.ts
GEFI_MODE=demo pnpm --filter @gefi/web build
API_INTERNAL_URL=http://127.0.0.1:4517 GEFI_MODE=demo pnpm --filter @gefi/web exec next start --port 3217
```

Results: 69/69 web tests; 4/4 runtime/proxy tests; typecheck, scoped ESLint and production build passed. The runtime tests require permission to listen on loopback: the initial sandboxed attempt failed `listen EPERM 127.0.0.1`; the authorized rerun passed all four. Impeccable's scoped detector returned `[]`; visual review used the existing GeFi design system. Raw logs are retained alongside this document. The pre-existing Playwright browser harness was **not executed for this evidence**; the browser steps below were performed with the connected Chrome tool.

## Normal UI sequence at `/reviews/cash`

1. Selected authorized project `portfolio`, returned Burn plan version, and opened historical run `15a9a978-f28a-473c-8d62-0840f77c8a20` (A). Its six periods ended at 1,000.00 USD, payments 2,500.00 USD and threshold crossing in period 5.
2. Entered **3,000.00 USD** monthly payments and source **Board plan v2 · S03 normal-UI binding check**, then proposed change `38af6aff-422e-4b5a-a714-bcf0315430a9`. The UI converts decimal currency text exactly to integer minor units; it never sends a floating currency calculation or a numeric string to the recorded-assumption API.
3. The proposer attempted approval; the API refused `independent_reviewer_required`. The focused alert explained the independent owner/admin requirement. As the independent fixture admin, opened that same change ID and approved it through the form. As the proposer, reopened and applied it. The current snapshot became version 2, SHA-256 `17c805fc0ebfddd516b1b0fa52b9549466892c65e756177b8b6d99cd8191a1ed`. The admin's missing project grant was repaired in fixture setup and in the reusable fixture source; no production permission was weakened.
4. Historical A stayed version 1, displayed **Stale**, the before/after amount and source, and no passed recalculation yet. Its result bytes stayed unchanged. Calculating version 2 before operator admission returned `cash_use_not_authorized`; no new result was shown. After the fixture operator separately admitted version 2, the same UI retry created `62b675ee-cb67-4212-8149-6a4bc2403c0d` (C).
5. C is current version 2: six periods, 3,000.00 USD monthly payments, closing **−2,000.00 USD**, threshold crossing **period 4**. The explanation's pointers were resolved against the actual verified result bytes. The current run and original A use different manifests, input digests, snapshots and output digests.
6. Requested C's review from two assigned independent members using the form. Enter on Download while pending returned **Approval pending · nothing was downloaded**, 0/2 approvals, with focus on Recovery. After S01's reviewer read fix, both assigned reviewers opened and decided through their own normal UI. Historical A was also independently approved with its explicit historical scope.
7. Enter on Download saved C's actual JSON in Chrome Downloads; A's separate download was explicitly described as version 1 while the model is now version 2. The browser tool missed C's blob download event, so the saved file was located by its exact expected filename and independently verified. See [download-verification.json](download-verification.json) and the actual [current](download-current-v2.json) / [historical](download-historical-v1.json) downloads. Each file is byte-for-byte the fresh owner export; SHA-256 equals the response header, fresh approved review and run receipt. Current C: 3,165 bytes, `5da66b77845021e4a7473aca78e14f2506fb0aea53a5def7fe58ed436b2f0219`. Historical A: 3,181 bytes, `f536b6ce25764526869bbc99197087f1605303a8240a6015434795830e388b98`.
8. Revoked the fixture owner's project grant between display and Download. The actual API refused the export; the UI cleared result/review/version values and focused the access recovery. No additional file appeared. Restored the same grant, used **Retry after access is restored**, selected the returned version and reopened C; −2,000.00 USD and the same approved review were restored.

## Rapid switching

An additional five-period run B is `9f41fc8c-b6d5-41c5-b649-0747342eaebb`.

- **Before fix:** held A's real review POST response for 8 seconds, immediately opened B. B's result header incorrectly displayed A's review/status and recipient context. [Before DOM](before-delayed-review.txt), [before screenshot](before-delayed-review.jpg).
- **After fix:** held B's review response and opened A. A retained only its own review `cdcaf50e-2d3e-487b-8806-a07ebceeac66`; B's late response did not attach. [After DOM](after-delayed-review.txt).
- Held reviewer one's decision response for C, then opened A. A remained pending under its own review, with no false approved-decision notice. C's decision was durably stored and visible when C was reopened. [Decision DOM](after-delayed-decision.txt).
- Held C's approved export response, then opened A. After the response arrived, there was no new file and no late Downloaded notice on A. [File observations](run-switch-download-files.json), [export DOM](after-delayed-export.txt).
- Selection generation is checked in addition to run ID, so an A → B → A sequence also invalidates an earlier A request. This ABA case was source-reviewed; a separate timed browser execution of that case is not claimed.

## Integrated #448 privacy inspector and layout/keyboard checks

On C, the panel correctly binds project, registry version, run, manifest and output digest. It distinguishes recorded facts, browser checks and unknown recipients/terms/location. It reports proof `not_run`, privacy `not_run`; it claims no differential privacy, secure aggregation or zero-knowledge proof. Approved current review and the evidence record's original `review:unreviewed` remain distinct observations.

Enter on **Inspect supporting evidence** read actual scoped receipt/evidence routes and found all four checks matching: bytes, run/manifest, cited receipt, dataset snapshots. Focus moved into the inspector. Enter on Close returned focus to the opener. [Inspector DOM](privacy-inspector-current.txt). This confirms the #448 cash-result panel, not all of #101's specialist/imported-evidence, training, retention, deletion or runtime-verifier requirements.

Success and revoked recovery were inspected at **1440×900, 1024×900, 390×900**: document scroll width equals client width at each. The 390px cash table retains its own named, focusable 322px viewport over 640px of columns; ArrowRight focused and scrolled it by 40px. Long IDs and sources wrap. [Layout metrics](layout-metrics.json), `cash-current-{1440,1024,390}.jpg`, `cash-revoked-{1440,1024,390}.jpg`. Keyboard Enter exercised run opening, review submission, pending export recovery, inspector opening/closing, download and access restoration.

## Remaining gates

- S01 #522 must be integrated for membership-role reviewers to use this entire flow on main. No issue closure is claimed from an unmerged API dependency.
- A real provisioned login/deployment was not available; fixture identities are accurately attributed above.
- The exact PR head's Pages preview and landing-to-dashboard navigation must be verified after publication; local production browser checks do not substitute for hosted preview evidence.
- #82's broader model mutation/history, #94/#96 cross-journey consistency and the rest of #101 remain separate acceptance work. Growth/delay assumption editing is not exposed: the existing change-unit contract accepts currency but not the cash bindings' `ppm`/`days` units. Existing verified growth/delay inputs are preserved and validated on recalculation.
