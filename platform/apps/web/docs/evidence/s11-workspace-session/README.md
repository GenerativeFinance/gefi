# Workspace session lifecycle · #61

This extends the accepted staging handoff fixture from [#849](https://github.com/GenerativeFinance/gefi/pull/849) at exact head `40864e81b44e6192131c6ba6c3560c1b292cc134`. The extension reuses its local Next proxy, canonical Node application, PostgreSQL fixture memberships, Unix-socket relay, private auth Worker handler, and controlled GitHub HTTP. The browser carries an opaque HttpOnly session reference. The ingress resolves it and injects the app-specific bearer server-side only for the access read. The workspace read forwards the bearer to the owner API and returns private, non-cacheable identity and grant results. The expiry clock, renewal and logout endpoints, and sign-in destination are test-only issuer behavior.

## Observed

| Transition | Browser observation |
| --- | --- |
| Renew one second before the boundary | The fixture issuer rotated the HttpOnly reference. The next workspace check returned 200 and kept the already authorized project selection. |
| Check access at the new exact expiry | The workspace returned 401, cleared rendered user and organization IDs, project options, and the protected cash-run link. The workspace route showed its existing organization sign-in guidance. |
| Attempt renewal at expiry | The fixture issuer cleared the cookie and navigated to its own sign-in entry. Returning to workspace was still denied. |
| Restore a valid fixture session | Workspace returned 200 and required a new project selection. |
| Explicit logout | The fixture issuer invalidated the reference, cleared the cookie, and navigated to its sign-in entry. Reopening and reloading workspace returned 401, as did replaying the pre-logout reference. |

The [retained Chromium report](browser-observed.json) shows 20 workspace responses across 1440 and 390 px, 20 controlled provider calls and zero browser bearer requests. The separate API authorization and runtime tests collected 22 passes. The web access implementation was byte-identical to main `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`. The local production build was reused from `b6668945751fd9f0c6a6464bce054ff6821f5cb5` with local font responses. The only web product diff was the unrelated federation readiness component. Canonical API and private Worker source came from main.

## Reproduce with the exact dependency

Use an empty, disposable PostgreSQL 17 database ending in `_test` and installed Chromium. Build the web app with the locked workspace dependencies. From the repository root, graft the [test hooks](handoff.patch) onto a temporary copy of the exact #849 fixture. The PR leaves the existing outage and service-route fixture logic with its owner.

```sh
git fetch origin refs/pull/849/head
git show 40864e81b44e6192131c6ba6c3560c1b292cc134:platform/apps/web/scripts/workspace-session-browser-check.mjs \
  > platform/apps/web/scripts/workspace-session-lifecycle-runner.local.mjs
git apply --unidiff-zero platform/apps/web/docs/evidence/s11-workspace-session/handoff.patch
TEST_IDENTITY_BROWSER_DATABASE_URL=postgres://postgres@127.0.0.1:55483/identity_renewal_test \
  CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium \
  pnpm --dir platform/apps/api exec tsx ../web/scripts/workspace-session-lifecycle-runner.local.mjs
pnpm --dir platform/apps/api exec vitest run src/authorization.test.ts src/runtime-config.test.ts src/runtime.test.ts
rm platform/apps/web/scripts/workspace-session-lifecycle-runner.local.mjs
```

## Hosted acceptance

The canonical workspace provides the signed-out access state and keeps the user on `/workspace/access` with organization sign-in guidance. The repository has no approved browser issuer renewal endpoint, explicit logout endpoint or provider sign-in redirect for this route. Hosted verification requires the trusted staging ingress/issuer with approved entry, renewal and logout paths, a staging OAuth app and linked revocable user, a private verifier Worker and canonical relay with matching audience, a migrated PostgreSQL tenant with a project grant, and the web server's trusted owner API configuration. Use the [#849 operator handoff](https://github.com/GenerativeFinance/gefi/pull/849) for deployment bindings. The issue stays open.
