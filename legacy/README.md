# Archived React / Express prototype

**Current implementation target: `platform/apps/web`; control API:
`platform/apps/api`.** [ADR-0001](../platform/docs/architecture/ADR-0001-canonical-platform.md)
supersedes the earlier Jekyll/Cloudflare/Auth0 migration plan.

This directory retains the old React/Vite UI, Express services, Drizzle schemas,
migrations, fixtures and Solidity contracts as requirement/provenance sources.
Do not deploy or revive its runtime for new product work. No installation of its
archived dependencies is needed for architectural/content review.

[The source URL map](../platform/docs/architecture/legacy-route-map.csv) captures
its router paths. MIG-07 reviews original requirements, ID/slug collisions and
explicit retirement; MIG-03/04 cover data and contract adaptation. Useful finance,
portfolio, report and integration behavior needs canonical authorization,
validated contracts and tests before reuse. Old database IDs, simulated payments
or assurance claims are not trusted product evidence.

Retirement requires accepted mapped requirements or an explicit decision to
retire them, verified data migration/restore where applicable, and an approved
host/routing rollback plan. Historical source remains tracked in this decision.
