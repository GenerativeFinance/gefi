# Platform secrets inventory

Work item OPS-02 ([#1282](https://github.com/GenerativeFinance/gefi/issues/1282)). Built from main `7ea8ec55` on 14 December 2026.

**This file holds names only.** No value may appear in the repository, container images, logs, CI caches, client bundles or the database. A value found in any of those places is a leaked credential; handle it under [incident response](../operations/incident-response.md#leaked-credential).

- **Target store:** the ADR-0002 column stays blank until [#1256](https://github.com/GenerativeFinance/gefi/issues/1256) decides it.
- **Rotation interval:** reads "not set" until [#1283](https://github.com/GenerativeFinance/gefi/issues/1283) sets one. Neither is decided here.
- **Owner role:** names a role, not a person. The roles are proposed and not yet confirmed by the owner.

## Secrets

| Secret | Read by | Current store | ADR-0002 target | Owner role (proposed) | Rotation interval | What breaks on rotation | Where the value may appear |
|---|---|---|---|---|---|---|---|
| `GOOGLE_OAUTH_CLIENT_SECRET` | Web, [`runtime-bindings.ts` L3](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/web/src/lib/runtime-bindings.ts#L3) | Cloudflare Pages project `gefi`, Production encrypted secret ([`infra/pages/README.md` L118-L124](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/infra/pages/README.md#L118-L124)) | | Platform owner | not set | The browser session key is derived from it ([`google-session.ts` L44-L52](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/web/src/lib/google-session.ts#L44-L52)), so every signed-in session ends. The Google client must be rotated at the same time. | Pages secret binding at runtime only |
| `API_ACCESS_CLIENT_SECRET` (with its identifier, `API_ACCESS_CLIENT_ID`) | Web, [`runtime-config.mjs`](../../apps/web/runtime-config.mjs); sent only to `API_INTERNAL_URL` | None; needed when the API is behind a Cloudflare tunnel (#1283) | | Platform owner | not set | The web application cannot reach the API until it has the new token. | Server environment and the request header to the API; never in a client bundle, response or log |
| `GITHUB_OAUTH_CLIENT_SECRET` | `gefi-auth` Worker, [`auth/src/index.ts` L4,L18](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/infrastructure/cloudflare/workers/auth/src/index.ts#L3-L6) | Worker secret | | Platform owner | not set | GitHub sign-in through `gefi-auth` fails until the GitHub OAuth app and the Worker are updated together. [#1272](https://github.com/GenerativeFinance/gefi/issues/1272) keeps GitHub for development only (owner decision on #1256, 23 December 2026); staging and prod ignore this secret, so do not set it there. | Worker secret binding at runtime only |
| `DATABASE_URL` (includes the database credential) | API, [`runtime-config.ts` L34-L35](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/api/src/runtime-config.ts#L34-L35); `runtime.ts` | API process environment; no hosted store is provisioned | | Database operator | not set | The API cannot connect until it restarts with the new value. Under [#1274](https://github.com/GenerativeFinance/gefi/issues/1274), the application, migration and operator roles each get their own credential. | API process environment only |
| `AUDIT_CHAIN_DATABASE_URL`, `EXIT_DATABASE_URL`, `RESTORE_CHECK_ADMIN_URL`, `RECOVERY_DATABASE_URL`, `SERVICE_REPORT_DATABASE_URL`, `TOKEN_ALLOWANCE_DATABASE_URL` (each includes a database credential) | Operator commands: [`audit-chain-cli.ts`](../../packages/db/src/audit-chain-cli.ts), [`tenant-exit-cli.ts`](../../packages/db/src/tenant-exit-cli.ts) and [`restore-check-cli.ts`](../../packages/db/src/restore-check-cli.ts). The last three names belong to commands under review in #2154, #2211 and #2231 | None; the operator sets it for one command | | Database operator | not set | Nothing; it is read when a command starts. | Environment of one command; never in its arguments, output or logs. These roles read every organisation, and `RESTORE_CHECK_ADMIN_URL` can create databases |
| `DATABASE_URL_MIGRATOR` (includes the credential of `gefi_migrator`) | The staging job `gefi-staging-db-migrate`, as its `DATABASE_URL` ([`runtime.tf`](../../infra/staging/runtime.tf)) | None; staging is not provisioned | | Database operator | not set | Migrations fail until the new value is stored. | Job process environment; never in logs |
| `DATABASE_URL_ADMIN` (includes the credential of the database administrator) | The staging job `gefi-staging-db-setup`, as its `DATABASE_URL` ([`runtime.tf`](../../infra/staging/runtime.tf)) | None; staging is not provisioned. Destroyed after setup | | Database operator | After each use | Nothing; it is needed only for setup. | Job process environment; never in logs |
| `TUNNEL_TOKEN` | The staging tunnel container ([`runtime.tf`](../../infra/staging/runtime.tf)) | None; staging is not provisioned | | Platform owner | not set | The staging API is unreachable until the tunnel restarts with the new token. | Tunnel process environment; never in logs |
| `GEFI_CALCULATION_WORKERS` (JSON that includes the token of every worker and supervisor) | API ([`calculation-jobs.md`](../operations/calculation-jobs.md)) | None; no worker is provisioned | | Platform owner | not set | A client that still sends the old token is refused. Change it together with the two values below. | API process environment; never in logs |
| `GEFI_WORKER_TOKEN`, `GEFI_SUPERVISOR_TOKEN` | The calculation client on the worker's host, [`client.py`](../../services/calculation-supervisor/client.py), which removes them from its own environment at start | None; no worker is provisioned | | Platform owner | not set | That host takes no jobs until its client restarts with the new tokens. | Client process environment and request headers to the API; never an argument, never in logs |
| `CONTACT_WEBHOOK_URL` (the URL is the credential) | Web contact form, [`contact/actions.ts`](../../apps/web/src/app/(public)/contact/actions.ts) | Web server environment | | Platform owner | not set | The contact form returns `unavailable` until the new URL is set. | Server environment only; never in a client bundle |
| `CLOUDFLARE_API_TOKEN` | CI, [`deploy-cloudflare.yml`](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/.github/workflows/deploy-cloudflare.yml) | GitHub environments `cloudflare-staging` and `cloudflare-prod` ([`SECRETS.md`](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/infrastructure/cloudflare/SECRETS.md#L19-L29)) | | Repository administrator | not set | Worker deploys fail until it is replaced. | GitHub environment secret, masked in logs |
| `CLOUDFLARE_ACCOUNT_ID` (identifier; treated as restricted) | CI, `deploy-cloudflare.yml` | GitHub environments, as above | | Repository administrator | not set | Nothing, unless the account changes. | GitHub environment secret |
| `GITHUB_TOKEN` / `GH_TOKEN` | CI scripts, `ci/actions_baseline.py`, `ci/artifact_inventory.py` | Issued per run by GitHub Actions | | Repository administrator (workflow permissions) | Per run (issued by GitHub) | Nothing; issued per job | Runner environment only, masked |
| `GEFI_CASH_DATABASE_URL`, `GEFI_VALUATION_BROWSER_DATABASE_URL`, `GEFI_DURABLE_NATIVE_DATABASE`, `GEFI_NATIVE_ARTIFACT_DATABASE`, `TEST_*_DATABASE_URL`, `AUDIT_FIXTURE_DATABASE_URL` | Browser checks, conformance harnesses and tests | Disposable CI service containers with synthetic credentials | | S02 CI | Per run | Nothing; disposable | CI job environment; synthetic only |

## Non-secret configuration that controls security

These values are not secret, but changing them changes who can sign in or which tenant a process serves. Changes go through review in the same way as code.

| Configuration | Read by | Current store | Effect |
|---|---|---|---|
| `GOOGLE_OAUTH_CLIENT_ID` | Web; `gefi-auth` | Pages variable; Worker variable | Audience of Google ID tokens; part of the session-key derivation |
| `GITHUB_OAUTH_CLIENT_ID` | `gefi-auth` (`dev` only, #1256) | Worker variable | Selects the GitHub OAuth app |
| `AUTH_USER_AUDIENCE` | `gefi-auth` ([`wrangler.jsonc`](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/infrastructure/cloudflare/workers/auth/wrangler.jsonc)) | Worker `vars` per environment | API audience of minted tokens |
| `AUTH_ENVIRONMENT` | `gefi-auth` ([`wrangler.jsonc`](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/infrastructure/cloudflare/workers/auth/wrangler.jsonc)) | Worker `vars` per environment | Selects the accepted issuer set; unset or unknown fails closed |
| `GEFI_IDENTITY_AUDIENCE`, `GEFI_AUTH_ORIGIN`, `GEFI_IDENTITY_RELAY_SOCKET` | API identity relay and node identity | API process environment | Which verifier the API trusts, and with which audience |
| `ZK_VERIFIER_URL`, `QUANT_ENGINE_URL` | API, [`runtime-config.ts`](../../apps/api/src/runtime-config.ts) | API process environment | Which proof verifier and which calculation service the API trusts |
| `GEFI_ORGANIZATION_ID` | API, [`runtime.ts` L35-L40](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/api/src/runtime.ts#L35-L40) | API process environment | The single tenant the process serves |
| `API_INTERNAL_URL` | Web control proxy | Pages variable | Where the web forwards `/v1` calls and the session Bearer token |
| `GEFI_IDENTITY_ENVIRONMENT` | Web sign-in, API | Pages variable (web); API process environment | Selects the accepted-issuer list (#1272, #1273). Unset accepts only issuers every environment lists |
| `CONTACT_WEBHOOK_DEDUPLICATES` | Web contact form | Web server environment | `true` tells visitors that a repeat is safe. Set it only after the [contract](../operations/contact-request-contract.md) is tested on the real service |
| `GEFI_MODE`, `NODE_ENV` | API, web | Process environment, Pages variable | `production` is refused at start-up today |
| `POSTGRES_PASSWORD` in `platform/infra/docker/docker-compose.yml` | Local compose only | Committed demo value `gefi_demo_only` | Must never be reused outside local demo |

## Environment-read search

The table was built from the following search, run in the repository root at `7ea8ec55`. Tests, fixtures and Markdown are excluded.

```bash
git grep -nE "process\.env\.[A-Z_]+|env\.[A-Z][A-Z0-9_]+|os\.environ(\.get)?\(?\[?\"[A-Z_]+|getenv\(\"[A-Z_]+" -- platform infrastructure/cloudflare/workers/auth ':!*.test.*' ':!*test_*' ':!**/tests/**' ':!**/fixtures/**' ':!*.md'
git grep -ohE "secrets\.[A-Z_]+" -- .github/workflows | sort | uniq -c
```

- The first search found 109 distinct names. Those not listed above are ports, paths, run identifiers, feature flags or test harness settings that carry no credential: for example `PORT`, `GITHUB_SHA`, `WEB_TEST_URL` and `CHROMIUM_EXECUTABLE_PATH`.
- [`test_secrets_inventory.py`](../../ci/tests/test_secrets_inventory.py) repeats the search for the API, the database package and the services on every run. It fails on a name that looks like a credential or an address and is not in this file.
- The second search found only `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`.
- The transitional Workers and the Jekyll site are covered by [`infrastructure/cloudflare/SECRETS.md`](../../../infrastructure/cloudflare/SECRETS.md). The contract deploy keys listed there (`DEPLOY_KEY` and others) are read by no canonical platform component.
