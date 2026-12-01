# Dependency remediation — ENG-12 / #60

Validated on 1 December 2026 against the canonical `platform/` workspace,
starting at `84f437f82a0e183519dc1dee4d695db40ce4cd3d`. Exact source,
lockfile SHA-256, runtime, scan timestamps, and returned statuses are recorded
in [the evidence directory](evidence/2026-12-01/). This is source and local
compatibility evidence; it does not inspect or certify a deployed service.

## Inventory and resolutions

The pinned-tool baseline production audit reproduced **23 advisory matches:
1 critical, 7 high, 14 moderate, 1 low**. After reconciling PR #212 with main
`1d24c7c`, both the production and all-dependency inventories report **zero
matches**. The earlier two moderate tooling dispositions below are historical
and currently inactive; the gate still enforces them if those findings recur.
See [merge-resolution evidence](evidence/2026-12-01/merge-resolution/README.md).
Counts are registry entries, not demonstrated deployed-service exploits.

| Package / role | Baseline resolution | Candidate resolution |
| --- | --- | --- |
| Next.js / web server | 15.5.25 | 15.5.29 |
| eslint-config-next / matching build tooling | 15.5.25 | 15.5.29 |
| sharp / Next's optional image decoder | 0.35.4 | 0.35.6 |
| Zod / all seven consumers | 3.25.76 | 4.6.7 |
| drizzle-orm / PostgreSQL adapter | 0.39.3 | 0.45.4 |
| drizzle-kit / schema tooling | 0.30.6 | 0.31.11 |
| Hono / API router | 4.13.7 | 4.13.23 |
| @hono/node-server / HTTP adapter | 1.19.17 | 2.1.11 |
| PostCSS / Next dependency | 8.4.31 | 8.5.34 |
| source-map-js / build source maps | 1.2.1 | 1.3.0 |
| shell-quote / optional Gel peer tooling | 1.10.0 | 1.12.0 |
| Vitest / tests | 3.2.7 | 4.1.12 |
| Vite / shared Vitest peer | 7.3.6 | 7.3.8 |
| brace-expansion / lint tooling | 1.1.18, 5.0.9 | 1.1.22, 5.1.2 |

React/React DOM remain 19.1.0; main's postgres.js resolution is 3.4.10.
The conflict resolution preserves main's database schema and service contracts. Zod 4 requires explicit string
keys in `z.record`; the three record schemas were migrated. Compatibility
tests cover their numeric values, arbitrary audit payloads, defaults, and
flattened validation errors. Existing financial-calculation tests still run.

Resolutions use supported direct dependency ranges. Four narrow-purpose
overrides are recorded in `pnpm-workspace.yaml`: Next still pins PostCSS
8.4.31, so its dependency uses patched 8.5.34; Drizzle Kit retains main's esbuild 0.25.12 override; every source-map-js consumer
uses a patched compatible 1.x; Gel's shell-quote uses a patched compatible
1.x. The latter was detected after Drizzle's optional Gel peer was resolved.
An explicit root Vite 7 dev dependency supplies Vitest's supported peer,
preventing reuse of vulnerable auto-installed 7.3.6. Updating Vitest also
removes the affected Tinypool worker dependency. No advisory IDs are ignored.

## Applicability of the 23 baseline entries

Classifications below are source-based inferences, not deployment probes.
Every entry was patched regardless of whether its prerequisites were observed.
The raw baseline preserves affected/patched ranges, severity, and package paths.

| Advisory | Source applicability / prerequisites |
| --- | --- |
| [GHSA-2464-fhr4-w9xw](https://github.com/advisories/GHSA-2464-fhr4-w9xw), [GHSA-wq5f-xc86-pv6w](https://github.com/advisories/GHSA-wq5f-xc86-pv6w) | Conditional runtime image-decoding risk involving librsvg, particularly glibc Linux. No application `next/image` component is currently used, but Next's default optimizer is reachable and local SVG assets exist. Do not infer absence of exposure from lack of a component. Both Next and sharp are patched; Linux CI exercises the native decoder. |
| [GHSA-p3m5-59mp-jv5r](https://github.com/advisories/GHSA-p3m5-59mp-jv5r) | Conditional App Router runtime DoS requiring a Server Action. The app uses App Router but has no `use server` action declarations. Patched in Next. |
| [GHSA-4jqv-mc3x-m676](https://github.com/advisories/GHSA-4jqv-mc3x-m676), [GHSA-mcj8-r9mp-w47p](https://github.com/advisories/GHSA-mcj8-r9mp-w47p) | Conditional runtime SSG/ISR cache poisoning. Static pages exist; self-hosted/proxy cache configuration was not inspected. Treat as potentially applicable; patched in Next. |
| [GHSA-7qx7-33qx-rqx2](https://github.com/advisories/GHSA-7qx7-33qx-rqx2) | Runtime image-optimizer SVG rejection bypass. Default SVG rejection remains enabled; production regression checks a 400 response for a local SVG. Patched in Next. |
| [GHSA-f3mh-rxg3-f5g2](https://github.com/advisories/GHSA-f3mh-rxg3-f5g2) | Conditional Edge runtime cookie/header exposure. No Edge runtime route declarations observed. Patched in Next. |
| [GHSA-pc58-hwjq-p385](https://github.com/advisories/GHSA-pc58-hwjq-p385) | Conditional self-hosted forwarding of fetched responses. No custom response-forwarding route observed; deployed infrastructure was not inspected. Patched in Next. |
| [GHSA-gpj5-g38j-94v9](https://github.com/advisories/GHSA-gpj5-g38j-94v9) | Conditional runtime SQL identifier injection. Canonical API currently uses memory storage, DB schemas have static identifiers, and no untrusted `sql.identifier`/alias construction was observed. The exported PostgreSQL adapter still needs a patch before durable storage work. Query-generation and live PostgreSQL tests verify delimiter escaping and bound values. |
| [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) | Runtime validation of untrusted API requests is reachable. Zod is upgraded everywhere; regression verifies oversized constrained arrays stop before parsing elements. This does not add application body limits or length constraints to currently unbounded calculation arrays. |
| [GHSA-qx2v-qp2m-jg93](https://github.com/advisories/GHSA-qx2v-qp2m-jg93), [GHSA-6g55-p6wh-862q](https://github.com/advisories/GHSA-6g55-p6wh-862q), [GHSA-fxqj-rqcc-2cmp](https://github.com/advisories/GHSA-fxqj-rqcc-2cmp), [GHSA-r28c-9q8g-f849](https://github.com/advisories/GHSA-r28c-9q8g-f849) | Build-time CSS/stringification/source-map paths. CSS is repository-owned; no user CSS parsing endpoint was observed. Appears in the production inventory because Next declares PostCSS as a dependency. Patched with a compatible PostCSS override and verified through a real production build. |
| [GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q) | Build-time indexed source-map parsing; no application source-map ingestion endpoint observed. Updated all consumers, including Tailwind's development dependency path. |
| [GHSA-5r4p-p66f-jhc7](https://github.com/advisories/GHSA-5r4p-p66f-jhc7), [GHSA-rmxm-3fg6-px4f](https://github.com/advisories/GHSA-rmxm-3fg6-px4f) | Conditional runtime double-decoding through `serveStatic`. The API does not install this middleware. Router and HTTP adapter patched. |
| [GHSA-jpvv-r467-5p4w](https://github.com/advisories/GHSA-jpvv-r467-5p4w) | Conditional runtime HTTP adapter/reverse-proxy path interpretation mismatch. Adapter is used; reverse-proxy configuration was not inspected. Patched and real HTTP/CORS/validation regression added. |
| [GHSA-4m76-xfj5-7975](https://github.com/advisories/GHSA-4m76-xfj5-7975) | Conditional runtime `mount` forwarding; no `mount` use observed. Hono patched. |
| [GHSA-h7mg-cq63-vhpq](https://github.com/advisories/GHSA-h7mg-cq63-vhpq) | Conditional runtime RegExpRouter wildcard middleware bypass. The API has wildcard middleware; exact vulnerable route sets were not demonstrated. Hono patched. |
| [GHSA-46wx-v44x-9hh2](https://github.com/advisories/GHSA-46wx-v44x-9hh2), [GHSA-4h7h-rv7c-7m2v](https://github.com/advisories/GHSA-4h7h-rv7c-7m2v), [GHSA-3gg2-335m-rxc6](https://github.com/advisories/GHSA-3gg2-335m-rxc6) | Conditional runtime CSRF, multipart form-validator, and CSS helper paths, respectively. None of these helpers is used by the API. Hono patched. |

## Historical tooling dispositions (currently inactive)

The machine-readable [dispositions](dispositions.json) retain owner,
evidence, expiration, and release consequence. Neither finding remains in the
post-merge audit: main provides patched esbuild and minimatch 11.0.10. If either
finding recurs, its retained disposition expires at **2026-12-15
00:00 UTC** and automatically fail the advisory gate if still present then.
They do not waive any high/critical finding or remove entries from JSON.

| Finding | Evidence and bounded release disposition |
| --- | --- |
| [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99), esbuild 0.18.20, moderate | Nested only under Drizzle Kit's deprecated ESM loader. Inspected core-utils uses `transform`/`transformSync`, not `serve` or `build`; the exposed development-server precondition is not part of this application or CI. Owner: guillaumelauzier. Trusted migration tooling only until expiry; exposing a development server blocks release immediately. Replace the upstream loader rather than forcing a potentially incompatible esbuild 0.x change. |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), minimatch 10.2.6, moderate | Used by typescript-estree for repository lint/build globs; absent from production inventory. Consumer declares `^10.2.2`, while the advisory requires 11.0.1. Owner: guillaumelauzier. Trusted repository globs only until expiry; untrusted glob ingestion blocks release immediately. Upgrade the consumer through a supported resolution. |

## Validation and CI contract

Node **24.22.3** (`.node-version`) and pnpm **10.33.3**
(`packageManager`) are the exact validation and CI tools. Local host:
macOS arm64. PostgreSQL **16.16**, started temporarily on localhost via
`embedded-postgres@16.16.0-beta.19` outside the application tree, was shut
down and removed after testing. CI uses a separate PostgreSQL 16 service.

Reproduce from `platform/` with those tools:

```sh
pnpm install --frozen-lockfile
pnpm audit:prod
pnpm audit:all
pnpm typecheck
pnpm test
pnpm test:security
TEST_DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/DB pnpm --filter @gefi/db test:integration
pnpm build
pnpm --filter @gefi/web test:production
```

The integration command fails when its database URL is absent; it does not
silently skip. It uses a transaction-local temporary table for actual
insert/select/update/delete and malicious-identifier/value regressions.
Image checks cover SVG decoding, PNG resizing, malformed-image recovery,
the production optimizer, and default SVG refusal. These are regressions,
not exploit demonstrations of memory-corruption bugs on every native target.

The dedicated `Platform dependency security` workflow leaves the broader
foundation work in #67 independent. It scans the candidate lockfile before
install, fails closed on malformed/failed registry responses, fails every
high/critical finding in both scopes, and enforces active disposition expiry.
It uploads raw JSON, stderr, all findings, environment/source/lockfile
provenance, and the candidate lockfile even when the gate fails. The separate
compatibility job runs install/typecheck/tests/build, PostgreSQL CRUD, and
production web/image checks on Linux. This workflow is a required release
condition; repository branch-protection configuration remains the scope of #89.

No deployment, Python/Rust audit, production database migration, or broad
application authentication change is claimed by this work.
