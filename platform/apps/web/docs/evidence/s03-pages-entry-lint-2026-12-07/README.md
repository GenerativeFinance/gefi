# Pages worker default export — 7 December 2026

Refs #93, #95, #328. Source `ee9ad81616b3cae05b35f653aed46a237450c558`, based on main `cddfaed65ee985c0d26d6d5c905e970db0ca9d70`.

Current main anonymously default-exported the Pages entry object. Strict ESLint (`import/no-anonymous-default-export`, maximum warnings zero) exited 1. The fix assigns that same object to `pagesWorker`, then exports the binding. Fetch delegation and response security headers are unchanged. No workflow, backend, authorization or UI semantics changed.

## Actual checks

From `platform`, Node 24.22.3 / pnpm 10.33.3:

```sh
pnpm --filter @gefi/web exec eslint pages-entry.mjs --max-warnings 0
pnpm --filter @gefi/web test:runtime
pnpm --filter @gefi/web build:pages
pnpm --filter @gefi/web test:production
```

- Before: strict ESLint exits 1 with one anonymous-export warning.
- After: strict ESLint exits 0, zero warnings.
- Existing runtime checks: 4/4 passed.
- Actual production Pages build exits 0: Next production compilation/lint/types, OpenNext worker, Wrangler offline dry-run/minification and `.pages` packaging all complete. This is not a development-server result. Compiled worker digest/size are retained in `worker-digest.json`.
- Existing production HTTP compatibility: 3/3 passed (connected pages, legacy redirect, image handling). It starts a production Next listener; no browser automation or report/PDF route was exercised.
- `git diff --check` passed. No new test was written for this behavior-preserving binding change.

Full actual logs are alongside this file. Exact hosted Pages revision/navigation readback follows publication and is recorded in the PR without a documentation-only push invalidating the tested deployment. These checks do not claim authenticated hosted owner-API execution or complete design issue acceptance. `SHA256SUMS` excludes itself.
