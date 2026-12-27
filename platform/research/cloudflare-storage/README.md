# Cloudflare storage and API parity trial (#1519)

**Status:** a disposable local trial. PostgreSQL stays the reference and the only store the API can start with. Nothing on
the platform imports this folder, and nothing here was deployed. The hosted path stays blocked under #1256, #1274 and #1283.

Three engines do the same work through the canonical `Repository` contract and the unmodified API:

| Engine | One tenant is | Unit of work |
|---|---|---|
| PostgreSQL, as the restricted `gefi_app` role | rows behind forced row-level security | one transaction under an advisory lock |
| SQLite Durable Object | one object | a lease, then one `transactionSync` |
| D1 | one database | a lease, then one `batch` |

Each engine is the only writer of its own copy. Nothing is written to two engines at once.

## Result

**The trial does not support replacing PostgreSQL.** Every parity case passes, but the candidates enforce only a small part of
the database rules, and nothing hosted has been measured.

| Criterion in #1519 | Local result | Still open |
|---|---|---|
| Private route | `route.test.mts`: Pages Worker, private Worker, API, identity relay and the real `gefi-auth` Worker. Missing bindings refuse | The Container is a Node server on loopback. The sign-in provider is synthetic |
| Adapter behind the contract | `repository.mts` and `store.mjs`, for Durable Objects and D1 | A jurisdiction-bound object: local workerd answers "Jurisdiction restrictions are not implemented" |
| Matched fixtures | `parity.test.mts`: GF-M38 output, tenant denial, rollback, competing writes, audit sequence, retry after restart | None locally |
| Measurements | `measure.mts`, below | Hosted latency, cost, capacity and point-in-time recovery: **unknown** |
| Decision | Evidence only | Owner, on #1256 |

## What a candidate would lose

At migration `0038_audit_chain` the reference has 158 triggers, 199 foreign keys, 69 check constraints, 65 unique constraints
and 78 row-level security policies. The candidate store keeps:

- one organisation per store, refused inside the store;
- no deletion, and no update of the tables whose every update PostgreSQL refuses;
- one unbroken audit sequence. This is stricter than PostgreSQL, which refuses a repeated sequence but only *detects* a gap;
- the write lists it shares with `postgresRepository` through `repositoryRules`.

Everything else is missing. One test shows it: PostgreSQL refuses an artifact whose digest does not match its bytes, and both
candidates store it.

## Operations that cannot share a transaction

- Two tenants. They are two objects or two databases. PostgreSQL can do it in an operator transaction.
- The work itself. The API runs it between reading and writing, so a candidate needs a lease where PostgreSQL holds a lock.
  Work that outlives its lease is refused at commit and must be retried. PostgreSQL has no such limit.
- A new tenant on D1. This trial uses one binding per database, so adding a tenant means changing the deployment.

## What the contract assumes

- The API accepts durable work only when `repository.kind` is `"postgres"`, so the adapter has to say that. A real second store
  would need the contract to name the capability instead.
- Every request reads all of its tenant's rows. Cost therefore grows with audit history on every engine, PostgreSQL included.
- The web app's proxy calls the API by URL. A private service binding needs a change there. The Pages Worker here is a stand-in.

## Measurements

One run on 23 December 2026: 4 CPUs, Node 22.23.5, wrangler 4.169.1, PostgreSQL 16.15. The tenant holds the stated number of
audit events, each with a 200-character payload. Times are milliseconds over 30 rounds for one empty or one-event unit of work.
**They compare engines on this machine. They do not predict hosted performance.**

| Engine | Events | Cold | Read p50 / p95 | Write p50 / p95 | 20 writers at once, total | Stored MiB | workerd peak MiB |
|---|---|---|---|---|---|---|---|
| PostgreSQL | 550 | 61 | 14 / 25 | 15 / 24 | 770 | 2.4 | – |
| PostgreSQL | 5,100 | 95 | 62 / 79 | 63 / 80 | 1,745 | 5.0 | – |
| Durable Object | 550 | 24 | 17 / 23 | 18 / 23 | 791 | 0.5 | 139 |
| Durable Object | 5,100 | 124 | 107 / 139 | 113 / 135 | 3,470 | 4.3 | 283 |
| D1 | 550 | 32 | 21 / 27 | 22 / 27 | 712 | 0.5 | 182 |
| D1 | 5,100 | 153 | 130 / 159 | 128 / 169 | 3,471 | 4.3 | 493 |

- "Cold" is a new workerd process, or a new PostgreSQL connection with the server still running, so the two are not the same thing.
- Stored size counts PostgreSQL's indexes and every table, and all rows of a candidate.
- workerd's peak is for the whole local process, not one object. PostgreSQL's memory was not measured.

**Restore.** Each engine was restored into an empty store. All rows were equal, the audit chain was intact and the next write was
accepted. PostgreSQL took 981 ms with `pg_dump` and `pg_restore`, for the whole database. The candidates took 256 ms (Durable
Object) and 385 ms (D1), but only by re-importing one tenant's rows through this fixture. That is not a backup.

### Size limits

| One artifact row | PostgreSQL | Durable Object | D1 |
|---|---|---|---|
| 0.5 MiB and 3 MiB, local | stored | stored | stored |
| 9 MiB, local | refused by its 4 MiB rule | refused | refused |
| Documented hosted limit | – | [8 MB per row](https://developers.cloudflare.com/durable-objects/platform/limits/) | [2 MB per row, 50 MB per query result](https://developers.cloudflare.com/d1/platform/limits/) |

Local D1 stores a row that the hosted limit would refuse, so a local pass says nothing about hosted limits. On hosted D1 an
artifact between 2 MB and 4 MiB, which PostgreSQL accepts, would have to be stored elsewhere. Hosted point-in-time recovery
[is not supported in local development](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).

## If a hosted trial is ever approved

Stop and return to PostgreSQL on any lost or duplicated write, any cross-tenant read, a broken audit chain, or a restore that
does not reproduce the rows. PostgreSQL would stay the authoritative writer, so there would be nothing to migrate back.

## Run

Needs PostgreSQL 16 or later, a Python interpreter the API accepts for valuations, and the frozen dependencies of both
`platform/` and `infrastructure/cloudflare/`. The database is migrated and filled, so create an empty one for each run. Its name
must start with `gefi_storage_parity`. From `platform/`:

```bash
export GEFI_PARITY_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/gefi_storage_parity
export GEFI_PARITY_PYTHON="$(command -v python3)"
export GEFI_PARITY_PG_BIN="$(pg_config --bindir)"
pnpm --filter @gefi/api exec tsx --test --test-reporter=tap ../../research/cloudflare-storage/parity.test.mts
pnpm --filter @gefi/api exec tsx --test --test-reporter=tap ../../research/cloudflare-storage/route.test.mts
pnpm --filter @gefi/api exec tsx ../../research/cloudflare-storage/measure.mts
```

`gefi_app` needs a way to log in, such as local trust authentication. No CI lane runs these files.
