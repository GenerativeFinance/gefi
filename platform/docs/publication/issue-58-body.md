Authorize every canonical route against verified identity and current tenant membership. Consume the private identity-verifier binding, deny undeclared routes and caller role/tenant claims, and preserve transaction rollback response status.

Refs #58. Stacked base: `codex/s01/59-durable-persistence`. Preserve session ownership: no frontend, finance-engine, crypto-service or Cloudflare authentication rewrite.

Validation: Two-tenant role/credential/membership cases, scoped types and live PostgreSQL follow-ups; see platform/docs/evidence/issue-58.md.

No production deployment or issue closure is claimed.
