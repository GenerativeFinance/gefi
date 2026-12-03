# Local model version comparison

Open Startup Runway Tracker under `/models`, then select **Compare local version records**. The browser reads two `ModelVersion` JSON files and two `RunManifest` JSON files. It checks the shared schemas, both manifest digests, model/version and engine bindings, environment digests, and a common recorded tenant and project. No record leaves the browser. Public catalogue details still come from the checked-in registry.

Use the clearly synthetic cases in `scripts/fixtures/version-comparison.json` for repeatable checks. The comparison shows configuration, run parameters, dataset snapshots, source, engine, environment, numerical semantics, declared capabilities and referenced evidence IDs. Current capability, evaluation and review need authorized service responses.

The change summary points out which manifest changes call for a new calculation or evaluation and which policy, limit, capability or evidence changes need review. Each evidence reference stays bound to its original version.

The production build, lint, typecheck and 25 web tests passed. Playwright in Chrome checked 1440, 768 and 390 CSS pixels, keyboard traversal and activation, record replacement/reset, exact parameter strings, rejected scope and identity mismatches, rejected digest changes, and recovery. Chrome for Testing confirmed native 200% zoom, a 720 CSS-pixel viewport, and keyboard focus on the results table. Human screen-reader coverage and real API authorization were not exercised.

With the built application listening on port 3000, run `node scripts/version-comparison-browser-check.mjs` from `platform/apps/web`. Set `WEB_TEST_URL` or `CHROMIUM_EXECUTABLE_PATH` for a different preview or Chrome installation.
