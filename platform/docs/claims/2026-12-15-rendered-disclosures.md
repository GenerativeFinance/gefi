# Rendered public disclosures · 15 December 2026

Evidence record for S01-T18: what `/privacy`, `/programme` and two public model detail pages
(GF-M32 `vc-method-valuation`, GF-M64 `options-vol-arb-engine`) actually render at 1440 px and
390 px, on two builds, and whether each certification, compliance, privacy, capability, live-ness
or build-id string is backed by a source file on that build. This record changes no page and
claims no live capability. It is a local build observation, not a hosted run or a deployment.

## Builds

| Build | Commit | `.next/BUILD_ID` and page payload `b` | Notes |
|---|---|---|---|
| `main` | `49803a8932c1f57b92a8af2047cb36ede35c4fba` (15 Dec 2026, merge of #1399) | `49803a8932c1f57b92a8af2047cb36ede35c4fba` | |
| `pr1340` | `72a682bf88cdead0940182e16faaa58e259cb061` (head of #1340, S11) | `72a682bf88cdead0940182e16faaa58e259cb061` | merge base with `main` is `49803a89`: the only differences are #1340's 13 files |

Method, the same for both builds:

1. `cd platform && pnpm install --frozen-lockfile`, then `pnpm --filter @gefi/web build` (`next build`,
   the web part of `pnpm build` that `ci/run.py typescript` runs as `platform-build`). No
   `CF_PAGES_COMMIT_SHA`, `WORKERS_CI_COMMIT_SHA` or `GITHUB_SHA` was set, so `commitBuildId`
   (`apps/web/src/lib/site/build-id.mjs`) read `git rev-parse HEAD`.
2. Served with `GEFI_MODE=demo next start`. No owner API was running (`API_INTERNAL_URL` defaulted
   to `http://127.0.0.1:8787`, nothing listening). All four pages are prerendered (`○`/`●` in the
   build output) and need neither sign-in nor the API: every load returned 200, the browser made
   no API request (only same-origin `_rsc` prefetches), and there were no console errors or failed
   requests. Nothing below depends on data that was not available.
3. Driven with Playwright 1.63.0, Chromium 158.0.8127.88, `reducedMotion: reduce`. Checks at
   `deviceScaleFactor` 1: viewport 1440×900, and 390×844 with `isMobile` and touch. Full-page
   screenshots for people at `deviceScaleFactor` 2.
4. Local Node is 22.23.5; CI pins Node 24.22.3. `pnpm --filter @gefi/web test`: 979/979 pass on
   `main`, 991/991 on `pr1340`.

Hosted checks on `72a682bf` (read, not re-run): Platform / TypeScript success; Platform / Python
and Platform / Financial fixture conformance failure, which this session's brief records as
inherited from `main`.

## Findings at a glance

| Page | `main` 49803a89 | `pr1340` 72a682bf |
|---|---|---|
| `/privacy` security section | **Unbacked**: three "In progress" certification statuses, a "Self-assessed alignment" GDPR · EU AI Act card and a "one shared status list" sentence (#1288) | Backed: three "Not certified" rows read from `certifications.ts`, evidence `null`, #1254 cited |
| `/programme` capability truth | **Stale**: prints `Dec 9, 2026 · main 513a50c5` while built from `49803a89`; says "The web app has no sign-in form" while the header links to `/sign-in`; "Six routes" (#1288) | Backed: prints `build 72a682bf`, equal to the payload build id; sign-in row cites code and says no live check is recorded; "Ten routes" |
| GF-M32 detail | **Under-states**: "Not evaluated" although the register records the experiment `passed` (#1280) | identical to `main` (screenshots byte-identical) |
| GF-M64 detail | **Hides a failure**: "Not evaluated" although the register records the experiment `failed` and a registered study `passed` (#1280) | identical to `main` |
| Horizontal overflow at 390 px | none on any page | none on any page |
| Status by text, not colour alone | every status chip has a text label | same |
| Keyboard focus | every Tab stop shows an indicator | same |
| Heading order | one `h1` per page, no skipped level; workspace sidebar `h4`s precede the `h1` on `/programme` at 1440 px | same |
| Live-capability claims | none asserted; certification "In progress" is the only affirmative certification claim, on `/privacy` | none asserted |

## `/privacy`

Text is the same at 1440 px and 390 px apart from the header (links collapse into "Menu") and the
"Six questions" table, which at 390 px is shown as one card per activity with the same cells.

### `main` 49803a89, security section (`#security-status`)

Rendered text, verbatim:

```text
Security and certification status
GeFi holds no security certification yet. The table shows what is in progress, from one shared status list.
SOC 2 Type II · In progress · No report issued
ISO 27001 · In progress · Not certified
ISO 42001 · In progress · Not certified
GDPR · EU AI Act · Self-assessed alignment · Not an external certification
```

| String | Source on this build | Backed? | Owner |
|---|---|---|---|
| "GeFi holds no security certification yet. The table shows what is in progress, from one shared status list." | `apps/web/src/app/(public)/privacy/page.tsx:132` | No. No shared status list exists in `platform/`; the cards are literals at L134-L137 | #1288 |
| "In progress" ×3 (SOC 2 Type II, ISO 27001, ISO 42001) | `privacy/page.tsx:134-136` | No. The only matching statement in the repository is the root Jekyll file `_data/trust.yml:5-14` ("Observation window opened March 2026", "Stage 1 audit complete"), which cites no engagement, auditor, scope or date. A search of `platform/docs` and `apps/web/src` for an audit engagement, engagement letter or auditor finds only model-research text | #1288; wording decision #1254 (open, no owner answer) |
| "GDPR · EU AI Act" "Self-assessed alignment" | `privacy/page.tsx:137` | No dated, counsel-reviewed self-assessment is recorded | #1288, #1254 question 4 |
| "Not certified", "No report issued", "Not an external certification" | `privacy/page.tsx:134-137` | Accurate as negations | — |

### `pr1340` 72a682bf, security section

```text
Security and certification status
GeFi holds no security certification. No audit engagement, auditor or report is recorded for any of them. These cards are read from the certification list in lib/site/certifications.ts, as of 14 Dec 2026; its owner is the company owner, with legal counsel. Certification wording is an open decision (issue #1254).
SOC 2 Type II · Not certified · No audit engagement or report recorded
ISO 27001 · Not certified · No audit engagement or report recorded
ISO 42001 · Not certified · No audit engagement or report recorded
```

| String | Source on this build | Backed? |
|---|---|---|
| Section sentence | `privacy/page.tsx:133`, values from `apps/web/src/lib/site/certifications.ts:16` (as-of), `:18-23` (#1254, "open, not decided"), `:25` (owner) | Yes: it names the list the cards are read from |
| "Not certified" ×3, "No audit engagement or report recorded" ×3 | `privacy/page.tsx:134-137` mapping `certifications.ts:42-57` (`evidence: null`) | Yes. "Not certified" is stated because no record exists, not as a #1254 answer or applied default; `certifications.test.mjs` forbids "In progress" and any other status without evidence |

### Other disclosure strings on `/privacy` (identical on both builds)

| String | Source | Backed? |
|---|---|---|
| Status chips "Available", "Delivery not confirmed", "Demo data only", "Current session and configured service required", "Not available yet" | `privacy/page.tsx:27`, `:46`, `:59` on `main` (`:28`, `:47`, `:60` on `pr1340`) and the rows around them | Describe the activities; no certification or live claim |
| "Not confirmed yet · Privacy policy owner · as of 7 Dec 2026" (×11) | `apps/web/src/lib/site/pending-facts.ts:10` (as-of), `:13` (owner) via `PendingFact` | Yes: owner-pending facts with owner role and date |
| "Scope reviewed Dec 7, 2026" | `privacy/page.tsx:85` (`main`), `:86` (`pr1340`) | Hand-set review date in the page |
| "Example, once accounts exist · Proposed" | `privacy/page.tsx:123` / `:124` | Labelled as a proposal |

## `/programme`

A workspace demo page (`(workspace)/programme`), reachable without sign-in. Capability-table text
is the same at both widths. At 390 px the shell collapses the scope strip; see "Other observations".

### `main` 49803a89, capability truth

```text
Capability truth (Dec 9, 2026 · main 513a50c5)
Sign-in and sessions · Delegated to the deployment · The web app has no sign-in form. Access routes forward the credential the deployment supplies to the owner API, which checks identity and project membership; without one they show the signed-out state.
Owner API reads · Six routes · These routes read the owner API: five through the server-side proxy, and /workspace from the configured API address. […]
Durable persistence · Owner API only · […]
Integrated ZK proofs · Not integrated · No financial model run carries a proof. Verification shows Not integrated or Simulated pass.
Standalone FZKML example · Exists separately · […]
Payments, escrow, payouts · Not taken · […]
Live trading or execution · Unavailable · Research and paper environments only.
External messages · Contact form only · […]
Read from source on main, not from a running deployment. Sources are listed in lib/m8/capability-truth.ts.
```

| String | Source on this build | Backed? | Owner |
|---|---|---|---|
| "Dec 9, 2026 · main 513a50c5" | `(workspace)/programme/page.tsx:76`, `lib/m8/capability-truth.ts:30` (hard-coded) | No. The page was built from `49803a89`; its own payload build id is `49803a89…` | #1288 |
| "The web app has no sign-in form" | `capability-truth.ts:34-38` | No. `(public)/sign-in/page.tsx` exists (L10, L32), `lib/google-session.ts:5`, `:10`; the public header renders "Sign in" (`components/site/site-header.tsx:20`) on the same build | #1288 |
| "Six routes" | `capability-truth.ts:21-28`, `:44-47` | Stale: `capability-register.ts` holds owner-endpoint rows for four more routes (as #1340 shows) | #1288 |
| "Read from source on main" | `programme/page.tsx:84` | Not true of a build from any other commit | #1288 |
| "Live trading or execution · Unavailable" | `capability-truth.ts:86-89`, `sources: []` | A negation; no source file is cited for it | — |

### `pr1340` 72a682bf, capability truth

```text
Capability truth (build 72a682bf)
Sign-in and sessions · Google sign-in in code · /sign-in offers Google sign-in only at https://gefi.io with a configured Google client; elsewhere it says sign-in is unavailable. The session module keeps a one-hour encrypted session cookie, and in production mode the proxy forwards it to the owner API, which checks identity and project membership. No live sign-in check is recorded here; without a session, access routes show the signed-out state.
Owner API reads · Ten routes · These routes read the owner API: nine through the server-side proxy, and /workspace from the configured API address. […]
  (/workspace, /workspace/access, /workspace/models, /admin, /reviews/cash, /reviews/record, /reports/documents, /reports/scenario-narratives, /admin/activity, /workspace/datasets)
[the next six rows are unchanged from main]
Read from the source this page was built from (commit 72a682bf88cdead0940182e16faaa58e259cb061), not from a running deployment. Sources are listed in lib/m8/capability-truth.ts.
```

| String | Source on this build | Backed? |
|---|---|---|
| "build 72a682bf" and "commit 72a682bf88cd…" | `programme/page.tsx:10-11` (`force-static`, `buildIdentity`), `:81`, `:89`; `lib/site/build-id.mjs:38-41` | Yes: equal to `.next/BUILD_ID` and the payload `b`. A second build of the same commit with git unavailable (`GIT_DIR=/nonexistent`, random `BUILD_ID`) rendered "Capability truth (build unknown build)" and "…built from, whose commit is not known, not from a running deployment", so the fallback renders as specified |
| Sign-in row | `capability-truth.ts:52-65` | Yes: `sign-in/page.tsx:10` (origin `https://gefi.io` only), `:32` ("Google sign-in is unavailable on this deployment."); `google-session.ts:5` (`https://gefi.io`), `:10` (`SESSION_SECONDS = 3600`), `:57` (A256GCM-encrypted JWT); `control-proxy.ts:17-24` (production mode forwards the session). "production mode" names a code path; the row states that no live check is recorded |
| "Ten routes", reader list | `capability-truth.ts:26-37`, `:43-45` (`/admin` exception), `:66-74` | Yes, checked against `capability-register.ts` by `capability-truth.test.mjs` |
| "Live trading or execution · Unavailable" | `capability-truth.ts:109-116`, `sources: []` | A negation; still no cited source |

### Live-ness wording on `/programme` (both builds)

All are negations or rules, not claims: "A simulated success reads “Simulated pass”, never
“Verified”."; "Live — unavailable"; "Live stays unavailable with a reason until implemented and
authorised."; "No fake verified / compliant / paid / live". The design-brief sections also say
"Evaluation · Backtesting · Federations" and "Journey 2 — eligible ML / federated branch … FED-03
simulated run"; these are labelled simulated and sit on a workspace page, which #1290 counts but
does not lint.

## Public model detail pages

Both builds render byte-identical pages and screenshots (#1340 does not touch them). Text is the
same at both widths apart from the header menu.

### GF-M32, `/explore/models/vc-method-valuation`

```text
VC Method Valuation
Research specification · Not runnable · Not evaluated
This is a research specification, not a working model. There is no sample result yet, so none is shown, and no accuracy figure is claimed.
What it is designed to do: Implied pre- and post-money from exit assumptions and a target return, with sensitivity heatmaps over multiple, growth, timing, and required return.
Summary from the research write-up. It describes intended behaviour, not something you can use today.
Run · not available — Run is disabled because this model isn’t built yet.
Status: Availability Research specification · Output type Calculated result · Family Venture / Growth · Area Venture & Growth Capital · Reference GF-M32
```

### GF-M64, `/explore/models/options-vol-arb-engine`

```text
Options Volatility Arbitrage Engine
Research specification · Not runnable · Not evaluated
This is a research specification, not a working model. There is no sample result yet, so none is shown, and no accuracy figure is claimed.
What it is designed to do: Full implied-vol surface with model fits overlaid, a mispricing heatmap by strike and tenor, and Greeks shown alongside every flagged mispricing. Signals only.
Summary from the research write-up. It describes intended behaviour, not something you can use today.
Run · not available — Run is disabled because this model isn’t built yet.
Status: Availability Research specification · Output type Forecast · Family Trading / Arbitrage · Area Relative-Value & Arbitrage · Reference GF-M64
```

| String | Source (both builds) | Backed? | Owner |
|---|---|---|---|
| "Research specification" | `explore/models/[slug]/page.tsx:64`, `lib/site/inventory.ts:31`, `:91` | Matches the inventory | — |
| "Not runnable", "Run · not available" | `[slug]/page.tsx:65`, `:201` | Accurate: no public runner | — |
| GF-M32 "Not evaluated" | `[slug]/page.tsx:67` (fallback) | **No.** `docs/financial/model-evidence-register.json:1679` `evidenceState: experiment_passed`, `:1684` experiment `passed`, `:1693` reference study `passed`; `evaluation/GFM-EXPERIMENTS-S03.md:150` | #1280 criterion 1 |
| GF-M64 "Not evaluated" | `[slug]/page.tsx:67` | **No.** Register `:3260` `experiment_failed`, `:3265` experiment `failed`, `:3306` registered study `gfm64-dated-paper-hedge` `passed`, `:3318` `direction: experiment_failed_study_passed`; `docs/financial/experiment-coverage.md:153`. The recorded failure is not shown | #1280 criterion 2 |
| "This is a research specification, not a working model. There is no sample result yet…" | `[slug]/page.tsx:86` | Partly: no public sample exists, but the register records an evaluated experiment for both | #1280 (evidence sentence of the info panel) |
| "Run is disabled because this model isn’t built yet." | `[slug]/page.tsx:213` | Questionable: the register lists an admitted version for each (`:1701-1704` `vc-valuation-1.0.0`; `:3289-3292` `vol-arb-black76-residual-1.0.0`) | #1280 / #328 (copy; not in #1280's listed PR 1 scope) |
| Lead summaries | `lib/site/model-leads.json:86` (GF-M32), `:54` (GF-M64) | Intended behaviour, qualified by `[slug]/page.tsx:105` | #328 (guarded by `catalogue-claims.test.mjs`) |

No certification, compliance, uptime, real-time, production or live claim is rendered on either
model page.

## Accessibility checks (both builds, both widths)

| Check | Result |
|---|---|
| Horizontal overflow at 390 px | None. `document.documentElement.scrollWidth` = 390 = viewport on all eight 390 px loads; no visible element extends past the viewport outside an overflow container. At 1440 px `scrollWidth` 1425 is the client width beside the vertical scrollbar |
| Status by text | Every status chip has a text label. `/privacy`: `st` chips (amber "In progress" with a clock icon on `main`; neutral "Not certified" on `pr1340`). `/programme`: `chip` tones (`ok`, `wa`, `bad`, `inf`, `sim`, `ol`) always carry text such as "Failed", "Pending", "Unavailable". Model pages: three text chips. No status is conveyed by colour alone |
| Keyboard focus | Tab from the top of the page until focus cycles. Every stop has a visible indicator: public pages `outline: 3px solid rgb(79, 63, 224)`; workspace `outline: 2px solid rgb(179, 170, 255)`. The workspace search input has `outline: none` itself, and its wrapper shows the 2px outline through `.srch:focus-within` (`(workspace)/m8.css:134`). Stops: `/privacy` 41/47 (`main`, 1440/390), 42/48 (`pr1340`, adds the #1254 link); `/programme` 67/49 and 71/53 (adds four reader links); each model page 28/21 |
| Headings | One `h1` per page, no skipped level. `/privacy`: h1, h2 ×4, five per-activity h3 shown only at 390 px, footer h2 ×3. Model pages: h1, h2 ×3, footer h2 ×3. `/programme`: at 1440 px the sidebar's seven `h4` group headings come before the `h1` in document order (hidden at 390 px) |

## Other observations (no owner issue among #1254, #1280, #1288, #1290)

- At 390 px the workspace shell folds the scope strip into a closed `<details>` whose summary reads
  "Demo fixture · Paper · scope details". "Compute: Simulated", "Verification: Not integrated" and
  "Demo workspace · … Dimmed module controls are prototype-only and not connected." are visible at
  1440 px but one tap away at 390 px (`components/m8/shell.tsx:148-163`, `(workspace)/m8.css:240`).
  Shared navigation belongs to the UX session.
- Many inline links on these pages are 14 px to 20 px tall, below the WCAG 2.2 24 px target
  minimum unless the inline-text exception applies (also noted in #1340's own record for `/programme`).
- A hosted `pull_request` build sets `GITHUB_SHA` to the test merge commit, so `/programme` there would
  print the merge commit, not the branch head (`build-id.mjs:8-9` says so).

## Screenshots (not committed)

Full-page PNGs at `deviceScaleFactor` 2, named `rendered-<build>-<page>-<width>.png`, kept outside
the repository with the session's evidence. Width in pixels is twice the viewport.

| File | Size (px) | sha256 |
|---|---|---|
| `rendered-main-privacy-1440.png` | 2880×6398 | `c97e588480f7ca81016fc4e3add4f6fb9c52c9e43f516373ceefe440a12071ee` |
| `rendered-main-privacy-390.png` | 780×18306 | `4abb832518c6caaaf034130444a3e0fbe1c3f3435e3f2fca59e6fbac3430b737` |
| `rendered-main-programme-1440.png` | 2880×6254 | `fb0c24e481cc5687d71437ceef4e703447f2bd6881a4a2a31e2957ccefabf05d` |
| `rendered-main-programme-390.png` | 780×12862 | `151c414876ca67a8dc5e0c03d71f8c94acccfbd12f7caadf47cab986496a7759` |
| `rendered-main-gfm32-1440.png` | 2880×2972 | `b07d86cbe888a3f93ab60c774f14b13e7ba79013fe69c69e5b1fd5188e5986e4` |
| `rendered-main-gfm32-390.png` | 780×4362 | `1a215d1e6ad655504e9be360b7e2b49f09cc3c736ea1435b0ab34d6a8dac60ff` |
| `rendered-main-gfm64-1440.png` | 2880×2972 | `d7f0ff8cd7bda426867d1d858e2ff4666df765ff21366ea09c615fad63517a71` |
| `rendered-main-gfm64-390.png` | 780×4486 | `cdd58b212f153fa499c35bb45c4bc5eef846569bb4692b2a6c45d0ecc338c7e9` |
| `rendered-pr1340-privacy-1440.png` | 2880×6506 | `034157a16ee56d9eeb4338df28e55d6f712b78f1699fac1d1e24d628c0bc566a` |
| `rendered-pr1340-privacy-390.png` | 780×18274 | `a8bc44ebc2edf8d1b85652dffb587ea58b6891647eab895a26aaaac2fd1f81a8` |
| `rendered-pr1340-programme-1440.png` | 2880×6350 | `5009c8be787c63ed84c7e0f4a09c123bfdee72dfb1b374caf842a35fea850819` |
| `rendered-pr1340-programme-390.png` | 780×13226 | `4b3ecd960f2c022bed1120e93416a2192072743dadcbc64e5189c536511fef42` |
| `rendered-pr1340-gfm32-1440.png` | 2880×2972 | `b07d86cbe888a3f93ab60c774f14b13e7ba79013fe69c69e5b1fd5188e5986e4` |
| `rendered-pr1340-gfm32-390.png` | 780×4362 | `1a215d1e6ad655504e9be360b7e2b49f09cc3c736ea1435b0ab34d6a8dac60ff` |
| `rendered-pr1340-gfm64-1440.png` | 2880×2972 | `d7f0ff8cd7bda426867d1d858e2ff4666df765ff21366ea09c615fad63517a71` |
| `rendered-pr1340-gfm64-390.png` | 780×4486 | `cdd58b212f153fa499c35bb45c4bc5eef846569bb4692b2a6c45d0ecc338c7e9` |

What they show: the `main` privacy shots show four certification cards in one row at 1440 px
(amber "In progress" chips with a clock icon on SOC 2 Type II, ISO 27001, ISO 42001; a grey
"Self-assessed alignment" chip on GDPR · EU AI Act) and the same cards stacked at 390 px; the
`pr1340` privacy shots show three grey "Not certified" cards and the longer sentence with a link to
issue #1254. The programme shots show the dark workspace shell with the capability-truth table,
headed "Dec 9, 2026 · main 513a50c5" on `main` and "build 72a682bf" on `pr1340`. The model shots
show the three chips "Research specification", "Not runnable", "Not evaluated", the blue
"research specification, not a working model" notice and the disabled "Run · not available" button.
Model-page shots are byte-identical between the builds.

## What this record does not establish

It does not check a deployed site, a hosted build or a signed-in session; it records no owner
answer on #1254 and no applied default; it makes no accessibility conformance claim beyond the
checks listed; and it is not an independent human review.
