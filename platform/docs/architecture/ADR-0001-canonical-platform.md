# ADR-0001: One canonical product and explicit migration boundaries

Date: 1 December 2026. Status: **accepted repository direction; deployment staged**.
Work item: [ENG-21 / #70](https://github.com/GenerativeFinance/gefi/issues/70).
Inspected source: `e3b419145fdd96f56a49b83523a7e81fdc571b10`.

## Decision and precedence

All new product screens and journeys target **`platform/apps/web`**.
`platform/apps/api` is the sole product control API. Useful requirements,
fixtures and primitives from earlier generations must enter through reviewed
adapters, rather than another product shell or a second mutable business ledger.

This decision supersedes conflicting instructions in older READMEs,
`SESSION-HANDOFF.md`, Jekyll build ledgers, design/code prompts and mock contracts.
Their completion checkboxes describe historical static/demo work, not canonical
implementation or accepted experiments. Preserve their useful requirements and
provenance; the current programme and model issues define delivery acceptance.

The decision does not establish feature parity, production deployment, secure
participant isolation or financial/proof validation. Inventory status and
intended authority are deliberately separate from implementation maturity.

## Language and capability authority

Owners below are accountable **module roles**, not invented individual
assignments. Existing issue links identify delivery work; D-01 covers maintainers.
Paths in this table are relative to `platform/`.

| Capability | Authoritative owner/path | Contract/current maturity | Delivery |
|---|---|---|---|
| Screens/navigation/content | Product UI — `apps/web` | Five routes; four hardcoded catalogue cards; no model detail | #94–#112, MIG-01/02 |
| Identity/permissions/organization scope | Control API — `apps/api` | `packages/schemas`; demo bearer auth and incomplete tenant gates | #58; transitional #61 |
| Durable state | Persistence — `packages/db`, API repositories | Drizzle/PostgreSQL schema; default API still MemoryStore and memory privacy maps, even with DATABASE_URL set | #59 |
| Public/worker contracts | Shared contracts — `packages/schemas` | Runtime Zod authority; OpenAPI incomplete | #62, MIG-04 |
| Deterministic financial graphs | Deterministic finance — `packages/calc` | Assumption/result schemas; TS runway prototype | #65/#88/#113 |
| Quant methods/features/reference cases | Quant research — `services/quant-engine` | Python Pydantic/NumPy prototype, not wired into API | #65/#85/#86/#87 |
| Tools and job orchestration | Control API — `packages/ai-tools`, `apps/api` | Typed operations; durable execution/artifacts staged | #66/#84 |
| Model definitions/manifests/results | Model/run registry — `apps/api` | Shared schemas and DB; distinguish slug, model UUID, run and experiment | #72/#73/#81 |
| Round governance and acceptance | Control API — `apps/api` | Owns enrollment/budgets/acceptance; Python owns numerical scheduling, not another ledger | #63/#64/#76 |
| Participant-local computation/data | Participant computation — `services/fl-client` | Python CLI synthetic demo, not enrolled WAN transport | #78/#79/#85 |
| Training/evaluation | Training — `services/fl-coordinator` | Local multi-client NumPy demo; optional Flower metadata does not establish distribution | #79/#86 |
| Supported numeric/protocol/proof relations | Proof adapters — `services/secure-aggregation`, `zk-verifier`; upstream adapter #74 | Rust for supported relations or measured systems needs; Python invokes prover tooling. XOR/metadata stubs are not workload proofs | #74/#75/#78/#80 |
| Grounded explanations/reports/review | Governance — API/web, Python computation | Evidence-bound narrative separate from calculation/prediction/generation; versioned review staged | #66/#73/#83/#108 |
| Marketplace/billing/entitlements | Commerce — `apps/api` | Adapt Cloudflare provider primitives; stub subscriptions are not production commerce | #71/#81/#106 |
| Data provenance/rights/features | Data contracts — API metadata + local workers | Versioned snapshots, rights and locality; not generic raw-data download | #85/#100 |
| Compliance/provider integrations | Governance — `apps/api` | Adapt Cloudflare rules/clients with explicit region, side effects and stub failures | #83/#104 |
| Portfolio/backtest/paper orders | Finance — API configuration + Python methods | Staged; no live broker execution inferred from legacy UI | #86/#103/#107 |
| Teams/bounties/learning/notifications | Respective product modules in API/web | Staged under shared auth/job/evidence contracts; no new shell implied by old YAML files | #84/#109–#111 |
| Release/config/recovery | Deployment — `infra` | Runnable API entry is Node `apps/api/src/serve.ts`; production gates open | #67/#69/#89/#93 |

TypeScript owns product configuration, deterministic calculations, control APIs,
permissions, orchestration and presentation. Python owns quant, ingestion,
features, statistical/generative methods, training and evaluation. Rust owns
supported exact numeric/proof/protocol responsibilities; no blanket rewrite.
Independent Python reference cases may verify TS math. They must not silently
become interchangeable production engines: record method, units, horizon, seed,
engine and version, and resolve numerical differences in #65.

## Source disposition and contracts

[service-ownership.csv](service-ownership.csv) assigns 49 tracked service/package/
content boundaries a disposition and target. `retain` means develop canonically;
`adapt` means extract reviewed primitives; `migrate` means move requirements/data
behind canonical contracts; `stage` means no implemented product commitment.
`retire-shell` and `maintain-then-retire` prohibit new competing product journeys.
All historical source remains tracked in this change.

Cloudflare API/compliance/web are separate transitional deployments with their
own D1 migrations, R2/KV, bindings and release history. Maintain necessary fixes
and operator continuity; do not mount their `/v1` router alongside the canonical
router or share independently mutated ledgers. PR #210's identity work remains
transitional until merged and explicitly adapted under #58/#62.

The Cloudflare dashboard, root Jekyll `/app`, playground and archived React/
Express shell are requirement/fixture sources. `_models`, posts, research, legal
content and prompts preserve source identity. Historical badges/seeded metrics
need review and never become release evidence. `backend/mock` and old app JS
remain opt-in reference fixtures; production failures must not fall back to
simulated successful payments, orders, reports or proofs.

[contract-migration.csv](contract-migration.csv) covers all 19 old OpenAPI files
and 12 additional contract sources. MIG-04/#62 must resolve:

| Conflict | Decision/gate |
|---|---|
| `/v1/me`, `/orgs`, slug `/models/:slug/run` vs canonical `/auth/me`, `/organizations`, UUID calculations | Explicit versioned adapters after authorization/parity tests; never guess slug-to-owned-model identity |
| Mock envelope/error/pagination/idempotency/SSE vs bare canonical JSON vs Cloudflare `{ok,...}` | One published versioned contract; validate clients and positive/negative cases before switching |
| Same `/v1/federation/rounds` in three generations | Path equality is not compatibility; adapt state, quorum, identities, commitments and proof semantics first |
| Tenant/persona vs organization/role; Python snake_case vs TS camelCase | Validated serialization and ownership mapping, never a union of permissions |
| TS unlimited runway `-1`, Python `null`, numeric schema; different MC/default behavior | #65 defines missing/non-finite/unit semantics and parity while preserving method identity |
| Partial canonical OpenAPI; crypto aliases are strings | Reconcile/generate against runtime validation and supported Python/Rust relations; negative/hash-context fixtures |
| Repeated `@gefi/*` names across workspaces | Package name is not authority; imports/builds use one explicit workspace and contract version |

## Deployment, trust and data boundaries

The initial canonical target is the existing **Node API and Next app runtime**,
private Python/Rust workers and PostgreSQL. A Workers hosting adapter requires
Node/database compatibility and runtime evidence first; there is no canonical
Workers entry/config establishing a production deploy. Existing Cloudflare CI
deploys another workspace. Root `wrangler.jsonc` serves Jekyll `_site`; `.replit`
starts Jekyll. Neither deploys `platform/apps/web` or the canonical control API.

```mermaid
flowchart LR
  B[Browser: platform/apps/web] --> A[TS control API]
  A --> D[(Canonical PostgreSQL)]
  A --> O[(Authorized artifact references)]
  A --> Q[Private Python quant/jobs]
  A --> V[Supported proof verifier]
  P[Independent participant: local data and training] --> T[Authenticated confidential transport]
  T --> A
  L[Transitional Cloudflare: separate D1/R2/KV] -. reviewed migration .-> A
```

This is a target diagram, not an executed deployment:

- The browser receives authorized summaries/artifacts. It cannot grant tenancy,
  assert trusted verification status or directly invoke privileged workers.
- PostgreSQL is the intended system of record. D1 data/IDs require snapshot,
  explicit identity/ownership mapping, digest/count reconciliation and restore
  tests before migration. Environment variables alone do not wire repositories.
- Artifact URIs are references, not authorization or proof of upload. Bind tenant,
  run, digest, storage identity, retention and access. Backend/region provisioning
  remains D-04; fabricated `r2://` paths are not uploaded evidence.
- Scoped worker credentials and bounded jobs separate computation/verification
  from authorized atomic acceptance. Credentials/witnesses/private rows stay
  outside public reports, logs and publication bundles.
- A real participant controls its data, process identity, credentials, storage
  and egress. Containers, service bindings or regions under one operator/account
  do **not** establish independent institutions or non-collusion. Current
  coordinator clients share one process. #79 must test role isolation and
  authenticated confidential transport before a real-data pilot.
- Routing/encryption at rest do not prove tenancy or residency. Operator access,
  backups/log retention and recovery belong in the threat/release model. Stub
  attestation and prototype proofs do not establish privacy/compliance claims.

## URL policy and remaining decisions

[legacy-route-map.csv](legacy-route-map.csv) maps 407 source routes, including all
92 root model pages, content collections, playground and both old React routers.
Source generation is part of the identity: identical paths on different hosts
are not necessarily the same resource. Targets are relative to the one
`platform/apps/web` application. `existing-partial` means a route file exists,
not parity; `staged` means the target does not exist.

No redirects, application routes or DNS changes are activated here. Keep legacy
sources on existing hosts until accepted cutover; canonical missing paths remain
404 (Next normalizes trailing slashes with 308 first). Do not add a catch-all redirect to `/workspace` or the catalogue to hide
missing features. MIG-01/02/07 preserve IDs/slugs, query, fragment, role context
and artifact references. Resolve collisions before aliases; review legal text
separately. Temporary redirects support reversible cutover; permanent redirects
follow accepted equivalents and host ownership. Explicit 410/404 retirement
never forwards POST bodies or credentials across origins. APIs use versioned
compatibility adapters, not page redirects.

[migration-tasks.md](migration-tasks.md) assigns seven pending migration tasks,
validation/rollback gates and unresolved decisions. Open: individual maintainers,
production hosts/DNS window, identity linking, artifact backend/regions, slug/ID
collisions and participant administration. These do not block this repository
ownership decision. [validation.md](validation.md) records the scope and evidence;
source coverage and local route probes do not establish live deployment or
92-model implementation.

## Deployment state recorded later

Added on 26 December 2026 (#1291). It changes nothing in the decision above.

- [ADR-0002](ADR-0002-deployment-and-identity.md), accepted on 23 December 2026, decides hosting: the
  web application on Cloudflare Pages, and the API, workers and PostgreSQL in one managed region. It
  authorizes no provisioning, spending, deployment or Worker deletion.
- Root `wrangler.jsonc` still defines the old Jekyll Worker `gefi`, for local preview only. A read-only
  listing on 26 December 2026 showed that a Worker with this name still exists in Cloudflare, last changed
  on 4 December 2026. What it serves, and at which address, was not established. ADR-0002 row 1256-1 says
  to retire it; the owner does that in Cloudflare.
- `gefi.io` answers 404 for the old `/trust`, `/dpa` and `/leaderboard` pages (checked the same day).
- The claim files of the old site are in `archive/2026-jekyll-claims/` and are no longer built.
