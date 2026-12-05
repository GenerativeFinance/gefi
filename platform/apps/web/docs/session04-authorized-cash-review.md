# Authorized cash result review and export (Session 04, #88/#82)

`/reviews/cash` connects the owner's scoped cash routes (#415) and the project model registry (#416):
authorized project → returned model version (`exactCash`) → recorded run → review request → current
decision → download of the approved bytes. The browser recomputes the SHA-256 of the received export and
requires it to equal the `X-Content-SHA256` response header, a freshly read review's `export.sha256` and
the run receipt; otherwise nothing is saved.

Recovery states (nothing is downloaded in any of them): pending approval (refresh status), access revoked
or expired at download time (values cleared; re-read current projects), sign-in required, stale review
(request a new one), rejected, integrity mismatch, unavailable service.

## Identity used in browser testing

**Fixture identity.** No provisioned login is wired into the web app yet (#61), so
`scripts/authorized-cash-browser-check.mjs` injects fixture bearer tokens per request. They are resolved
by a fixture verifier inside the real owner API (`createRuntime`) on PostgreSQL with the pinned Python cash
producer; seeding mirrors `packages/db/tests/cash-runs.test.ts`. API code is not modified.

## Run

```bash
createdb -h 127.0.0.1 -p 5544 -U postgres cash_ui   # any empty database
GEFI_MODE=demo API_INTERNAL_URL=http://127.0.0.1:4401 pnpm --dir platform/apps/web exec next dev --port 3219
```

```bash
CHROMIUM_EXECUTABLE_PATH=/path/to/chrome WEB_TEST_URL=http://127.0.0.1:3219 GEFI_CASH_API_PORT=4401 \
GEFI_CASH_DATABASE_URL=postgres://postgres@127.0.0.1:5544/cash_ui GEFI_CASH_PYTHON=/usr/bin/python3 \
pnpm --dir platform/apps/api exec tsx ../web/scripts/authorized-cash-browser-check.mjs
```

It runs at 1440px and 390px: open, request review, download while pending (recovery, no file), two
independent fixture reviewers approve, download and verify bytes, revoke the owner's grant and download
(recovery, values cleared, no file), restore and download the same bytes again. Results are written to
`results.json` with the run IDs, closing amounts, digests and the actions performed.

Scenario bindings for downside and upside (#418) are not on `main` yet; only the Base context is used.
