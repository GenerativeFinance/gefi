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
│   ├── quant-engine         # FastAPI + NumPy Monte Carlo
│   ├── secure-aggregation   # Rust SecAgg service
│   ├── zk-prover            # EZKL stub prover
│   └── zk-verifier          # Rust verification service
├── circuits/                # EZKL/Halo2 placeholders
└── docs/                    # threat-model, protocol, privacy-accounting
```

Shared service wire contracts and reproduction commands: [`contracts/README.md`](contracts/README.md).

## Quick start

```bash
cd platform
pnpm install
pnpm --filter @gefi/api test
pnpm --filter @gefi/calc test

# API + web (two terminals)
GEFI_DEMO_MODE=true pnpm --filter @gefi/api dev
pnpm --filter @gefi/web dev
```

Open http://localhost:3000 — workspace + federation console talk to http://localhost:8787.

### Federated learning slice (Python)

```bash
python3 services/fl-coordinator/coordinator.py --clients 3
python3 services/fl-client/client.py --participant-id bank-a --seed 1
```

### Quant engine

```bash
pip install -r services/quant-engine/requirements.txt
uvicorn services.quant-engine.main:app --app-dir services/quant-engine --port 8090
```

### Rust crypto services

```bash
cargo test --manifest-path services/secure-aggregation/Cargo.toml
cargo run --manifest-path services/secure-aggregation/Cargo.toml
cargo run --manifest-path services/zk-verifier/Cargo.toml
```

### ZK prover stub

```bash
python3 services/zk-prover/prove.py client-update \
  --model-hash "$(printf 'a%.0s' {1..64})" \
  --update-commitment "$(printf 'b%.0s' {1..64})"
```

## Privacy claim

See `docs/threat-model.md`. These are intended protocol boundaries, not guarantees established by the local demos. See `docs/limitations.md` and the ADR; current SecAgg, accountant and proof paths contain prototypes/stubs.

## Environment

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | Durable PostgreSQL; no implicit memory fallback |
| `GEFI_ORGANIZATION_ID` | Provisioned tenant UUID for durable API startup |
| `GEFI_DEMO_MODE` | Set to `true` explicitly for non-production in-memory demos |
| `PORT` | API port (default 8787) |
| `NEXT_PUBLIC_API_BASE` | Web → API base URL |
| `ZK_VERIFIER_URL` | e.g. `http://localhost:8092` |
| `SECAGG_BIND` / `ZK_VERIFIER_BIND` | Rust service binds |

Durable setup, migrations, transactional guarantees, recovery limits and integration tests: [persistence.md](docs/persistence.md).
