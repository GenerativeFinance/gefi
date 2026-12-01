# GeFi.io

This repository hosts:

1. **`platform/`** — **canonical product** (Next.js + Hono API + Python quant/FL + Rust SecAgg/ZK). See [`platform/README.md`](platform/README.md).
2. **Root Jekyll site** — **deprecated** for new product work (Cloudflare Pages marketing legacy). See [`platform/JEKYLL_DEPRECATED.md`](platform/JEKYLL_DEPRECATED.md).
3. **`infrastructure/cloudflare/`** — existing Workers (marketplace, compliance, federation stubs) kept as reference while the platform control plane evolves.
4. **`legacy/`** — archived React/Express prototype.

## Architecture and migration

The [canonical platform decision](platform/docs/architecture/ADR-0001-canonical-platform.md) assigns language, service and contract ownership.
See its [service inventory](platform/docs/architecture/service-ownership.csv),
[URL map](platform/docs/architecture/legacy-route-map.csv) and
[pending migration tasks](platform/docs/architecture/migration-tasks.md).
All new product/design work targets `platform/apps/web`; older shells are
requirement sources. Current platform services are prototypes, not a production
privacy or verification guarantee.

## Start here

```bash
cd platform
pnpm install
GEFI_DEMO_MODE=true pnpm --filter @gefi/api dev    # :8787
pnpm --filter @gefi/web dev    # :3000
```

Layered privacy docs: `platform/docs/threat-model.md`, `protocol.md`, `privacy-accounting.md`.
