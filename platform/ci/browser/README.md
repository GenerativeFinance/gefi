# Browser checks in CI (#1230)

`platform/apps/web/scripts/` holds the web app's Playwright checks (`*-browser-check.mjs`), and no workflow runs any of
them. This directory holds the harness and the inventory for running them. **Every part is informational.** None of it
gates a merge, holds a credential, or runs in `pages-verify.yml`. Promotion to `Platform / Required` stays blocked: it
is the owner's decision, and comes only after a 30-PR informational pilot through #966.

| File | What it does |
|---|---|
| `preview-browser-smoke.mjs` | Step 1. Opens `/home` of a built preview, waits for `main`, types in "Find a workspace page" and waits for "No matching pages". It fails on any uncaught page error and on any same-origin `/_next/static/*.js` that does not load |
| `run-journeys.mjs` | Step 2. Runs the five PR journeys against one build and one isolated demo-mode `next start`, each with its own evidence directory and counted assertions. Writes `summary.json` and `summary.md` |
| `count-assertions.mjs` | `node --import` preload that counts `node:assert` calls and provides the deliberate-failure control |
| `locale-input-observations.mjs` | The input-contract observation (register T08) on `/models/builder` |
| `inventory.py`, `inventory.json` | Step 3. One row per browser check. `python-ci-tests` fails on a script without a row |
| `selection.py` | Which checks run: `pr` decides from the changed paths whether the browser job applies; `nightly` writes the informational coverage inventory and the batch matrix. Neither dispatches anything |

## Step 1: browser check of the built preview

Serve the built `.pages` directory on loopback and run the HTTP smoke, then the browser smoke:

```bash
pnpm --filter @gefi/web build:pages
```

```bash
cd platform/apps/web && ./node_modules/.bin/wrangler pages dev .pages --ip 127.0.0.1 --port 8788 --compatibility-date 2026-12-01 --compatibility-flags nodejs_compat --compatibility-flags fetch_redirect_error
```

```bash
node platform/infra/pages/smoke.mjs http://127.0.0.1:8788 && node platform/ci/browser/preview-browser-smoke.mjs http://127.0.0.1:8788 "$RUNNER_TEMP/preview-browser"
```

`/ready` answering 503 `{"ok": false, "service": "gefi-web"}` fails neither smoke.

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

## Step 2: five journeys

```bash
pnpm --filter @gefi/web build
```

```bash
node platform/ci/browser/run-journeys.mjs --evidence "$RUNNER_TEMP/journeys" --revision "$GITHUB_SHA"
```

A journey passes only with exit 0 **and** at least one counted assertion. A bare `assert(x)` call is not counted, so
counts are a lower bound. A journey that needs a fixture the runner cannot create is listed as `excluded` with the
missing input, never as passed. `--force-failure <journey>` makes that journey's first assertion fail and names it:
this is the deliberate-failure control. `--api-down` points the runner's app at a closed port. The summary says which
journeys that cannot affect. After the runs, every evidence file is scanned for token shapes and for the values of
the env vars named in `GEFI_PRIVATE_ENV`. A hit fails the run and names the file, never the value.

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

**What this shows.** The page has one strict contract whatever the locale: ASCII digits with an optional `.` decimal,
and no grouping, in `lib/m8/model-workspace.ts` (`parsePercent`, `parseInputs`). A decimal is never read 10 times too
large. Every ambiguous form is refused, with a message showing the accepted form. That meets the issue's "ask the user
to correct the input" alternative.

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

## Step 3: nightly batches (plan; not wired)

`inventory.json` assigns every script:

- `pr-journeys`: the five above.
- `nightly-url-01` … `nightly-url-10`: at most twelve scripts each (118 in all), which need only a served build.
- `nightly-self-hosted`: scripts that start their own fixture servers.
- No batch, with a named `skip_reason`: scripts that need a database, a Python service or another worktree.

Owners are `unassigned: owner decision on #1230` until the page and model sessions claim their rows.

- **Running.** One nightly job per batch, serially within the batch, all from one build:
  `node platform/ci/browser/run-journeys.mjs`-style execution with the batch's scripts. The runner generalises by
  reading the batch from `inventory.json`; the five-journey list is its first batch. Where a script supports it, vary
  the viewport, zoom, keyboard-only use, reduced motion and offline recovery.
- **Recording.** Each run records passed assertions, skips and owners per batch. `last_true_pass` is set only to the
  URL of a CI run where that script passed. `inventory.py` refuses anything else, including a local pass.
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
