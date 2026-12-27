# Browser checks in CI (#1230)

`platform/apps/web/scripts/` holds the web app's Playwright checks (`*-browser-check.mjs`). This directory holds the
harness and the inventory for running them. `.github/workflows/browser-ci.yml` runs steps 1 and 2 on pull requests that
reach the web app (the paths in `selection.py`); the nightly batches of step 3 are not wired. **Every part is
informational.** None of it gates a merge, holds a credential, or runs in `pages-verify.yml`. Promotion to
`Platform / Required` stays blocked: it is the owner's decision, and comes only after a 30-PR informational pilot
through #966.

The workflow builds once and uses that build for both steps. It uses the Chromium already in GitHub's `ubuntu-24.04`
image, so it downloads no browser. Google Chrome does not work: it no longer loads the extension that the 200% zoom check
uses. It does not yet run the browser checks a pull request edits, which `selection.py pr` can name.

| File | What it does |
|---|---|
| `preview-browser-smoke.mjs` | Step 1. Opens `/home` of a built preview and checks content only `/home` renders. Drives the shared search: no status before typing, "No matching pages" after typing, the status gone after clearing. It fails on any uncaught page error and on any same-origin `/_next/static/*.js` that does not load within its error window |
| `run-journeys.mjs` | Step 2. Runs the five PR journeys (a fixed list, not yet read from the inventory) against one build and one isolated demo-mode `next start`. Each journey gets its own evidence directory, counted assertions and an allowlisted environment. Writes `summary.json` and `summary.md`, including coverage |
| `count-assertions.mjs` | `node --import` preload that counts `node:assert` calls that passed and those that failed (caught ones included), and provides the deliberate-failure control |
| `locale-input-observations.mjs` | The input-contract observation (register T08) on `/models/builder` |
| `inventory.py`, `inventory.json` | Step 3. One row per browser check. `python-ci-tests` fails on a script without a row |
| `selection.py` | Which checks run: `pr` decides from the changed paths whether the browser job applies; `nightly` writes the informational coverage inventory and the batch matrix. Neither dispatches anything |

## Step 1: browser check of the built preview

From the repository root, build, serve the built `.pages` directory on loopback, then run the HTTP smoke and the browser
smoke. The evidence directory is any writable path; `$RUNNER_TEMP` in CI.

```bash
pnpm --dir platform install --frozen-lockfile && pnpm --dir platform --filter @gefi/web build:pages
```

```bash
cd platform/apps/web && ./node_modules/.bin/wrangler pages dev .pages --ip 127.0.0.1 --port 8788 --compatibility-date 2026-12-01 --compatibility-flags nodejs_compat --compatibility-flags fetch_redirect_error
```

```bash
node platform/infra/pages/smoke.mjs http://127.0.0.1:8788 && node platform/ci/browser/preview-browser-smoke.mjs http://127.0.0.1:8788 "${RUNNER_TEMP:-/tmp}/preview-browser"
```

`/ready` answering 503 `{"ok": false, "service": "gefi-web"}` fails neither smoke. The browser smoke does not read
`/ready`; the HTTP smoke accepts that exact 503 body.

**Error window.** Page errors and failed scripts are collected from navigation until the final check. The final check
runs after network idle plus a fixed 1 s settle period. If the network never goes idle within 10 s, that is recorded as
`networkIdle: false` in the evidence, not hidden. Errors after the window are out of scope.

**Recorded locally** on 14 Dec 2026, main `7ea8ec55`, Node 22.23.5, Chromium 1243 headless, `wrangler pages dev` 4.171.0:

| Build | HTTP smoke | Browser smoke |
|---|---|---|
| as built | pass (17 scripts, `/ready` 503) | **pass**, 6 assertions, 1.4–2.6 s |
| `/home` page chunk replaced by `throw new Error(...)` | **pass** | **fail**: `uncaught page errors: ["control: /home page chunk throws while loading"]` |
| `/home` page chunk deleted | fail (asset status 404) | **fail**: 404 recorded for the chunk, `workspace-main` landmark missing |

The throwing chunk still let the search interaction work, because the search lives in the shared workspace layout.
The page-error check, not the interaction, is what catches it. Both checks are needed.

### Viewports, keyboard and bounds (S02, 15 Dec 2026)

The smoke now runs three passes in one browser: `desktop` (1280×900), `phone` (390×844, touch) and `keyboard`
(reduced motion). Every pass checks that the page does not scroll sideways. The keyboard pass checks that the first
Tab stop is the skip link, reaches "Find a workspace page" within 12 Tab presses, types the query and clears it from
the keyboard, and checks that focus stays in the box. The only input is the fixed synthetic query `zz-no-results`.
Each step has a 15 s limit, and the whole run stops at 90 s. A failure names its pass.

**Recorded locally** on base `49803a89`, `next build` served by demo-mode `next start` on loopback, Chromium headless
shell 1243. This is not the `build:pages` bundle: that build failed locally on bundling `sharp` from a linked
`node_modules`, so `wrangler pages dev` was not tried.

| Build | Result |
|---|---|
| as built, 12 runs | 12 passes, 24 assertions (7 desktop, 7 phone, 10 keyboard), 2.6–3.1 s; search reached in 4 Tab presses |
| `/home` page chunk replaced by `throw new Error(...)` | **fail**: `desktop: uncaught page errors: ["desktop: control: /home page chunk throws while loading"]` |
| `/home` page chunk deleted | **fail**: `desktop: scripts that did not load: [... page-*.js status 400 ...]` |
| copy with `MAX_TABS = 2` | **fail**: `keyboard: "Find a workspace page" was not reached within 2 Tab presses` |
| chunk restored | pass, 24 assertions |

**Finding for the workspace shell's owner:** while `/home` streams in, the loading fallback and the page content both
carry `id="workspace-main"` for a moment (seen in 2 of 25 loads). Reading the landmark count at that moment made the
three-pass smoke fail intermittently (3 of 9 runs before the wait was added). The smoke now waits, within its step limit, for exactly one
landmark that is not the loading state. The duplicate id itself is not fixed here.

## Selecting runs (S02-T19)

```bash
python3 platform/ci/browser/selection.py pr --changes ci-results/changes.json --output "$RUNNER_TEMP/browser-selection.json"
python3 platform/ci/browser/selection.py nightly --previous last-nightly.json --output "$RUNNER_TEMP/browser-nightly.json"
```

- `pr` applies when a changed path reaches the web app (`platform/apps/web/**` except its docs and Markdown, the web
  API contracts in `platform/packages/schemas/**` and `platform/contracts/**`, this directory, `platform/infra/pages/**`,
  the platform manifests and lockfile, or the browser workflow). When it applies, it runs the preview smoke and the five
  journeys. Each edited url browser check also runs, up to 6. Any other edited check is listed with its reason. A
  missing, failed or unreadable changes report, or an event with no known range, applies everything.
- `nightly` lists the batches to run (`matrix`), the skipped scripts and why, scripts with no inventory row
  (`unlisted`, never counted as covered), rows whose script is gone, rows due for review, and the age of the previous
  report. A report older than 36 h is `stale`. Freshness is read from the previous report, never from the schedule.

The follow-up on this branch also requires the `/home` heading and the typed workspace overview, checks that the
"No matching pages" status is absent before typing and gone after clearing, and waits a fixed 1 s after network idle
before judging page errors.

## Step 2: five journeys

```bash
pnpm --dir platform --filter @gefi/web build
```

```bash
node platform/ci/browser/run-journeys.mjs --evidence "${RUNNER_TEMP:-/tmp}/journeys" --revision "$(git rev-parse HEAD)"
```

**What counts as a pass:**
- A journey passes only with exit 0, at least one assertion that **passed**, and no assertion that failed. A failure
  the check caught and swallowed still counts as failed.
- A bare `assert(x)` call is not counted, so counts are a lower bound.
- Where the counter has to rebuild an `assert.ok` failure message, the message says so.

**Exclusions and coverage:**
- A journey whose fixture input is unset, or whose named fixture file is missing, is listed as `excluded`, never as
  passed. The runway journey needs `TEST_RUNWAY_EVIDENCE` and `TEST_RUNWAY_EVIDENCE.artifact.json`.
- Every summary states coverage: "N of M selected journeys passed".
- `--require-all` makes any exclusion fail the run.

**Controls:**
- `--force-failure <journey>` makes that journey's first assertion fail and records which assertion. This is the
  deliberate-failure control.
- Forcing a journey that would be excluded is refused before anything runs.
- A forced journey that ends before any assertion is reported as `control-not-exercised`, and fails the run.
- `--api-down` points the runner's app at a closed port, and the summary says which journeys that cannot affect.
- `workspace-access` and `cash-export-scope` start their own `next start` on a random loopback port. Their summary
  rows say so instead of showing the runner's URL.

**Environment.** Journeys inherit only `CHILD_ENV`, the runtime variables Node, Playwright and Chromium need, plus
their own fixture inputs. They never see the runner's whole environment.

**Evidence scan:**
- Nothing a journey printed is shown before the scan. During the run, only each journey's state goes to stderr.
- The scan covers every evidence file and each journey's failure detail. It looks for token shapes and for the values
  of the env vars named in `GEFI_PRIVATE_ENV`.
- Compressed archives (`.zip`, `.gz`, …) and files over 50 MiB cannot be scanned as text, so they count as
  `unscanned` hits. Unvetted evidence is never reported as clean.
- A hit fails the run, names the file (never the value), and replaces that journey's summary detail with "withheld".

**Recorded locally** on 14 Dec 2026, main `7ea8ec55`:

| Journey | Synthetic run | Notes |
|---|---|---|
| `runway-workspace` | excluded | needs `TEST_RUNWAY_EVIDENCE`, a prepared #726 fixture receipt this runner does not create |
| `workspace-access` | **failed**, 42 assertions | `false !== true` at `workspace-access-browser-check.mjs:315`, focus after reload. It fails identically without the preload. Route to the owning page session |
| `cash-export-scope` | **failed**, 13 assertions | falsy at `cash-export-scope-browser-check.mjs:135`, focus on the recovery panel after a revoked export. It fails identically without the preload. Route to the owning page session |
| `comparison-outcome` | passed, 30 assertions | |
| `a11y-structure` | passed, 2 assertions | it collects findings and asserts once per pass |

- **Forced-failure control** (`--force-failure comparison-outcome`): the run failed with
  `deliberate-failure control: assertion #1 (assert.match) forced to fail`.
- **`--api-down`:** `comparison-outcome` and `a11y-structure` still passed. They read demo fixtures and never call the
  control API, and the summary now says so. `workspace-access` and `cash-export-scope` stop and disconnect their own
  fixture upstream internally, which `--api-down` does not reach. "API down makes the affected journeys fail" is
  therefore covered inside those two scripts, not by the runner.
- **Evidence scan:** no hits on any run.

**Re-recorded** on 15 Dec 2026, main `49803a89`, with the follow-up runner. Counts are now **passed** assertions.

| Run | Result |
|---|---|
| All five journeys | **failed**. Coverage: 2 of 5 passed, 1 excluded, 2 failed. `comparison-outcome` passed (30), `a11y-structure` passed (2), `runway-workspace` excluded. `workspace-access` failed (41 passed before the failure) and `cash-export-scope` failed (12 passed, failure at line 135), both still failing on main |
| `--force-failure comparison-outcome` | **failed**: `deliberate-failure control: assertion #1 (assert.match) forced to fail`; 0 passed assertions for that journey |
| `--force-failure runway-workspace` with no fixture | refused before anything ran (exit 2): "that journey would be excluded …, so the control could not be exercised" |
| `--api-down --require-all` (the two demo journeys) | passed, 2 of 2; both labelled "does not use the control API" |
| `--require-all` with the runway journey excluded | **failed**: 1 of 2 passed, 1 excluded |

- The evidence scan found nothing on any run.
- Only journey states were printed before the scan.

**Re-recorded** on 24 Dec 2026, main `f6d2c1396`, on the `build:pages` build. Three journeys failed, for three reasons:

- `a11y-structure` opened `/community`, which has no page. Its route list came from folder names. It now uses folders
  that hold a page, so it reads `/community/groups` instead, and it fails if a route does not answer 200.
- `workspace-access` passed all 305 assertions, but two timeouts kept running after the event they waited for and failed
  later, unseen. They now stop.
- `cash-export-scope` found a real fault: a refused download does not move focus to the refusal. #1945 fixes it.

With the first two fixes and #1945, every journey passes.

### The runway fixture

`runway-workspace` needs a stored receipt and the API that serves it. `runway-fixture.sh` prepares both and runs the
command after it:

```bash
cd platform && ci/browser/runway-fixture.sh node ci/browser/run-journeys.mjs --require-all --evidence /tmp/journeys
```

It starts a disposable PostgreSQL 16 on loopback, runs the two phases of `runway-runs.test.ts` with a database restart
between them, and starts `gfm38-authorized-owner.mts`, the real API with a synthetic sign-in. It needs `initdb`,
`pg_ctl` and Python 3.12. The runner gives this journey its own `next start`, because the other journeys use an app
with no API. Without the fixture the journey is still excluded by name, and `--require-all` fails.

## Input contract by locale (register T08): observations

```bash
WEB_TEST_URL=http://127.0.0.1:3000 node platform/ci/browser/locale-input-observations.mjs "$RUNNER_TEMP/locale.json"
```

**Recorded locally** on 14 Dec 2026, main `7ea8ec55`, demo-mode `next start`, `/models/builder`.

- **Locales:** en-US, en-GB, de-DE and fr-FR. Every outcome was identical across all four.
- **Request:** the page sends no non-GET request; "Calculate local snapshot" runs in the browser.

| Field | Typed | Outcome in all four locales |
|---|---|---|
| A-03 growth (%) | `2.5` | accepted, read as 2.5% (calculated as 0.025) |
| A-03 | `2,5` | refused: "Enter a percentage as a number, such as 3 or 2.5 (meaning 3% or 2.5%)." |
| A-03 | `1,000` | refused, with the same message |
| A-03 | empty | refused: "Enter a percentage; this input cannot be blank." |
| A-03 | `-0` | accepted, read as 0 |
| A-01 opening cash (USD) | `1,000,000`, `1.000.000`, `1 000 000`, `1 000 000` (narrow no-break space) | refused: "Enter a plain number of USD, such as 400000." |
| A-01 | empty | refused: "Enter a USD amount; this input cannot be blank." |
| A-01 | `0`, `-0` | accepted |
| A-05 operating expenses / burn (USD) | `0`, `-0`, `400000.50` | accepted |

**What this shows, and what it does not.**
- **Recorded per case:** the typed input, the "Read as" line (percentage fields only), accepted or refused, the
  validation message, the resulting URL and any non-GET request.
- **One contract in every locale.** Across these 60 cases, the page applied one strict contract whatever the locale:
  ASCII digits, an optional `.` decimal and no grouping (`lib/m8/model-workspace.ts`, `parsePercent` and
  `parseInputs`). Every ambiguous form was refused, with a message showing the accepted form.
- **Assertions:**
  - An accepted percentage must show a parseable reading.
  - No reading is 10 times too large.
- **What the bound cannot judge:**
  - USD fields have no reading line, so the bound cannot check them. Their accept or refuse outcome is recorded.
  - A refused input has no reading to check.
- **Not observed:**
  - the calculated snapshot values;
  - any request payload (the page sends none);
  - downloaded units.

  The issue's "assert the request payload, the displayed result and the downloaded units" is therefore still open for
  this page.

**Findings for the owner of `/models/builder`, the financial-journey page and model session.** These are recorded, not
fixed here:

1. **The message does not name the comma.** de-DE and fr-FR users get a refusal for their natural decimal `2,5`, and
   the message does not say that the comma is the problem. A documented locale rule, or a message naming the comma,
   is the owner's choice. This is #1230 owner decision 4.
2. **Grouped amounts are refused in every locale,** including `1,000,000` in en-US. That is safe, but it is the most
   likely first input.
3. **Zero cash, zero burn and `-0` are accepted.** Whether zero cash or zero burn should warn, since a zero burn gives an
   infinite runway, is a model decision. This run did not record what the snapshot displays for them.
4. **Not observed here:** request payloads (there are none on this page) and downloaded units (this flow has no
   download). The export journeys cover units: `cash-export-scope`.

## Step 3: nightly batches (plan; not wired, and no inventory-driven runner exists yet)

`inventory.json` assigns every script:

- `pr-journeys`: the five above.
- `nightly-url-01` … `nightly-url-11`: at most twelve scripts each (121 in all on 15 Dec), which need only a served build.
- `nightly-self-hosted`: scripts that start their own fixture servers.
- No batch, with a named `skip_reason`: scripts that need a database, a Python service or another worktree.

Owners are `unassigned: owner decision on #1230` until the page and model sessions claim their rows.

- **Running (future work).** One nightly job per batch, serially within the batch, all from one build. Today
  `run-journeys.mjs` runs only its fixed list of five journeys. Reading a batch from `inventory.json` is a change still
  to be made, and nothing in this directory runs a nightly batch yet. Where a script supports it, vary
  the viewport, zoom, keyboard-only use, reduced motion and offline recovery.
- **Recording.** Each run records passed assertions, skips and owners per batch. `last_true_pass` is set only to the
  URL of a CI run of `GenerativeFinance/gefi` where that script passed. `inventory.py --check` refuses any other URL,
  including a local pass. `--check --verify-runs` also reads each run from the Actions API, and refuses one that did
  not complete with `success`.
- **Failure traces.** Upload the batch's evidence directory only on failure, and only after the evidence scan passes.
  A scan hit blocks the upload and names the file.
- **Freshness.** Report each batch's last successful run age from the Actions API, independently of the schedule, in
  the same way as `platform/infra/pages/sweep_age.py` for the preview sweeps.

## Wiring card for S02 (central CI): not done here

Blocked on #1230 owner decisions 2 (scope: every PR or fork builds only) and 3 (browser provisioning: may hosted
runners download a browser, or must they use one in the image?). When decided:

1. Add a job with `permissions: contents: read`, no secrets, no environment, and `timeout-minutes` within
   `workflow_bounds.py`.
   - Step 1 goes after `build:pages` in the unprivileged build job (fork builds) or the canonical web job.
   - Step 2 goes in a job for PRs touching `platform/apps/web/**`.
   - Use pinned `uses:` SHAs.
   - Never in `pages-verify.yml`.
2. Write the summaries to `$GITHUB_STEP_SUMMARY`, and upload evidence only on failure.
3. Replace `test_no_workflow_runs_the_harness_yet` in `platform/ci/tests/test_browser_harness.py` with a test that pins
   the job's permissions and steps.
4. Record the run time of each step from the first 30 informational runs. Promotion follows #966.
