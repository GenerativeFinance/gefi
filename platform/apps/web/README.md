# Canonical GeFi web application

Every new product screen, marketing/content migration and design implementation
targets **`platform/apps/web`** (Next.js / React / TypeScript). See
[ADR-0001](../../docs/architecture/ADR-0001-canonical-platform.md) and the
[URL migration map](../../docs/architecture/legacy-route-map.csv).

From `platform/`, install the locked workspace dependencies, then run
`pnpm --filter @gefi/web dev` (port 3000). The control API is
`platform/apps/api`; `NEXT_PUBLIC_API_BASE` defaults to localhost:8787.
`pnpm --filter @gefi/web build` packages this app.

Current pages: `/`, `/models`, `/workspace`, `/federation`, `/privacy`.
The catalogue contains four hardcoded cards; model-detail and older product
routes are staged. This README does not claim a deployed product, durable
workspace, verified privacy/proofs or completed catalogue migration.

Run `python3 scripts/validate-architecture.py` from `platform/` for inventory
coverage, or add `--http-base http://localhost:3000` for representative route
status probes against this app. No legacy redirects are enabled yet.
