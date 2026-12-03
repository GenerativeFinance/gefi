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
