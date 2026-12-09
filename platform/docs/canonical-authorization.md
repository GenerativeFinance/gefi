# Canonical authorization component — s01 / Refs #58

This component is stacked on the `codex/s01/59-durable-persistence` branch. It does
not close #58: deployment integration with PR #210's private identity binding and
#69's Node runtime remains required, and new project/run/dataset routes need their
Session 02 contracts before authorization coverage can be claimed for them.

## Trusted interface and fail-closed defaults

`createApp(repository, organizationId, { mode: "authenticated", audience,
verifyIdentity })` accepts a **trusted server-side verifier adapter**, not claims
from an HTTP caller. `privateBindingVerifier(binding)` consumes PR #210's private
Cloudflare `fetch` binding, forwarding only Authorization to its fixed verification
path with manual redirects and a six-second timeout. The Node entry point consumes
this contract through an operator-controlled Unix socket (`GEFI_IDENTITY_SOCKET`).
Set `GEFI_IDENTITY_AUDIENCE` to the audience that the private Worker actually issues.
The relay must forward the fixed `POST /v1/verify` route to the private binding.
Give the Node process permission to connect and restrict socket creation and
replacement to the relay operator. GitHub OAuth credentials stay with `gefi-auth`.

### Staging browser session handoff

The browser requests same-origin `GET /api/workspace/access`. The trusted
staging ingress must resolve a current browser session on the server and supply
its app-issued user bearer to this endpoint. It should strip any client-supplied
identity or role headers before applying its own session context. The web
endpoint forwards the user credential to the canonical owner API to recheck
identity and project grants. It returns only scoped identifiers and roles.
Missing or revoked user credentials require sign-in. Provider failure leaves
the access view unavailable until a fresh request succeeds. The response is
private and non-cacheable.

To run hosted acceptance, the operator must supply:

- An authorized **staging GitHub OAuth app** configured for the staging session
  issuer’s callback, plus a staging test account linked by immutable
  `github|<id>` to a canonical PostgreSQL user. Give that user current membership
  and a grant to a disposable staging project. Issue a revocable
  app-specific OAuth user token and arrange a replacement session for recovery.
- The private staging `gefi-auth` Worker with
  `GITHUB_OAUTH_CLIENT_ID` and `GITHUB_OAUTH_CLIENT_SECRET` stored there. Set
  `AUTH_USER_AUDIENCE` and canonical `GEFI_IDENTITY_AUDIENCE` to the same
  staging audience, for example `gefi-api:user:staging`. The trusted relay must
  mount `GEFI_IDENTITY_SOCKET` for the canonical Node process.
- A migrated staging `DATABASE_URL` and provisioned `GEFI_ORGANIZATION_ID`
  for the authenticated Node runtime. Supply the staging browser origin and
  its trusted ingress/session issuer, and configure the web service’s
  `GEFI_MODE` and `API_INTERNAL_URL` for that owner API. Arrange a staging-only
  provider or relay outage that can be restored safely.

OAuth app secrets belong to the private verifier. Participant and service
credentials remain on their dedicated routes. The current controlled Node
composition uses `GEFI_MODE=demo` with an authenticated PostgreSQL tenant and
private relay. The production startup guard remains a separate deployment gate.
This repository’s workspace access route consumes the handoff. Hosted session
issuance and OAuth exchange are operator dependencies.

Use these diagnostics during staging qualification:

| Observation | Meaning |
| --- | --- |
| Web control proxy returns `503 runtime_not_configured` | Web mode or owner origin configuration failed validation. In controlled demo mode, set `API_INTERNAL_URL` explicitly for staging because omitting it selects the local demo default. |
| Web control proxy returns `503 control_api_unavailable` | The configured owner could not be reached through the proxy. |
| Owner startup reports missing OAuth app or audience configuration | The private relay answered the credential-free probe and the Worker reported missing bindings. Check `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` and `AUTH_USER_AUDIENCE` on the private Worker. |
| Owner startup reports an unavailable relay or invalid startup response | Check the socket and the fixed private `POST /v1/verify` relay. |
| The private probe succeeds, but a known current fixture user gets `503 identity_verifier_unavailable` from owner `/v1/auth/me` during the controlled outage | The credentialed verifier call failed. A successful readiness probe checks the relay and bindings without calling GitHub. Use the staged fixture to confirm a provider outage and recovery. |

The browser workspace access route still returns a generic, non-cacheable
503 for infrastructure failure. Capture status and error code only. Keep bearer
tokens, OAuth secrets, connection strings and request headers out of logs.

For the local qualification, build the web app first. From its directory run:

```bash
TEST_IDENTITY_BROWSER_DATABASE_URL=postgres://postgres@127.0.0.1:5432/identity_browser_test \
  pnpm --dir ../api exec tsx ../web/scripts/workspace-session-browser-check.mjs
```

Use an **empty disposable local database** and an installed Playwright Chromium
(or set `CHROMIUM_EXECUTABLE_PATH`). The check runs the actual web proxy,
canonical Node API, PostgreSQL and private verifier handler. A loopback ingress
and GitHub HTTP responses simulate the session handoff and provider. The
fixture uses an HttpOnly session reference and keeps the bearer on the server.
The test verifies revoked-session sign-in, outage recovery, fresh role and grant
readback, and rejection of service and participant credentials.

### Canonical process

The authenticated PostgreSQL entry requires `GEFI_MODE=demo`, `DATABASE_URL`, a
provisioned `GEFI_ORGANIZATION_ID`, and the socket and audience settings above.
It binds loopback and checks the database schema, tenant and identity relay before
listening. `/ready` reports identity reachability via the Worker's unauthenticated
401 envelope. That probe exercises relay and Worker configuration. Live OAuth,
relay deployment and genuine application verification remain production gates.

Only an active user envelope with the expected issuer, audience, immutable subject,
issued time and bounded expiry is accepted. Participant credentials do not create
user identities. Verification failures are 401; verifier outages/invalid service
responses are fail-closed 503. Every request then resolves the current canonical
PostgreSQL user and organization membership inside its tenant transaction. No
positive identity/membership cache or email-based account linking is introduced.
Removed memberships, disabled users and unknown roles deny access (403).

`GEFI_ORGANIZATION_ID` is still an explicitly configured tenant boundary until a
verified multi-tenant routing adapter is supplied. Caller tenant/role headers and
identity-envelope role metadata never grant authority. Resource lookups and AI
source references use only that tenant's repository view; foreign/missing resource
references return the same 404. The authenticated `/v1/auth/me` response comes from
current server-side membership, not the demo identity.

Today's complete route allowlist is in `authorization.ts`. Known reads require
membership. Model/tool mutations require owner/admin/analyst/developer. Federation
administration requires owner/admin/developer. User credentials cannot submit
participant updates. Organization provisioning and identity/role administration
are not public API routes. Unknown routes/methods default to denial; future feature
modules must register a reviewed policy instead of acquiring blanket access.

For isolated tests/demos, memory must be explicitly injected or `{mode:"demo"}`
passed. Demo mode is rejected in a production process. Persistence process tests
use a localhost-only, `NODE_ENV=test` guarded fixture bootstrap instead of weakening
the ordinary runtime's missing-adapter guard.

## Migration and ownership

Migration 0003 adds nullable unique `users.identity_subject` and `disabled_at`.
Existing users retain their records and memberships but are not automatically
linked to provider subjects by email. Operators must verify ownership before
assigning a provider subject. Application transactions read users/memberships from
the selected tenant and refuse to mutate them through the generic unit of work;
future authorized administration requires a dedicated repository operation.

Apply #59 migrations 0000–0002 before 0003. No database is reset by application
startup. Disposable test databases are explicitly suffixed `_test` and are owned
by the test script. Production backup/recovery limitations from `persistence.md`
continue to apply.

## Session 04 verifier gate

Session 04 reports native `fzknum-1.0.0` adapter validation against upstream
`1a8192fb1552ae4e124ef305841e81f540079d43`, but its session-local key is not durable
acceptance context. Those native tests were not rerun by Session 01.

The canonical verifier-client now rejects local proof-shaped success by default,
and refuses remote verified-success without an approved statement/key context.
Explicit non-production demo simulation remains available, preserving
`gefi.contracts.v1`. A `prover: ezkl` string alone is not approval. No Rust,
SecAgg, FL or new wire-serialization changes are part of this component.

An authenticated proof-required round returns unavailable (503), retains its
reservation and cannot complete or publish while that integration is missing.
Approval of a named backend, expected statement/model-version binding, key policy,
artifact integrity and durable verification receipts is required before enabling
ordinary success. Exposure accounting must separately retain information already
released even if a later job fails (#64/#76); no automatic refund is implemented.

## Validation

Run from `platform/`:

```bash
pnpm --filter '@gefi/api...' typecheck
pnpm test
bash scripts/test-persistence.sh
```

The Docker gate includes separately typechecked two-tenant authorization tests,
API/process/database restart tests and restored-state comparison. It uses an
injected identity-verifier fixture and real PostgreSQL; it does not claim live
GitHub OAuth, a deployed private bridge, or genuine proof verification.

The unchanged full-workspace frontend BigInt/ES2017 typecheck failure is recorded
in #59's evidence and remains owned by Session 05.
