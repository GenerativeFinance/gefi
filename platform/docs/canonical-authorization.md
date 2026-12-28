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

### Running the private identity relay

`apps/api` includes the relay as a runnable process. It listens on a Unix
socket, serves only `POST /v1/verify`, and forwards only the `Authorization`
header to the configured `gefi-auth` origin. It holds no OAuth secret and
caches no result. It drops tenant, role, cookie and forwarding headers, and it
does not follow redirects. If `gefi-auth` is unreachable, times out after 5.5 s,
redirects, or answers with anything other than a JSON object of at most 16 KiB
and status 200, 401 or 503, the relay returns `503 {"ok":false,"error":"auth_unavailable"}`.
It refuses request bodies (400) and every other method or path (404) without
calling `gefi-auth`.

| Variable | Meaning |
| --- | --- |
| `GEFI_IDENTITY_RELAY_SOCKET` | Absolute socket path. The same path is the API's `GEFI_IDENTITY_SOCKET`. |
| `GEFI_AUTH_ORIGIN` | The `gefi-auth` origin, with no path or credentials. `https`, or `http` on `127.0.0.1`, `[::1]` or `localhost` for local `wrangler dev`. |
| `GEFI_IDENTITY_RELAY_SOCKET_MODE` | `0600` (default) or `0660`. Use `0660` when the API runs as another user in the relay's group. |

Start the relay as the relay operator, before the API:

```bash
install -d -m 0700 /run/gefi-identity
GEFI_IDENTITY_RELAY_SOCKET=/run/gefi-identity/auth.sock \
GEFI_AUTH_ORIGIN=http://127.0.0.1:8787 \
pnpm --dir platform --filter @gefi/api identity-relay
```

The socket directory must already exist, belong to the relay's user, and not be
writable by group or others. If the socket path holds a stale socket, the relay
replaces it. If the path holds any other file, startup fails. The relay prints
one startup line without the path or origin. A configuration error exits 1 with
the reason. Then start the API with `GEFI_IDENTITY_SOCKET` set to the same path.

To stop the relay, send SIGTERM or SIGINT. It stops accepting connections,
removes the socket and exits 0. A running API then reports the verifier as
unavailable (503) until the relay is back.

`src/identity-relay.test.ts` tests this with local fixtures. It runs the actual
`gefi-auth` Worker module behind a loopback origin, with GitHub HTTP stubbed.
The tests cover startup, a verified user identity, revocation, missing verifier
configuration, an unreachable upstream, redirects, oversized or non-JSON
answers, header stripping, unsafe configuration, a stale socket and shutdown.
`src/identity-readiness.test.ts` connects the relay to the API's `/ready`
state and startup refusals (see the handoff checklist below). It also covers
both timeouts:
- A stalled `gefi-auth` gets `503 auth_unavailable` from the relay after
  5.5 s.
- The API's credential-free probe gives up after 2 s, so `/ready` reports
  identity `unavailable` before the relay times out. A relay that accepts a
  connection but never answers gets the same result.

Stopping the relay then waits for the abandoned request to finish, and removes
the socket.

#### Offline operator rehearsal

`scripts/identity-handoff-rehearsal.mts` runs the documented handoff in clean
processes. The actual relay command and the actual `src/serve.ts` run as
separate processes against an empty disposable loopback PostgreSQL database.
Only `gefi-auth` is a stand-in: its real module answers on loopback with
placeholder bindings. It uses no OAuth app, secret, provider or deployment.

```bash
TEST_IDENTITY_HANDOFF_DATABASE_URL=postgres://user:pw@127.0.0.1:5432/empty_db \
  pnpm --dir platform --filter @gefi/api exec tsx scripts/identity-handoff-rehearsal.mts
```

The script checks the following, in order:
1. An API started without a relay exits 1 with the "relay is unavailable"
   message and never listens.
2. With a Worker binding missing, the API exits 1 with the "OAuth app or
   audience" message.
3. With the placeholders staged, the API listens. `/ready` reports identity
   and PostgreSQL `ready` without calling the provider. A fixture user
   resolves on `/v1/auth/me`. The response has exactly `userId`, `email`,
   `organizationId` and `roles`, and the role is in the caller contract.
   Participant and service credentials get 401 without a provider call. A
   revoked synthetic identity (the provider stub answers 404) gets 401.
4. When the relay stops (SIGTERM, exit 0, socket removed), `/ready` reports
   identity `unavailable` and `/v1/auth/me` returns `503
   identity_verifier_unavailable`.
5. When the relay restarts, the API recovers without a restart.
6. Teardown: the API exits 0 on SIGTERM, then the relay exits 0 on SIGINT, and
   the socket is removed.

The captured relay and API diagnostics never contain the bearer, the
placeholder secret, the socket path or the database URL.

The overall `/ready` status stays 503 in this rehearsal, because the demo
quant and verifier services are not running. The script refuses a non-loopback
or non-empty database.

The repository owner decides how a deployed relay reaches the private
`gefi-auth` Worker, which has no public route. That includes access-controlled
routing, the OAuth apps and secrets, and the hosted checklist in
`infrastructure/cloudflare/AUTHENTICATION.md`.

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

- A **staging Google OAuth client** configured for the web app's staging
  callback, plus a staging test account linked by immutable `google|<id>` to a
  canonical PostgreSQL user. Give that user current membership and a grant to a
  disposable staging project, and arrange a second sign-in for recovery. GitHub
  OAuth is accepted in `dev` only (#1256).
- The private staging `gefi-auth` Worker with `GOOGLE_OAUTH_CLIENT_ID` set to
  that client's id. It needs no client secret. Set
  `AUTH_USER_AUDIENCE` and canonical `GEFI_IDENTITY_AUDIENCE` to the same
  staging audience, for example `gefi-api:user:staging`. The trusted relay must
  mount `GEFI_IDENTITY_SOCKET` for the canonical Node process.
- A migrated staging `DATABASE_URL` and provisioned `GEFI_ORGANIZATION_ID`
  for the authenticated Node runtime. Supply the staging browser origin and
  its trusted ingress/session issuer, and configure the web service’s
  `GEFI_MODE` and `API_INTERNAL_URL` for that owner API. Arrange a staging-only
  provider or relay outage that can be restored safely.

OAuth app secrets belong to the private verifier. Participant and service
credentials remain on their dedicated routes. The controlled Node composition
can run as `GEFI_MODE=demo` with an authenticated PostgreSQL tenant and private
relay, or as `GEFI_MODE=staging`, which requires all of them (see "Runtime
modes" below). The production startup guard remains a separate deployment gate.
This repository’s workspace access route consumes the handoff. Hosted session
issuance and OAuth exchange are operator dependencies.

Use these diagnostics during staging qualification:

| Observation | Meaning |
| --- | --- |
| Web control proxy returns `503 runtime_not_configured` | Web mode or owner origin configuration failed validation. In controlled demo mode, set `API_INTERNAL_URL` explicitly for staging because omitting it selects the local demo default. |
| Web control proxy returns `503 control_api_unavailable` | The configured owner could not be reached through the proxy. |
| Owner startup reports missing OAuth app or audience configuration | The private relay answered the credential-free probe and the Worker reported missing bindings. Check `GOOGLE_OAUTH_CLIENT_ID` and `AUTH_USER_AUDIENCE` on the private Worker (in `dev`, the two `GITHUB_OAUTH_*` bindings also count). |
| Owner startup reports an unavailable relay or invalid startup response | Check the socket and the fixed private `POST /v1/verify` relay. |
| The private probe succeeds, but a known current fixture user gets `503 identity_verifier_unavailable` from owner `/v1/auth/me` during the controlled outage | The credentialed verifier call failed. A successful readiness probe checks the relay and bindings without calling GitHub. Use the staged fixture to confirm a provider outage and recovery. |

#### Handoff checklist for staged provider settings

The operator fills in this checklist before hosted qualification. Record only
where a setting lives and who set it. Never record values, tokens or secrets.
The "Offline check" column says which local fixture test shows the expected
behaviour without credentials, provider calls or deployment.
`src/identity-readiness.test.ts` runs the real relay, `createNodeIdentity`,
`createReadiness` and `serve.ts` startup against the actual `gefi-auth` Worker
module on loopback. Its probe never calls GitHub.

| # | Setting | Supplied by / stored in | If missing or wrong | Offline check |
| --- | --- | --- | --- | --- |
| 1 | `GOOGLE_OAUTH_CLIENT_ID` | Owner; a binding on the private staging `gefi-auth` Worker, equal to the web app's client id | Startup: "missing its OAuth app or audience configuration"; `/ready` identity `unavailable` | readiness and startup tests, one case per missing binding |
| 2 | `AUTH_ENVIRONMENT` | `wrangler.jsonc` sets `staging` on the Worker | An unset or unknown value: same as 1 | `issuers.test.ts`, environment scoping |
| 3 | `AUTH_USER_AUDIENCE` | Owner; a binding on the Worker | Same as 1 | Same as 1 |
| 4 | `GEFI_IDENTITY_AUDIENCE` | Operator; the API process environment, equal to item 3 | The API refuses to start without it. A mismatch still passes startup and `/ready`, because the probe carries no credential, but every user envelope gets 401 `unauthorized`. Compare item 3 with item 4 directly. | `identity-readiness.test.ts` API-side settings |
| 5 | `GEFI_AUTH_ORIGIN` | Operator; the relay environment. Routing to the private Worker belongs to the owner. | The relay exits 1 on an unsafe origin. An unreachable origin gives the relay 503 `auth_unavailable`, startup "relay is unavailable or returned an invalid startup response" and `/ready` identity `unavailable`. | `identity-relay.test.ts` unsafe configuration; readiness and startup unreachable case |
| 6 | `GEFI_IDENTITY_RELAY_SOCKET` = `GEFI_IDENTITY_SOCKET` | Operator; the same absolute path for the relay and the API, in a 0700 directory owned by the relay user | The API refuses a relative path. An absent socket, a stopped relay, a non-socket file or an answer outside the probe contract gives "relay is unavailable …" and `/ready` identity `unavailable`. | `identity-readiness.test.ts` absent, stopped, file and invalid-answer cases |
| 7 | `GEFI_IDENTITY_RELAY_SOCKET_MODE` | Operator; `0660` only when the API runs as another user in the relay group | The relay exits 1 on any other mode | `identity-relay.test.ts` unsafe configuration |
| 8 | `DATABASE_URL`, `GEFI_ORGANIZATION_ID` | Operator; the API environment, for a migrated staging database | Startup: "PostgreSQL, the migrated schema and the configured organization are required" | `serve-startup.test.ts` |
| 9 | Web `GEFI_MODE`, `API_INTERNAL_URL` | Operator; the web service environment | `503 runtime_not_configured` or `control_api_unavailable` | `apps/web/scripts/runtime-config.test.mjs` |
| 10 | Staging OAuth app, test account and revocable token | Owner; outside this repository | Hosted only: a probe that succeeds while `/v1/auth/me` returns 503 during the arranged outage | Not testable offline. Owner gate. |

Start order: relay (items 5–7), then the API (items 4, 6 and 8), then the
web service (item 9). A successful startup and `/ready` identity `ready` prove
only that the relay is reachable and the Worker bindings are present. They do
not prove the OAuth app works for a real user. That check is item 10 and stays
with the owner.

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

### Accepted issuers and MFA assurance (#1272)

Accepted identity issuers are configuration, not code.

- **One value, three copies.** The gefi-auth verifier reads `infrastructure/cloudflare/workers/auth/src/issuers.json`. The API and the web app read identical copies at `platform/apps/api/src/identity-issuers.json` and `platform/apps/web/src/lib/identity-issuers.json`. `platform/ci/tests/test_identity_issuers.py` fails if the copies differ, or if an issuer or key-set URL appears as a literal in the verifier source or `authorization.ts`.
- **Per environment.** Each environment (`dev`, `staging`, `prod`) lists entries of kind `oidc` or `github-oauth`.
  - An `oidc` entry gives the issuer, the accepted `iss` values, the JWKS URL, the binding that holds the client id (the audience), the subject prefix and pattern, whether a verified email is required, and `mfa`.
  - The verifier selects the environment from `AUTH_ENVIRONMENT`, which `wrangler.jsonc` sets per Wrangler environment. The API selects it from `GEFI_IDENTITY_ENVIRONMENT`.
- **Fail closed.**
  - An unset or unknown `AUTH_ENVIRONMENT` answers 503.
  - An unknown `GEFI_IDENTITY_ENVIRONMENT` answers 503.
  - An unset `GEFI_IDENTITY_ENVIRONMENT` accepts only the issuers that every environment lists.
  - A key-set timeout, network failure or invalid key set answers 503 `auth_unavailable`. It never falls back to demo mode.
- **MFA.** `mfa` is `null` or `{ "claim": "amr" | "acr", "anyOf": [...] }`.
  - When set, a token without a listed `amr` value (or with an `acr` outside the list) is refused with 401 `mfa_required`. The relay passes that body through, and the API returns `mfa_required` instead of `unauthorized`.
  - A `github-oauth` entry with `mfa` set refuses every GitHub token, because GitHub OAuth asserts no assurance claim.
- **Users resolve by issuer-namespaced subject only** (`google|…`, `github|…`). They never resolve by email.
- **Key rotation.** The verifier fetches the provider's JWKS on demand and refetches when it sees an unknown `kid`, so a provider rotating keys needs no change here. Changing an issuer's JWKS URL or client id is a configuration change to both copies, reviewed like code. Rotating an OAuth client secret is covered by `platform/docs/security/secrets-inventory.md`.
- **Decided on [#1256](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-7973674579), 23 December 2026.** Google OIDC is accepted in every environment, and GitHub OAuth in `dev` only. A GitHub token is refused with 401 in `staging` and `prod`, and by an API with `GEFI_IDENTITY_ENVIRONMENT` unset.
- **Still open: MFA.** No entry requires it. The owner turns it on only after a test sign-in shows whether Google's ID token carries `amr` or `acr`.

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
participant updates. Organization provisioning is not a public API route. Unknown routes/methods default to denial; future feature
modules must register a reviewed policy instead of acquiring blanket access.

For isolated tests/demos, memory must be explicitly injected or `{mode:"demo"}`
passed. Demo mode is rejected in a production process. Persistence process tests
use a localhost-only, `NODE_ENV=test` guarded fixture bootstrap instead of weakening
the ordinary runtime's missing-adapter guard.

### Project administration (#1276)

Owners and admins create and archive projects and manage grants through the API. Every change writes one audit event in
the same transaction. Only owners and admins see those events in `GET /v1/audit`.

| Route | Effect | Refusals |
| --- | --- | --- |
| `POST /v1/projects` with `Idempotency-Key`, `{name}` | 201 with the project, its first name and a grant of every permission to the creator. The same caller, key and name return the same project with 200. | 400 `invalid_idempotency_key`, `validation_failed`; 409 `idempotency_conflict` |
| `POST /v1/projects/:projectId/archive`, optional `{expectedRevision}` | Closes the project to every reader. Its records and audit events stay. No route reopens it. With `expectedRevision`, the version of the name the caller saw, it is refused when the project has been renamed since. | 400 `validation_failed`; 404 `not_found`; 409 `name_revision_conflict` |
| `GET /v1/projects/:projectId/grants` | Every grant on the project, including revoked ones | 404 `not_found` |
| `PUT /v1/projects/:projectId/grants/:userId`, `{permissions, expiresAt?}` | 201 for a new or reopened grant, 200 for a changed or unchanged one. The request replaces the whole grant. | 400 `validation_failed`, `grant_expiry_in_past`; 403 `grant_exceeds_actor`; 404 `not_found`; 409 `grantee_not_member`, `last_project_administrator` |
| `POST /v1/projects/:projectId/grants/:userId/revocations` | Revokes the grant now | 404 `not_found`; 409 `last_project_administrator` |

- Any other role gets 403 `permission_denied`. An owner or admin without a current grant on the project gets 404, as for
  a project that does not exist.
- `grant_exceeds_actor` covers permissions the caller's own grant lacks, and an expiry later than the caller's own.
- `last_project_administrator` refuses a change that would leave no active owner or admin with a grant that never expires.
  Archiving the project needs no successor. The member routes below do not refuse for this reason, and name the project
  instead. Two owners or admins can then open it for a day (next section). Giving it a lasting administrator again takes an
  operator, as after disabling a user.
- These routes run in `Repository.administer`, which may write projects and grants. The ordinary transaction still
  refuses them, and neither may write memberships or users.

### Temporary access with a second approver (#1517)

An owner or admin without a current grant on a project cannot let themselves in. They can ask for access, and another owner
or admin decides. Approval makes an ordinary project grant that ends by itself, so every other check applies to it.

| Route | Effect | Refusals |
| --- | --- | --- |
| `GET /v1/access-elevations` | Every request with its status: `waiting`, `lapsed`, `declined`, `active`, `expired`, `ended` or `replaced` | |
| `POST /v1/access-elevations`, `{projectId, permissions, hours, reason}` | 201: asks for the caller's own access, for 1 to 24 hours | 400 `validation_failed`; 404 `not_found`; 409 `current_grant_exists`, `elevation_waiting` |
| `POST /v1/access-elevations/:elevationId/decisions`, `{decision, note}` | 201: `approve` starts the hours now, `decline` closes the request | 400 `validation_failed`; 403 `self_approval_refused`, `project_administrator_required`, `grant_exceeds_actor`; 404 `not_found`; 409 `elevation_decided`, `elevation_lapsed`, `requester_not_eligible`, `current_grant_exists` |
| `POST /v1/access-elevations/:elevationId/end` | Ends the access now. Any owner or admin may. | 404 `not_found`; 409 `elevation_not_active` |

- **While somebody manages the project, only they can approve**, and not beyond their own grant. Another owner or admin can
  approve only when the project has no administrator.
- A request nobody decides lapses after 24 hours. Both limits of 24 hours are defaults in `access-elevations.ts`.
- The database repeats the main rules: an active owner or admin, never the person who asked, one decision, and an end within
  the hours asked for. The history cannot be changed.
- The reason and the note stay in `domain_access_elevations`. The audit event holds their digest.
- Ending the access does not undo what was done with it, such as archiving the project. Grants that were passed on end no
  later than the access would have.

**Emergency recovery.** When a project has lost its administrators, one owner or admin asks and another approves. If only one
owner or admin can sign in, there is no second person: an operator adds a grant through the database, and the reason is
recorded outside GeFi. Look at `GET /v1/access-elevations` in each access review and ask about every approval.

**Not covered.** An owner can still make someone an owner or admin alone, through the member routes. Whether that also needs
a second person is an open owner decision.

### Trying an access change first (#1517)

These routes show what a change would end, and then make exactly that change. They cover a role change, a removal from the
organisation and one revoked project grant. The direct routes above and below still work.

| Route | Effect | Refusals |
| --- | --- | --- |
| `POST /v1/access-changes/trials`, `{kind: "role", userId, role}`, `{kind: "removal", userId}` or `{kind: "grant_revocation", userId, projectId}` | The plan, its `planSha256` and the number of sessions that would end. Writes nothing. | The same as the change |
| `POST /v1/access-changes` with `Idempotency-Key`, `{change, planSha256}` | 201 with a receipt. The same key and body return the same receipt with 200. | 400 `invalid_idempotency_key`, `validation_failed`; 409 `access_changed_since_trial`, `nothing_to_change`, `idempotency_conflict`; otherwise those of the direct route |
| `GET /v1/access-changes` | Every receipt | |

- `plan.ends` lists projects, report copies the person can open, active report schedules that name them, and unfinished jobs
  they could follow. A project whose access only shrank is listed as it was before.
- **`approvals` needs the most care.** An approval counts only while its author can still review. These runs, reports, copies,
  funding packages and evidence can stop being usable until somebody else approves. `waiting` lists what still needs their decision.
- `sending` lists the providers whose data the person can no longer send. That right rests on `datasets:write`: it ends when a
  grant is revoked or narrowed, the person is removed, or temporary access is ended. If a grant ran out by itself, the right ends
  when somebody gives access again. It never comes back by itself: the project's manager names the person again on `/data/setup`,
  or an operator records the right again for another provider.
- The trial runs the code of the change on a copy, so the two cannot differ. The change is refused if the plan has changed since.
- The plan names records by id only, including records of projects the administrator cannot open.
- **Jobs belong to the project.** The person can no longer see or cancel them, but the jobs keep running.
- **Not in the plan:** model approvals and releases (`/v1/governance`), control owners, and what a lost approval stops further on.
- Records keep the person's id as author and reviewer. The receipts are kept like audit events.

### Members and invitations (#1276)

Owners and admins manage who belongs to the organisation. There is no open sign-up: an account is created only when an
invited person first signs in (owner decision, 24 December 2026).

| Route | Effect | Refusals |
| --- | --- | --- |
| `GET /v1/members` | Current members with email, name and role | |
| `PUT /v1/members/:userId`, `{role}` | Changes the role from the next request on | 400 `validation_failed`; 403 `role_exceeds_actor`; 404 `not_found`; 409 `last_owner_required` |
| `POST /v1/members/:userId/removal` | Ends the membership, every project grant and every browser session in one transaction | 403 `role_exceeds_actor`; 404 `not_found`; 409 `last_owner_required` |
| `GET /v1/invitations` | Every invitation with its status: `open`, `accepted`, `revoked` or `expired` | |
| `POST /v1/invitations`, `{email, role}` | 201 with a token, shown once. It works once, for 7 days. | 400 `validation_failed`; 403 `role_exceeds_actor`; 409 `already_member`, `invitation_open` |
| `POST /v1/invitations/:invitationId/revocations` | Withdraws an invitation nobody has used | 403 `role_exceeds_actor`; 404 `not_found`; 409 `invitation_used` |
| `POST /v1/invitations/acceptances`, `{token}` | 201: the signed-in person joins with the invited role | 400 `validation_failed`; 403 `invitation_identity_mismatch`, `account_unavailable`; 404 `not_found`; 409 `invitation_used`, `invitation_expired`, `invitation_revoked`, `already_member`, `email_in_use` |

- **Accepting** is the one route for a signed-in person who is not a member. It needs no browser session, because opening
  one needs a membership. The identity provider must have proved the invited address (`email_verified`). GitHub tokens
  never do, so nobody joins with one. The account is then bound to the verified issuer and subject, not to the address.
- **`email_in_use`:** the address belongs to an account with another identity. It is never handed over; an operator decides.
- **GeFi sends no email.** The administrator passes the link on. PostgreSQL stores only the SHA-256 of the token.
- An invitation stops working when its inviter can no longer give that role.
- `role_exceeds_actor`: only an owner may invite, change or remove an owner. `last_owner_required` counts owners who are
  not disabled.
- A removal or role change is never refused because of projects. The answer lists `projectsWithoutAdministrator`.
- **A removed member keeps a row** with the role `removed` and `removed_at`. No version of the API accepts that role, so an
  older one refuses the person after a rollback too. Inviting them again reopens the row, but not their grants or sessions.
- Audit events name people by user id only, because an audit event is never deleted.
- These routes run in `Repository.administerMembers`. No other transaction may write memberships or invitations.

### Access review

`POST /v1/access-reviews` with `{dormantAfterDays?, expiringWithinDays?}` (defaults 90 and 30) shows an owner or admin
every member's role and current project grants, and flags what needs a decision. It changes no access. The response holds
user and project ids, project names and no person's name or email. The digest of the review is written to the audit log
as `access_review.recorded`, so a saved copy can be checked later.

| Finding | Meaning |
| --- | --- |
| `dormant`, `no_recorded_activity` | The member's newest audit event is older than the limit, or there is none. Browser sign-ins and changes are logged. Reads with a command-line token are not. |
| `no_linked_identity` | The user cannot sign in: no issuer and subject is linked. |
| `disabled_with_grants` | The user is disabled but still holds grants. They have no effect until the user is enabled again. |
| `expires_soon` | The grant ends within the limit. |
| `external_without_expiry` | A `reviewer` or `regulator` holds a grant that never expires. |
| `no_administrator`, `administrator_expires` | No active owner or admin holds a grant on the project, or only grants that expire. |
| `similar_name` | Another open project's name differs only by case, accents, spacing or punctuation. |

Directory groups and service accounts are not implemented (#1517).

### Runtime modes

`GEFI_MODE` must be `demo`, `staging` or `production`; anything else, including
unset, refuses to start (`apps/api/src/runtime-config.ts`, #1271).

| Mode | Storage and identity | Binding | Proof verification | Start-up |
| --- | --- | --- | --- | --- |
| `demo` | Memory store or PostgreSQL; `ApiSecurity` may be `demo` (no credential) | `0.0.0.0` with memory, loopback with PostgreSQL | `simulation` with memory, `unavailable` with PostgreSQL | Starts; loopback quant and verifier defaults allowed |
| `staging` | PostgreSQL and authenticated identity only; never a memory repository | Exactly `GEFI_BIND_HOST`; unset or wildcard is refused | Always `unavailable` | Refused with a named `staging_*` code for each missing precondition |
| `production` | PostgreSQL required | — | — | Refused unless `PRODUCTION_GATE_RECORD` names a `decision: go` record in `docs/security/gate-reviews/` |

The staging preconditions and their codes:

| Code | Requirement |
| --- | --- |
| `staging_database_required` | `DATABASE_URL` names PostgreSQL |
| `staging_organization_required` | `GEFI_ORGANIZATION_ID` is a provisioned organization UUID |
| `staging_identity_verifier_required` | `GEFI_IDENTITY_SOCKET` and `GEFI_IDENTITY_AUDIENCE` name the private verifier |
| `staging_accepted_issuers_required` | `GEFI_IDENTITY_ENVIRONMENT` selects the accepted-issuer configuration (#1272) |
| `staging_bind_host_required` | `GEFI_BIND_HOST` is one private, non-wildcard address |
| `staging_services_required` | `QUANT_ENGINE_URL` and `ZK_VERIFIER_URL` are set explicitly |

In staging, `/ready` reports `ok: false` while the database or the identity
verifier is not configured or unavailable, and while storage is not PostgreSQL.
`productionReady` is always `false`.

The production refusal lists the open #1281 P0 rows (`platform/security/release-gates.json`).
`PRODUCTION_GATE_RECORD` is `null`, and only a merged #1287 gate review that records
`go` can name a record. No session sets it. Staging has not been deployed (#1284).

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
