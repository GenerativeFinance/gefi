# Submitted governance review reader

Open **Read a submitted review** from Reviews and enter a submitted review UUID. The browser requests `GET /v1/governance/reviews/:id` through the existing same-origin control proxy. Session 01’s #322 owns the route and authorization. The browser keeps the service’s effective status, verifies the submitted scope hash, and accepts a recorded decision only when its review, organization, assigned reviewer, and scope hash match. Historical decisions remain visible when the service reports stale evidence. Changing the ID or starting a new read clears the displayed packet and cancels the earlier read.

The route identifies the organization, model version, artifact, manifest and dataset digests. It does not provide project, run, or individual dataset version IDs. The view is read-only. Browser login and project discovery, genuine evidence adapter configuration, complete project/run identity, and an authorized release/export path remain separate integration requirements.

The production build, lint, typecheck and 25 web tests passed. The browser test runs the production Next control proxy against Session 01’s actual Hono governance handlers from #322. It uses disposable in-memory rows, a trusted test identity adapter and synthetic evidence. It verifies independent author/reviewer authorization, immutable decisions, pending and approved records, stale records with retained decisions, independently failed proof and evaluation, revoked/unassigned/expired access, wrong scope digest, request replacement and retry. It verifies the bytes and digest of the reviewed artifact through the owner route and exercises denied retrieval after revocation. Playwright checked 1440, 768 and 390 CSS pixels plus native 200% zoom and keyboard access. Production OAuth, durable PostgreSQL, genuine proof or evaluation, and human screen-reader coverage were not exercised.

Build the frontend, set `GEFI_GOVERNANCE_API_WORKTREE` to a checkout containing #322 with its platform dependencies installed, then run the following with absolute paths. Set `CHROMIUM_EXECUTABLE_PATH` if the Playwright Chromium is unavailable and `ZOOM_CHROMIUM_EXECUTABLE_PATH` to Chrome for Testing for the native zoom check.

```sh
pnpm --dir "$GEFI_GOVERNANCE_API_WORKTREE/platform/apps/api" exec tsx \
  /path/to/frontend/platform/apps/web/scripts/governance-review-browser-check.mjs
```
