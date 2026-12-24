# ADR-0002: Deployment target and identity

- **Status: Accepted.** On 23 December 2026 the owner decided
  [1256-2, 1256-3 and 1256-4](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-7973674579)
  (sections 3 to 5) and [hosting, 1256-1](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8008708085) (section 2).
  On 24 December 2026 they decided the day-45 rows,
  [1256-5 to 1256-9](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8041106917) (sections 6 to 10).
- Merged to `main` on 15 December 2026 (#1351, merge `fa81f526`) **as a proposal only**. Merging
  it recorded no answer: on that date #1256 had no owner comment and no default had applied.
- Decision issue: #1256. Register rows 1256-1 to 1256-9 in `decisions.md`.
- Drafted: 14 December 2026 against `main` at `7ea8ec5531817c3022e870ff180d952d09533ff6` (Refs #1256).
- Supersedes nothing. ADR-0001 (accepted) stays as written; its deployment note follows in #1291 PR 2.

**Production keeps refusing.** Whatever is decided here, the API's production start-up
refusal (`requireSupportedRuntime` and `productionGate`, `apps/api/src/runtime-config.ts` L113-L141 since #1343) stays until the P0 gate review (#1287)
records "go" and a separate change, reviewed under that gate, lifts it.

## How this draft becomes a decision

1. The owner answers the day-15 rows (sections 2 to 5) on #1256 by 29 December 2026, or
   #1250 records each "default applied, not decided" on or after that date.
2. A follow-up PR amends this ADR with each answer. All four day-15 rows are answered
   (status above).
3. The day-45 rows (sections 6 to 10) are amended the same way. All five are answered (status above).

A recommended default below is a proposal from #1256. It is not an answer, and it cannot
apply before its date.

## Context on `main` (7ea8ec55, 14 December 2026)

| Fact | Evidence |
|---|---|
| The canonical web app is the Next app, built for Cloudflare Pages (OpenNext), project `gefi` | `platform/wrangler.jsonc` L1-L8; `platform/infra/pages/README.md`; `.github/workflows/pages-build.yml`, `pages-publish.yml`, `pages-verify.yml` |
| The canonical API is Node/Hono, run by `apps/api/src/serve.ts` on `@hono/node-server`, with PostgreSQL through `postgres`/Drizzle | `apps/api/package.json`; `packages/db/src/index.ts` L5-L6; ADR-0001 L97-L102 |
| Container images exist for api, web, quant and verifier | `platform/infra/docker/Dockerfile.{api,web,quant,verifier}`; `.github/workflows/platform-docker.yml` |
| The transitional deploy still ships three Workers: `gefi-auth`, `gefi-compliance`, `gefi-api` (EU and US) | `.github/workflows/deploy-cloudflare.yml` L262-L276 |
| The root `wrangler.jsonc` still defines a Jekyll Worker `gefi`, "for local preview"; whether a deployed Worker of that name exists is unconfirmed | root `wrangler.jsonc` L1-L14; #1291 |
| Web sign-in: Google OIDC with PKCE, state, nonce, `azp`, `email_verified`, and a sealed `HttpOnly`/`Secure`/`SameSite=Lax` session cookie; no `amr`/`acr` read | `apps/web/src/lib/google-session.ts` L32-L33, L78-L129; #1205 |
| The web proxy forwards the session's ID token to the API | `apps/web/src/lib/control-proxy.ts` L17-L25 |
| Token verification: the private `gefi-auth` Worker verifies Google ID tokens (JWKS) and GitHub OAuth app tokens (GitHub API); the API reaches it through an operator-run relay and accepts exactly two issuers | `infrastructure/cloudflare/workers/auth/src/google.ts` L1-L21, `index.ts`; `apps/api/src/identity-relay.ts` L5-L7; `apps/api/src/authorization.ts` L15-L39 |
| Tenancy: one organisation per API process; PostgreSQL requires a tenant | `apps/api/src/runtime.ts` L35-L47; `apps/api/src/index.ts` L85 |
| Record bytes live in PostgreSQL | `packages/db/src/schema.ts` L276-L282 |
| No rate limiting exists in the canonical API | `git grep -n -i "rate.\?limit" -- platform/apps/api/src` returns no non-test match |
| Open migration decisions D-02 to D-04 | `decisions.md` (moved from `migration-tasks.md`) |

## 1. Affected services (for every section)

| Service | Path | Hosting today |
|---|---|---|
| Web app | `platform/apps/web` | Cloudflare Pages project `gefi` |
| Control API | `platform/apps/api` | none in production; local and container builds |
| Identity verifier | `infrastructure/cloudflare/workers/auth` | Worker `gefi-auth` (deploy job L262) |
| Identity relay | `platform/apps/api/src/identity-relay.ts` (+ `identity-relay-main.ts`) | operator-run beside the API |
| Transitional API and compliance Workers | `infrastructure/cloudflare/workers/{api,compliance}` | deploy jobs L267-L276 |
| Quant demo service | `platform/services/quant-engine` | demo only (`GEFI_MODE=demo`); #1258 row 6 |
| Verifier | `platform/services/zk-verifier` | container image only |
| Database | PostgreSQL (`packages/db`) | none in production |
| Root Jekyll Worker | root `wrangler.jsonc` | unconfirmed |

## 2. Hosting (row 1256-1; day 15)

**Decided 23 December 2026: (a).** This authorizes no provisioning, spending, deployment or Worker
deletion. The region is row 1256-5
(section 6). For staging, the owner chose [Google Cloud, Frankfurt](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8033958604) (`europe-west3`).

| Option | What changes | Compatibility evidence | Risk |
|---|---|---|---|
| (a) Web on Pages; API, workers and PostgreSQL in one managed region **(proposed default)** | API, relay, verifier and database run as containers or managed services in one region; Pages unchanged. Retire the `gefi-api` and `gefi-compliance` deploy jobs and any deployed root Jekyll Worker | Matches ADR-0001; the Pages pipeline and #1205 already run; Dockerfiles exist for api, web, quant, verifier; the API uses `@hono/node-server`, `node:fs`/`node:http` modules (e.g. `identity-relay.ts`, `admission-bundle-runtime.ts`) and `postgres` | A second platform to operate (region provider, secrets, backups). Needs #1284 staging. |
| (b) Everything on Cloudflare Workers | Port `apps/api` to Workers; database through a Workers-reachable PostgreSQL (e.g. Hyperdrive) or D1 | **No evidence yet.** Hono runs on Workers, but `apps/api` imports Node-only modules (at `49803a89`, 15 non-test, non-fixture files under `apps/api/src` import `node:fs`, `node:http`, `node:net` or `node:child_process`; 13 did at `7ea8ec55`), and `packages/db` uses the `postgres` TCP driver. Contradicts ADR-0001 | Rewrite risk; would need a compatibility spike before choosing. |
| (c) Everything on a container platform at another provider | Move the web app off Pages too | `Dockerfile.web` exists; but the Pages build, preview and fork workflows and #1205's cookie/host settings would be redone | Loses the working Pages pipeline. |

Rollback and break-glass authority: the owner, with each use logged and reviewed at the next gate
review (row 1258-8, decided 23 December 2026).
Retiring a deploy job is a separate PR owned by the CI coordinator (S02) and follows #971's
order; this ADR does not edit workflows.

## 3. Identity provider and MFA (row 1256-2; day 15)

**Decided 23 December 2026: (i).** MFA enforcement stays off until a test sign-in shows whether
Google's ID token carries `amr` or `acr`. That sign-in has not been run. If it shows neither, the
provider becomes (ii) before #1287. GitHub is still in the committed `staging` and `prod` issuer
lists; removing it is a separate change.

| Option | Affected files | Compatibility evidence | Open check |
|---|---|---|---|
| (i) Google OIDC from #1205, with an enforced MFA value **(proposed default)**; GitHub OAuth only in development | `google-session.ts` (#1273), `workers/auth/src/google.ts` and `authorization.ts` (#1272) | Sign-in, session and verifier exist on `main`. Nothing reads `amr` or `acr` today | Whether Google ID tokens for the accounts partners will use carry `amr`/`acr` at all: the operator check in section 11. If they do not, the proposed default switches to (ii) before #1287, and staging records the MFA check as not met. |
| (ii) A managed OIDC provider that enforces MFA | New issuer in the Worker or API allowlist; new sign-in client in `apps/web` | None in the repository | Provider choice and cost; account linking (D-03: never by email). |
| Alternative control | A managed Google domain that enforces two-step verification | Organisational, not a token claim | Evidence would be an admin-console record, not a claim; partners outside the domain are not covered. |

## 4. Token verifier (row 1256-3; day 15)

**Decided 23 December 2026: (i).** The MFA check in it follows section 3.

| Option | Affected files | Compatibility evidence |
|---|---|---|
| (i) The `gefi-auth` Worker with a configured issuer allowlist and the MFA check; the API reads the same allowlist **(proposed default)** | `workers/auth/src/` and `apps/api/src/authorization.ts` (single writer: #1272) | Exists and is tested; the relay holds no secret and caches nothing (`identity-relay.ts` L5-L7). Keeps a Cloudflare dependency in the API's request path. |
| (ii) An in-API JWKS verifier behind `ApiSecurity` | `apps/api` only; retires the relay | `ApiSecurity.verifyIdentity` is already an injected adapter (`authorization.ts` L5-L11), so the seam exists; no in-API JWKS code exists. GitHub tokens cannot be verified by JWKS (they need GitHub's API), which suits "GitHub in development only". |

## 5. Session issuer (row 1256-4; day 15)

**Decided 23 December 2026: (i).**

| Option | Compatibility evidence |
|---|---|
| (i) `apps/web`, as since #1205 **(proposed default)** | Implemented: sealed session cookie and logout in `google-session.ts`. |
| (ii) An external ingress | Assumed by the staging handoff in `docs/canonical-authorization.md` L118-L124; no ingress exists; adds an untested operator step. |

## 6. Region (row 1256-5; day 45)

**Decided 24 December 2026: the proposed default** ([answer](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8041106917)). Row 1254-2 is the home
jurisdiction only, and which one that is has not been recorded, so the production region has no
name yet. Staging is in Google Cloud, Frankfurt.

Options: any single region. Proposed default: one region in the #1254 jurisdiction (row
1254-2), unless the first partners need another. Cross-region routing needs a #1257 data-class
answer (row 1257-1). Affected: the API, database, relay and backups (#1284). Evidence: none
needed until a provider is chosen; the transitional `gefi-api` Worker's `eu` and `us`
environments are not a region decision.

## 7. Tenancy (row 1256-6; day 45)

**Decided 24 December 2026: (c)** ([answer](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8041106917)).

| Option | Compatibility evidence |
|---|---|
| (a) One deployment per organisation | Matches `runtime.ts` L35-L47 (one organisation per process) today. |
| (b) Shared, with row-level security | Needs per-request tenant derivation, which does not exist. |
| (c) Per-organisation deployments for pilots, with row-level security enforced anyway **(proposed default)** | Today's process model plus #1274. |

## 8. Record bytes (row 1256-7; day 45)

**Decided 24 December 2026: PostgreSQL for now** ([answer](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8041106917)).

PostgreSQL for now (proposed default; `schema.ts` L276-L282). An object store is filed only
when #1257 allows a public source or customer files (rows 1257-1, 1257-3). D-04 stays open
until then.

## 9. Rate-limit store (row 1256-8; day 45)

**Decided 24 December 2026: the Node API, keyed by verified subject** ([answer](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8041106917)).

Options: the Worker, or the Node API. Proposed default: the Node API, keyed by verified
subject. Evidence: no rate limiting exists in `apps/api/src` today, so either option is new
code; keying by verified subject needs the verifier output of section 4.

## 10. Secret store (row 1256-9; day 45)

**Decided 24 December 2026: the proposed default** ([answer](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8041106917)). For staging, the region's
secret manager is Google's Secret Manager. This creates no store and approves no spending.

Proposed default: the chosen region's secret manager for the API and database; Cloudflare
secrets stay for Pages and `gefi-auth`. #1282 fills its target column; #1283 references it.
No secret value is recorded in the repository.

## 11. Operator check: which assurance claims the ID token carries (no token retained)

Acceptance item on #1256: "a test sign-in with an account of the kind partners will use
records which assurance claims the ID token carries (names and values only, no token)."
This card is for the owner or an operator; no AI session runs it.

1. Use a non-production Google OAuth client and a test account of the kind partners will use,
   with two-step verification switched on.
2. Sign in once through the local web app at a named commit (`/sign-in`).
3. In the server process only, at the point where `google-session.ts` has verified the
   token (after L123), log **only** this object, then remove the log line:
   `{ amr: payload.amr ?? null, acr: payload.acr ?? null, auth_time: typeof payload.auth_time }`.
   Never log the token, `sub`, `email` or any other claim. Do not commit the log line.
4. Repeat with two-step verification switched off on the same account.
5. Record on #1256: the date, the commit, the account kind (for example "consumer Google account"
   or "managed domain account"), and the two logged objects. Record nothing else.
6. Outcome: if `amr` or `acr` differ between steps 3 and 4, option (i) can enforce MFA; if both
   are `null` or unchanged, record "MFA claim not available" and option (i) cannot enforce MFA
   by token.

Not run on 14 December 2026: it needs a sign-in by a person and OAuth client credentials.

## Consequences (once accepted)

- #1271, #1272, #1274, #1283 and #1291 can be relabelled `state:ready` when their other
  prerequisites land; the comments on #61 and #93 cite #1256.
- D-02 to D-04 in `decisions.md` point at this ADR.
- Nothing here enables production.
