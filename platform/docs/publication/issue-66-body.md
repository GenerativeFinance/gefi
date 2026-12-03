Validate typed tool arguments and ownership, separate proposal/review/application, enforce model-version CAS and current independent reviewer membership, and store immutable retrievable JSON bytes with a checked digest.

Refs #66. Stacked base: `codex/s01/63-signed-contributions`. Preserve session ownership: no frontend, finance-engine, crypto-service or Cloudflare authentication rewrite.

Validation: 204 actual unit/schema tests and 42 actual PostgreSQL tests at documented checkpoints; see platform/docs/evidence/issue-66.md. Finance semantics and Parquet remain integration gates.

No production deployment or issue closure is claimed.
