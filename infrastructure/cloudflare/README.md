# GeFi Cloudflare backend

> **Current target: `platform/apps/web` (product/design) and `platform/apps/api`
> (control API).** [ADR-0001](../../platform/docs/architecture/ADR-0001-canonical-platform.md) supersedes conflicting historical instructions
> below. Preserve useful requirements and labeled fixtures; do not resume old
> Jekyll/mock/independent-shell build queues as current product work. Transitional
> security/maintenance fixes remain allowed. Historical completion is not
> canonical implementation, deployment or accepted model/proof evidence.


This is the Cloudflare-native backend for **GeFi.io**. It is a pnpm +
Turborepo monorepo containing backend Workers and shared packages.
The landing page and dashboard are deployed from `platform/apps/web`
to Cloudflare Pages. See the [website deployment guide](../../platform/infra/pages/README.md).

## Development toolchain

Development requires Node.js 22.12 or later (CI uses Node.js 24) and
pnpm 10.26.1. Wrangler 4 uses the supported Node.js runtime for local tooling;
this does not change the Workers' configured compatibility dates. The workspace
keeps Vitest and the dashboard on Vite 6.4.6 through a shared override so security
updates do not introduce a separate Vite major migration.
The other overrides apply security floors within the existing major versions of
`ws`, `form-data`, `@babel/core`, `browserslist`, and `baseline-browser-mapping`.
They keep jsdom and the React plugin from retaining vulnerable transitive versions;
remove an override once its parent consistently resolves the patched version.

## Layout

```
infrastructure/cloudflare/
├── package.json                # workspace root
├── pnpm-workspace.yaml
├── turbo.json
├── tsconfig.base.json
├── vitest.config.ts
├── packages/
│   ├── shared-types/           # Env / Region / DeployEnv types
│   ├── shared-headers/         # CSP, HSTS, COOP/COEP, Permissions-Policy
│   └── shared-router/          # pickRegion(cf.country) + internal JWT
└── workers/
    ├── web/                    # gefi-web   — local header-proxy harness
    ├── api/                    # gefi-api   — public REST + jurisdiction edge
    └── compliance/             # gefi-compliance — internal-only Service
```

## Worker map

| Worker            | Public hostnames                                     | Routing                                                    | Wrangler env  |
|-------------------|------------------------------------------------------|------------------------------------------------------------|---------------|
| `gefi-web` | Local development | Header-proxy test harness | Local |
| `gefi-api`        | `api.gefi.io`                                        | Public edge: picks a region from `cf.country` and forwards | `prod`        |
| `gefi-api-eu`     | `eu.api.gefi.io`                                     | Regional sibling pinned to EU data plane                   | `eu`          |
| `gefi-api-us`     | `us.api.gefi.io`                                     | Regional sibling pinned to US data plane                   | `us`          |
| `gefi-compliance` | *(internal, Service binding only — no public route)* | Audit-log append + jurisdiction rule lookup                | `prod`        |

The staging backend uses `staging-api.gefi.io`. Website previews use their Pages deployment URLs.

## One-time bootstrap

These steps need an authenticated Cloudflare account. They are NOT runnable
from this Replit sandbox — perform them on your local machine.

### 0. Install + log in

```bash
cd infrastructure/cloudflare
pnpm install
pnpm wrangler login              # browser OAuth, saves token to ~/.wrangler
pnpm wrangler whoami             # confirms account + email
```

### 1. Create the bindings (D1, R2, KV, Vectorize)

Run once per environment (`staging`, `prod`). Repeat the regional ones
(`-eu`, `-us`) for the regional `gefi-api` deployments.

```bash
# D1 — primary OLTP store.
pnpm wrangler d1 create gefi-api-prod
pnpm wrangler d1 create gefi-api-prod-eu
pnpm wrangler d1 create gefi-api-prod-us
pnpm wrangler d1 create gefi-compliance-prod

# R2 — object storage.
pnpm wrangler r2 bucket create gefi-artifacts-prod
pnpm wrangler r2 bucket create gefi-artifacts-prod-eu
pnpm wrangler r2 bucket create gefi-artifacts-prod-us
pnpm wrangler r2 bucket create gefi-evidence-prod

# KV — hot cache + rate limit counters.
pnpm wrangler kv namespace create gefi-cache-prod
pnpm wrangler kv namespace create gefi-cache-prod-eu
pnpm wrangler kv namespace create gefi-cache-prod-us
pnpm wrangler kv namespace create gefi-compliance-cache-prod

# Vectorize — embeddings index.
pnpm wrangler vectorize create gefi-vectors-prod        --dimensions=768 --metric=cosine
pnpm wrangler vectorize create gefi-vectors-prod-eu     --dimensions=768 --metric=cosine
pnpm wrangler vectorize create gefi-vectors-prod-us     --dimensions=768 --metric=cosine
```

Each command prints an ID. Paste those IDs into the matching
`REPLACE_WITH_*` placeholders in:

- `workers/api/wrangler.jsonc`
- `workers/compliance/wrangler.jsonc`

### 2. Set Worker secrets

Run once per environment + Worker. **The same `INTERNAL_SIGNING_KEY` value
must be used for the public edge AND its regional siblings** — the edge
signs the JWT, the regionals verify it. Generate the key once
(`openssl rand -base64 48`) and paste the same string into all three
prompts:

```bash
KEY=$(openssl rand -base64 48)

# gefi-api: edge + EU sibling + US sibling, all sharing one secret.
echo "$KEY" | pnpm --filter @gefi/worker-api wrangler secret put INTERNAL_SIGNING_KEY --env prod
echo "$KEY" | pnpm --filter @gefi/worker-api wrangler secret put INTERNAL_SIGNING_KEY --env eu
echo "$KEY" | pnpm --filter @gefi/worker-api wrangler secret put INTERNAL_SIGNING_KEY --env us

# gefi-compliance.
echo "$KEY" | pnpm --filter @gefi/worker-compliance wrangler secret put INTERNAL_SIGNING_KEY --env prod

unset KEY
```

The regional siblings reject any non-`/health` request that arrives
without a valid edge-signed JWT — direct calls to `eu.api.gefi.io` /
`us.api.gefi.io` from a browser or `curl` will return `401`. This is
deliberate: it's how the jurisdiction edge enforces residency.

### 3. Configure DNS

In the Cloudflare zone for **`gefi.io`** (proxied = ON, orange-cloud, for
all of these):

| Type    | Name                | Target / Notes                                                                   |
|---------|---------------------|----------------------------------------------------------------------------------|
| `CNAME` | `gefi.io` | Cloudflare Pages custom domain for the `gefi` project |
| `CNAME` | `www.gefi.io` | Cloudflare Pages custom domain for the `gefi` project |
| `CNAME` | `api.gefi.io`       | `gefi-api.<your-cf-account>.workers.dev` *(or just attach via Worker Routes)*    |
| `CNAME` | `eu.api.gefi.io`    | `gefi-api-eu.<your-cf-account>.workers.dev`                                      |
| `CNAME` | `us.api.gefi.io`    | `gefi-api-us.<your-cf-account>.workers.dev`                                      |
| `CNAME` | `staging-api.gefi.io`| `gefi-api.<your-cf-account>.workers.dev`                                        |

In practice the simplest path for the Worker hostnames is to use Worker
Routes (already declared in each `wrangler.jsonc`) plus a stub DNS record
pointing at `100::` — Cloudflare's documented "no-op" for proxied-only
hostnames.

### 4. Deploy

Only `gefi-auth` is deployed. The hosting decision in #1256 (web on Pages; API, workers and
PostgreSQL in one managed region) retired the `gefi-api` and `gefi-compliance` deploys, so do not
deploy them from here. The bootstrap, secret and DNS steps above that name those two Workers, and
the checks in step 5, are kept as a record of how they were set up.

`gefi-auth` is deployed by the GitHub Action (`workflow_dispatch` only):

```bash
gh workflow run deploy-cloudflare.yml -f env=staging
```

The run then asks Cloudflare which version is live, and fails unless it is the one it just uploaded, from its own commit, with
that environment's variables, taking all of the traffic (`platform/ci/cloudflare_deployed_version.py`). No request is sent to
`gefi-auth`, which has no public route, so this does not test a sign-in.

### 5. Verify (retired Workers, for the record)

```bash
# Public edge — should always be 200.
curl -fsS https://api.gefi.io/health | jq
# => { "ok": true, "worker": "gefi-api", "environment": "prod", "region": "us"|"eu", ... }

# Regional /health is open for monitoring.
curl -fsS https://eu.api.gefi.io/health | jq
curl -fsS https://us.api.gefi.io/health | jq

# Direct calls to a regional endpoint OTHER than /health must be 401 —
# this is the jurisdiction-routing gate. If you get a 200 here something
# is misconfigured (most likely INTERNAL_SIGNING_KEY isn't set).
curl -i -fsS https://eu.api.gefi.io/ ; echo
# => HTTP/2 401  …  {"ok":false,"error":"edge_jwt_required"}

# Pages website.
curl -fsSI https://gefi.io/
curl -fsSI https://gefi.io/home
```

#### D1 exception query after the first migration run

For each `gefi-api-*` D1 database that had `0005_model_run_attempts.sql` applied before
`0006_exact_replay_runner_identity.sql`, run the read-only
[`workers/api/queries/exact_replay_identity_exceptions.sql`](workers/api/queries/README.md) once and record the result
with its evidence template (#1218). A database whose first run applied 0005 and 0006 together needs only that fact
recorded.

#### Private readiness (`/_ready`, #1219)

Public `/health` is liveness only: it still answers `200 ok:true` when `AUTH` or `COMPLIANCE` is unbound. Readiness
answers whether a Worker holds every binding its role needs and whether they answer:

| Role | How the Worker knows | Required |
|---|---|---|
| `dev` | `ENVIRONMENT=dev` | D1, KV, R2, Vectorize; `AUTH`/`COMPLIANCE` probed only when bound |
| `staging` | `ENVIRONMENT=staging` | D1, KV, R2, Vectorize, `AUTH` (+ `AUTH_USER_AUDIENCE`), `COMPLIANCE` |
| `edge` | `ENVIRONMENT=prod`, `API_TOPOLOGY=edge`, non-regional host | the staging set plus `REGIONAL_EU`, `REGIONAL_US` |
| `regional` | `ENVIRONMENT=prod`, `API_TOPOLOGY=regional`, `eu.`/`us.` host | the staging set |

A prod Worker with no `API_TOPOLOGY`, or one that contradicts its host, reports `topology: failed` and is held to the
edge set. `AUTH` is ready only when a credential-free `POST /v1/verify` answers `401 auth_invalid`.

The route exists only when the `READINESS_KEY` secret is set, and answers only a `GET` carrying
`X-Gefi-Readiness-Key` with that value. Every other request gets the router's ordinary 404 body, which names no
binding. The answer is `200` or `503` with `{ok, worker, role, checks: {name: ready|missing|failed}}` and no
configuration values.

**Not yet wired into deploys.** Which credential the deploy job holds is decided in #93. Once it is, the release owner
sets `READINESS_KEY` per environment and adds a step after `Smoke test /health` that runs
[`platform/ci/cloudflare_readiness.py`](../../platform/ci/cloudflare_readiness.py) (key from `$GEFI_READINESS_KEY`,
never on the command line), once per deployed Worker with `--role`, and replaces the `no workflow calls readiness`
guard in `platform/ci/tests/test_cloudflare_readiness.py` with a test that pins that step.

Configure the website's runtime service bindings in the Pages project.
The [website deployment guide](../../platform/infra/pages/README.md) covers production and PR previews.

## Local development

```bash
cd infrastructure/cloudflare
pnpm install
pnpm test                                  # vitest, runs the unit tests
pnpm typecheck                             # turbo run typecheck across the graph
pnpm --filter @gefi/worker-api run dev     # wrangler dev, local D1/R2/KV emulation
```

Copy `.dev.vars.example` to `.dev.vars` in the Worker you're running and
fill in `INTERNAL_SIGNING_KEY`. `wrangler dev` reads it automatically.

## CI

`.github/workflows/deploy-cloudflare.yml` has three jobs:

- **`verify`** runs on every push that touches `infrastructure/cloudflare/**`.
  Typechecks + runs vitest + does a `wrangler deploy --dry-run` for each
  Worker, including the retired ones while their sources are here. No Cloudflare credentials needed.
- **`candidate`** records whether the commit may be released, and stops a dispatched run that may not.
- **`deploy`** runs on `workflow_dispatch` *only* — i.e. you trigger it
  manually with `gh workflow run deploy-cloudflare.yml -f env=staging`.
  Deploys `gefi-auth` only (#1256), gated on the
  `cloudflare-{staging,prod}` Environment in repo settings.

The deploy job is intentionally manual so a fresh clone can land in `main`
without crashing CI on missing secrets.

Required repo Secrets:

- `CLOUDFLARE_API_TOKEN` — token with the **Workers Scripts: Edit**,
  **Workers KV Storage: Edit**, **Workers R2 Storage: Edit**,
  **D1: Edit**, and **Vectorize: Edit** scopes for the GeFi account.
- `CLOUDFLARE_ACCOUNT_ID` — your Cloudflare account ID.

## Auth, multi-tenancy & jurisdiction routing (Task #3)

`gefi-auth` now verifies GeFi's **GitHub OAuth app user tokens** through
GitHub's app-specific token-check endpoint. `gefi-api` calls it over a private
`AUTH` service binding, then hydrates roles and tenancy from current regional
D1 memberships. Invalid/revoked identities return 401; missing configuration,
provider outage or rate limiting returns 503 with no fallback principal.

See [AUTHENTICATION.md](./AUTHENTICATION.md) for credentials, deployment order,
region selection, user/service audiences and validation commands. The verifier
is implemented here; deployment and live OAuth validation require operator
configuration. OAuth browser redirects/code exchange and WebAuthn are outside
this adapter's scope.

Surface area:

- `GET /v1/auth/me` — hydrated principal + tenant slice from D1.
- `POST /v1/auth/onboard` — first-time tenant + user + membership
  creation. Loose auth: accepts a token without GeFi custom claims.
- `POST/GET/DELETE /v1/api-keys[/:id]` — tenant-scoped API keys; the
  raw secret is shown once and stored as `sha256(secret)`.
- `POST /v1/kyc/start` — picks a provider for `(entity_type,
  jurisdiction)` and returns the hosted verification URL.
- `GET /v1/kyc/status` — current evidence + outstanding sanction hits.
- `POST /v1/kyc/webhook[/:provider]` — provider callback; on approve
  runs sanctions screening and either bumps `tenants.kyc_tier` or
  suspends the tenant on a hit.

Packages:

- [`packages/auth`](./packages/auth) — claim vocabulary
  (`GefiAuthClaims`, action / resource enums), CASL-style RBAC matrix
  (`canPerform()`), subscription→KYC tier map, plus header /
  payload-peek helpers (`extractBearer`, `peekJurisdiction`). Token
  verification runs in the private `gefi-auth` Worker.
- [`packages/integrations`](./packages/integrations) — KYC + sanctions
  provider interfaces with stubs and real Onfido / OpenSanctions
  implementations. The factories fall back to stubs that **fail
  closed** when the live provider's secret is missing.

D1 schema: `workers/api/migrations/0001_init_auth.sql` creates
`tenants`, `users`, `memberships`, `api_keys`, `kyc_evidence`,
`sanction_hits`, `compliance_events`. Every row is keyed on
`tenant_id` + `jurisdiction`.

## Compliance engine (Task #4)

Adds a self-contained jurisdictional rule book + a hash-chained audit
ledger anchored to Polygon, served by the `gefi-compliance` Worker.
Operator runbook: [`COMPLIANCE-SETUP.md`](./COMPLIANCE-SETUP.md).

Surface area (internal — Service binding only, gated on
`COMPLIANCE_INTERNAL_TOKEN`):

- `POST /events` — receive a platform event, evaluate rules, append a
  hash-chained audit row, route any triggered cases to local counsel.
- `POST /audit/append` — append a free-form audit row (used by the
  inference / training pipelines for verifiable run hashes).
- `GET /audit/proof/:event_id` — Merkle inclusion proof + the latest
  anchor row, sufficient for an external auditor to verify on-chain.
- `GET /cases?tenant_id=…&status=…` + `GET/PATCH /cases/:id` — case
  lifecycle (open → acknowledged → signed → closed, mirrored by the
  `ComplianceCase` Durable Object's SLA `alarm()`).
- `GET /residency/:tenant_id` — per-tenant data-plane attestation
  (D1 / R2 / KV ids + applicable regulators).
- `POST /admin/anchor` — close out the day's chain into a Merkle root
  + Polygon transaction (idempotent on the same root).
- `POST /admin/seed-directory` — seed `lawyer_directory` from the
  static directory baked into the engine package.

`gefi-api` proxies the customer-facing slice:

- `POST /v1/legal/dsar` — public DSAR intake (anyone can file).
- `POST /v1/legal/subpoena` — `compliance_officer` / `admin` only.
- `GET /v1/compliance/residency` — tenant residency attestation.

Packages:

- [`packages/compliance-rules`](./packages/compliance-rules) — typed
  rule book, 11 jurisdictions, each rule citing its source statute.
- [`packages/compliance-engine`](./packages/compliance-engine) —
  evaluator, Merkle primitives, mailer / Polygon-anchor / DocuSign
  provider abstractions (deterministic stubs + live HTTP impls
  guarded by secrets), lawyer/auditor directory + assignee picker,
  routing service.

D1 schema: `workers/compliance/migrations/0001_init_compliance.sql`
creates `audit_events` (hash-chained), `audit_anchors` (Merkle root +
Polygon tx), `compliance_cases`, `case_actions`, `lawyer_directory`,
`auditor_directory`, `tenant_assignments`,
`data_residency_attestations`. Lives on its own D1, separate from
`gefi-api`.

The audit chain is fully self-contained: even with no MailChannels /
Polygon / DocuSign secrets configured, the chain still produces
verifiable Merkle proofs locally, and CI can run the full suite
without any Cloudflare account.

## What's NOT in this task

- Marketplace + Stripe + onchain billing → **Task #5**.
- Federated learning orchestrator → **Task #6**.
- Persona dashboards (`app.gefi.io`) → **Task #7**.
- TEE / sovereign cloud routing → later phases.
