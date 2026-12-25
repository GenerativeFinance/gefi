# Disposable storage transaction parity

This fixture addresses part of [#1519](https://github.com/GenerativeFinance/gefi/issues/1519).
It exercises PostgreSQL, local D1 and local SQLite Durable Objects with the same
synthetic review and audit transition. Each trial has one authoritative writer
store and two tenant scopes sharing the same local review ID. The PostgreSQL
fixture uses separate schemas, D1 uses separate databases and the Durable
Object fixture uses separate object IDs.

## Reproduce

Run with Node 24, the Cloudflare workspace's frozen pnpm dependencies and local
PostgreSQL tools on PATH. Start a fresh, disposable PostgreSQL cluster as the
current non-root user. The fixture creates two schemas in its empty database.

```bash
cd infrastructure/cloudflare
pnpm install --frozen-lockfile
fixture="$(mktemp -d)"
initdb -D "$fixture/data" -U gefi -A trust --no-locale
pg_ctl -D "$fixture/data" -l "$fixture/server.log" \
  -o "-h '' -k $fixture -p 55431" -w start
trap 'pg_ctl -D "$fixture/data" -m fast stop' EXIT
createdb -h "$fixture" -p 55431 -U gefi gefi_storage_parity
GEFI_PARITY_PG_SOCKET="$fixture" GEFI_PARITY_PG_PORT=55431 node scripts/test-storage-parity.mjs
```

## Checks and boundaries

Each engine must reject a write with an invalid audit entry and roll back the
associated review update. Two concurrent requests compete to change version
zero. Either one may win, but version one and a single audit entry at sequence
two must agree on the winner. A write in one scope must leave the other scope
unchanged. Finally, a fresh workerd instance opens the same local persistence
directory and PostgreSQL is read from new clients. Replaying the winning request
must preserve the review and audit exactly. The check exits nonzero on failure.

The isolated run passed 39 checks across the three engines. Its timings are
whole fixture segments and include different setup and client transport costs.
They do not estimate hosted latency, cost, capacity or peak storage use.

Atomicity applies within a PostgreSQL transaction, D1 batch against one
database, or transaction in one Durable Object. None of the trials puts two
D1 databases or two objects in one transaction. Routing uses hardcoded
synthetic tenant scopes. The fixture does not exercise authenticated
cross-tenant denial, the canonical repository adapter, PostgreSQL server
restart, backup and restore, or GF-M38 execution. The private Pages-to-Hono
route, region choice and production storage qualifications remain separate
requirements under #1519 and #1283.

The follow-up trial runs the canonical API and repository contract on all three engines, including GF-M38 and the private
route: [`platform/research/cloudflare-storage`](../../platform/research/cloudflare-storage/README.md).
