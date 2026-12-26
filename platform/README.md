# GeFi Platform (Next.js + Node control API + Python + Rust)

Canonical product workspace: **`platform/apps/web`** for every new screen and
`platform/apps/api` for the product control API. The current runnable API is a
Node/Hono server; a Workers deployment adapter is not implemented here.

Read [ADR-0001](docs/architecture/ADR-0001-canonical-platform.md) for language
ownership, tracked source/contract inventory, trust boundaries and migration.
[Pending tasks](docs/architecture/migration-tasks.md) distinguish existing
prototypes from staged product capability. Older Jekyll, Cloudflare, playground
and legacy shells are requirements/adaptation sources, not new product targets.

## Layout

```text
platform/
├── apps/web                 # Next.js + Tailwind
├── apps/api                 # Hono control-plane API
├── packages/{schemas,db,calc,ai-tools}
├── services/
│   ├── fl-coordinator       # FedAvg vertical slice (NumPy; Flower-ready)
│   ├── fl-client
│   ├── quant-engine         # pinned models; main.py is a demo service only
│   ├── secure-aggregation   # Rust SecAgg service
│   ├── zk-prover            # operator-local FZKML research-fixture prover (no EZKL)
│   └── zk-verifier          # Rust verification service
├── circuits/                # empty placeholders (.gitignore only)
└── docs/                    # threat-model, protocol, privacy-accounting
```

Shared service wire contracts and reproduction commands: [`contracts/README.md`](contracts/README.md).

## Quick start

The supported container stack is an explicit local demo. See
[Docker setup, runtime configuration and readiness](infra/docker/README.md).
Production API startup is blocked until durable repositories and genuine
verification are implemented; URLs alone do not enable those capabilities.

Container, runtime and dependency validation use Node 24.22.3 (`.node-version`)
and pnpm 10.33.3 (`packageManager`). See the
[dependency inventory, release policy and upgrade evidence](security/dependency-advisories.md).

```bash
cd platform
pnpm install
pnpm --filter @gefi/api test
pnpm --filter @gefi/calc test

# API + web (two terminals)
GEFI_MODE=demo pnpm --filter @gefi/api dev
GEFI_MODE=demo pnpm --filter @gefi/web dev
```

Open http://localhost:3000 — workspace + federation console talk to http://localhost:8787.

### Federated learning slice (Python)

```bash
python3 services/fl-coordinator/coordinator.py --clients 3 --simulation
python3 services/fl-client/client.py --participant-id bank-a --seed 1 --simulation
```

### Quant engine

```bash
pip install -r services/quant-engine/requirements.txt
GEFI_MODE=demo uvicorn main:app --app-dir services/quant-engine --port 8090
```

### Rust crypto services

```bash
cargo test --manifest-path services/secure-aggregation/Cargo.toml
cargo run --manifest-path services/secure-aggregation/Cargo.toml
GEFI_MODE=demo cargo run --manifest-path services/zk-verifier/Cargo.toml
```

### ZK prover simulation fixture

The legacy manifest helpers write only `prover: deterministic_stub` metadata, never proof bytes, and refuse to run without `--simulation`. See `services/zk-prover/README.md` for the genuine `fzknum-1.0.0` fixture and the capability registry.

```bash
python3 services/zk-prover/prove.py client-update --simulation \
  --model-hash "$(printf 'a%.0s' {1..64})" \
  --update-commitment "$(printf 'b%.0s' {1..64})" \
  --out "$(mktemp -d)/simulation"
```

## Privacy claim

See `docs/threat-model.md`. These are intended protocol boundaries, not guarantees established by the local demos. See `docs/limitations.md` and the ADR; current SecAgg, accountant and proof paths contain prototypes/stubs.

## Environment

| Variable | Purpose |
|----------|---------|
| `GEFI_MODE` | Explicit `demo` or `production`; production API capabilities are currently blocked |
| `DATABASE_URL` | PostgreSQL readiness probe in demo, or durable storage when a provisioned `GEFI_ORGANIZATION_ID` is set |
| `GEFI_ORGANIZATION_ID` | Provisioned organization UUID for the loopback-only PostgreSQL demo |
| `PORT` | API port (default 8787) |
| `API_INTERNAL_URL` | Runtime web-server → API origin; required in production, local default only in explicit demo |
| `QUANT_ENGINE_URL` | API → quant readiness origin, e.g. `http://quant:8090` in Compose |
| `ZK_VERIFIER_URL` | e.g. `http://localhost:8092` |
| `SECAGG_BIND` / `ZK_VERIFIER_BIND` | Rust service binds |

See [persistence](docs/persistence.md) for migration, tenant setup and recovery.
