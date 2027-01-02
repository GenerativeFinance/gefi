# Canonical local demo stack

Issue #69 / ENG-19 repairs the canonical Docker paths and makes the supported
runtime explicit. This stack is a **local demonstration**, with in-memory
control-plane state and simulated proof verification. PostgreSQL availability
is probed; it does not make the existing memory repository durable.

## Start from a clean checkout

Requirements: Docker Engine with Compose v2, internet access for base images,
npm/Python/crates and the web's existing Google font build assets. From the
repository root:

```sh
docker compose -f platform/infra/docker/docker-compose.yml config
docker compose -f platform/infra/docker/docker-compose.yml build --no-cache
docker compose -f platform/infra/docker/docker-compose.yml up -d --wait --wait-timeout 180
curl --fail http://127.0.0.1:8787/ready
curl --fail http://127.0.0.1:3000/ready
```

Open <http://127.0.0.1:3000/workspace> and run a scenario. The browser calls
`/api/control/v1/...` on its web origin; the web server forwards to
`API_INTERNAL_URL=http://api:8787`. No container DNS name or browser-local
`localhost:8787` fallback is embedded in the JavaScript bundle. The same web
image can receive a different API origin at runtime without rebuilding it.
The previous `NEXT_PUBLIC_API_BASE` setting is retired.

Only web and API ports bind to host loopback. To change host ports, set
`GEFI_WEB_PORT` / `GEFI_API_PORT` when running Compose. Service ports inside
the network remain unchanged. PostgreSQL, quant and verifier have no published
host ports. Demo database credentials in this file are for this isolated stack.

```sh
docker compose -f platform/infra/docker/docker-compose.yml logs
docker compose -f platform/infra/docker/docker-compose.yml down
# Explicitly discard this demo's database volume if wanted:
docker compose -f platform/infra/docker/docker-compose.yml down --volumes
```

API memory state is lost on process restart, regardless of database volume
retention. The bounded smoke runner uses a uniquely named project and cleans
up only its own containers and demo volumes.

## Paths and addresses

All four application build contexts resolve to `platform/` from the Compose
file in `platform/infra/docker/` (`../..`). Dockerfile paths resolve within
that context. The context excludes local dependency/build trees and `.env`
files. Node images install the committed lockfile with pnpm 10.33.3 under
Node 24.22.3; the API retains tsx because its current source entry point needs
it. Quant uses Python 3.12; verifier builds with Rust stable and `--locked`.
Actual compiler/image versions are preserved in clean-build logs.

The API image also holds Python and the files of the registered models, because the API starts each
model run itself. A model runs only where `GEFI_VALUATION_PYTHON=/usr/local/bin/python3.12` is set, and an
evidence file is accepted only where `GEFI_SOURCE_ROOT=/app` is set. Staging sets both; this demo stack,
which has no project storage, sets neither. The build fails if a model file is missing or is not the
reviewed one, and the smoke runs the venture round pack's three models on their frozen inputs.

| Caller | Runtime address | Purpose |
| --- | --- | --- |
| Browser | `/api/control` on the web origin | API requests; no cross-origin deployment fallback |
| Web container | `API_INTERNAL_URL=http://api:8787` | Server-side control API forwarding |
| API container | `DATABASE_URL=postgres://...@postgres:5432/gefi` | Actual database availability probe, not durable API storage |
| API container | `QUANT_ENGINE_URL=http://quant:8090` | Quant service readiness |
| API container | `ZK_VERIFIER_URL=http://verifier:8092` | Verifier readiness and explicit demo adapter endpoint |

The control API owns HTTP orchestration. Quant is a long-running Python
calculation process; verifier is a separate Rust simulation. These processes
are not Cloudflare Workers. No SecAgg/coordinator/client/prover orchestration,
production queue, data transport, or genuine proof support is added here.
The TypeScript/Rust adapters use the shared versioned contract accepted in
#62 / PR #211. Their shared JSON schema and Rust contract crate are included
in Docker contexts. No successful genuine proof is claimed by this stack
smoke. Its bounded financial contract uses actual TypeScript and Python
runway calculations.

## Explicit configuration and production boundary

API startup requires `GEFI_MODE=demo` or `GEFI_MODE=production`; there is no
implicit demo selection. Only explicit demo mode permits memory storage and
local default quant/verifier addresses. Even demo mode rejects malformed URLs
and ports. The packaged Python service and Rust simulation also require
explicit `GEFI_MODE=demo`.

Production API configuration requires `NODE_ENV=production`, `DATABASE_URL`,
`QUANT_ENGINE_URL`, and `ZK_VERIFIER_URL`; invalid service origins, embedded
credentials, paths, query strings and loopback destinations are rejected.
After validation, **production API startup remains blocked** until durable
repositories (#59) and genuine proof verification (#75) are implemented.
Valid-looking environment values must not enable a memory-backed production
server or a proof-shaped success. This is an explicit capability guard, not
an implementation of either prerequisite.

The web validates `GEFI_MODE` and `API_INTERNAL_URL` when `next dev` or
`next start` runs. Production mode requires an explicit non-loopback HTTP(S)
origin. Build-time environment values are not used as a runtime substitute.
HTTP inside an operator-managed private service network is supported; external
TLS, authentication, tenant isolation and deployment policy remain separate
foundation/release requirements. The default Compose file is not a production
deployment profile.

## Health and readiness

| Endpoint | Meaning |
| --- | --- |
| API `/live` | Process is serving; 200 even if dependencies are down |
| API `/ready` and configured `/health` | Fresh database `SELECT 1` and identity-checked quant/verifier `/ready` probes; 503 on outage or malformed response |
| Web `/ready` | Control API readiness through the configured runtime origin; 503 if unavailable or not ready |
| Quant `/ready` | NumPy computation is available; explicitly demo, `productionReady=false` |
| Verifier `/ready` | Service is reachable in demo mode, with `proofVerification=unavailable` and `productionReady=false` |

API HTTP/database probes have two-second deadlines. The web proxy has a
five-second upstream deadline and reports a 503 without falling back to another
server. Readiness is recomputed per request, so outage and recovery change the
returned status after startup. Compose's health-based `depends_on` orders
startup only; it is not a replacement for these ongoing probes.

## Evidence and smoke reproduction

```sh
python3 platform/scripts/docker-smoke.py
```

This performs resolved-context assertions, clean image builds, nine negative
startup probes, healthy startup, actual container DNS/quant/verifier calls,
browser-origin proxy → API organization/model/scenario/runway operations, and
PostgreSQL/quant/verifier/API outage-and-recovery probes. It saves command exit
codes, runtime versions, build/startup/negative/service logs, actual calculation
output, resolved Compose configuration and tested revision under
`platform/infra/docker/reports/`. Failure output is retained and cleanup runs
on both success and failure. The `Platform container stack` CI job uploads
that directory even when a check fails.

`docker compose start` can succeed without starting anything when it takes a
stopped container for a running one. Each recovery therefore checks that the
container has a new start time, and starts it again for up to 15 seconds if not.
`result.json` counts these as `skippedStarts`. The service must still become
ready within 45 seconds.

### Merge gate: `Platform / Containers` (#963)

Canonical platform CI runs the same smoke as the `Platform / Containers` lane,
which `Platform / Required` counts on every pull request and push to `main`.
`ci/containers.py` reads each Dockerfile that `docker-compose.yml` builds and
maps an image to the paths its `COPY` lines take from `platform/`. Workspace
manifests and lockfile, `packages/`, `contracts/`, `.dockerignore`,
`.node-version`, `infra/docker/`, this smoke runner, the map itself, the
range it reads (`ci/change_range.py`) and both container workflows mark every
image. The change is the tested event's own range: a pull request's test merge
against its base, and for a push the event's `before..after`, so every commit
of a multi-commit push counts. When it reaches any image, the lane runs the
full smoke; otherwise it passes with the reason `not affected: 0 of N changed
paths in any Docker context (<range>)`. An unparseable Dockerfile (`ADD`,
JSON-form or variable `COPY`), a missing Dockerfile, a diff that cannot be
computed or a range that cannot be proved (a manual dispatch, a created or
forced ref, a push base that cannot be fetched) runs the full smoke.
Copy a new path into an image with a plain `COPY`, and
`ci/tests/test_containers.py` checks the map against every Dockerfile.

Raw smoke reports from that lane are uploaded as `containers-smoke-<sha>`; the
normalized lane report is `platform-containers`. `platform-docker.yml` still
runs on every push to `main`, because canonical CI cancels superseded main runs.

Local Docker validation may be blocked where Docker is unavailable. Local
unit/typecheck/build results and actual Linux Docker CI results are reported
separately; a configured or proposed smoke runner is not evidence it passed.
