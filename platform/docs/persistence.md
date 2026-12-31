# Durable control-plane persistence (ENG-02 / #59)

## Runtime and tenant boundary

Set `GEFI_MODE=demo`, `DATABASE_URL` and `GEFI_ORGANIZATION_ID` for the loopback-only
durable runtime. A connection, schema or tenant failure prevents startup. Run `pnpm db:migrate` from `platform/`
with `DATABASE_URL` set before starting the API. Migrations are deployment operations,
not a race between API replicas. Use a separately controlled migration role.

Durable startup also requires `GEFI_ORGANIZATION_ID`, the UUID of an existing
organization. Until authenticated tenancy lands in #58, each durable API deployment
is explicitly scoped to one organization. This configuration is a storage boundary,
not user authentication: the existing bearer stub is not production authentication.
Do not expose this API publicly before #58/#61. Do not derive the tenant from an
untrusted header or request body. Future auth middleware can inject a verified tenant
into the repository transaction instead of the deployment-scoped value.

Provision organizations and enrolled participants out of band with an administrative
connection. The API cannot create organizations in durable mode, and contributions
must reference participants already owned by that organization. Example development
provisioning (use your own identifiers and public keys):

```sql
INSERT INTO organizations(id,name,slug)
VALUES ('00000000-0000-4000-8000-000000000010','Development','development');
```

```bash
# platform/, DATABASE_URL supplied securely in the process environment
pnpm db:migrate
GEFI_MODE=demo GEFI_ORGANIZATION_ID=00000000-0000-4000-8000-000000000010 pnpm dev:api
```

The existing browser and container demo uses `GEFI_MODE=demo` without an organization
ID. It uses memory storage and treats an optional `DATABASE_URL` as a readiness
probe. `/ready` reports the selected storage and `/live` reports process liveness.
Tests inject their memory adapter explicitly. `GEFI_MODE=production` remains blocked
pending authenticated startup and genuine verification.

## One turn at a time for each organisation

PostgreSQL runs one transaction of an organisation at a time, under a lock. The repository therefore lets a unit of work wait for its
organisation's turn **before** it takes one of its ten database connections, so an organisation holds one connection and not all of them.

- An API process serves one organisation today, so this shortens its queue and leaves database connections free. It would also keep one
  organisation from blocking the others in a process that served several.
- Work of one organisation runs in the order in which it arrived, and a failure does not hold up the next.
- The queue has no length limit, and slow work still delays the rest of its own organisation.

## Transaction and storage contract

The repository is a request-scoped unit of work over normalized PostgreSQL tables.
It loads only the selected tenant's rows and writes only new/changed rows; it does not
replace or delete database snapshots. New records use INSERT, so a conflicting
ID cannot overwrite a row belonging to another tenant. A transaction-scoped advisory lock per tenant
serializes API writers across processes, using the canonical UUID representation
regardless of casing. Transactions explicitly select READ COMMITTED isolation even
when the database default differs. The read snapshot is taken after acquiring
the lock. The tenant setting is local to the transaction and database triggers reject
cross-scope writes. Foreign keys, participant ownership checks and unique indexes
provide additional constraints for non-API writes. These are not a substitute for
using a restricted database role and authenticated application access.

PostgreSQL limits every API connection (`packages/db/src/connection-limits.ts`), so nothing holds a tenant's lock for ever:

| Limit | Value | What happens |
| --- | --- | --- |
| Wait for a lock | 15 seconds | `503 database_busy` with `Retry-After: 5` |
| One statement | 30 seconds | `503 database_busy` with `Retry-After: 5` |
| Pause between two statements of a transaction | 30 seconds | PostgreSQL closes the connection and frees the lock |

The same 15 seconds apply to a request that waits for its organisation's turn inside one API process. The API also answers
`503 database_busy` when PostgreSQL accepts no more connections, is not reachable, or ends a deadlock. A connection lost during the
commit is answered with a plain `500`, because nobody knows whether it was stored: retry with the same `Idempotency-Key`. A caller who
leaves while waiting gets nothing done.

The queue inside one API process has two limits (`packages/db/src/admission.ts`). A request over a limit gets `503 database_busy` at once
and never takes a connection. PostgreSQL's lock still decides between processes, because each process counts only its own requests.

| Limit | Value | Counts |
| --- | --- | --- |
| One organisation | 100 | Requests that wait. The one at work is not counted |
| Whole process | 500 | Requests that wait and those at work, of every organisation |

- **Why 100:** the wait ends after 15 seconds, so 100 requests are all served if each holds the lock for up to 150 ms. An empty one
  took 12 ms on a small local database. A waiting request took about 10 kB in the load test, plus its body. These are proposals from one
  machine, not from staging.
- **Work that already began** may wait up to twice each limit, so that a finished calculation can still be stored. A caller who
  leaves does not stop it.
- **A caller who leaves while waiting** loses the place at once. One at work keeps the turn until the transaction has ended.
- **Log:** once a minute, only if something was refused, the API writes `database_queue_refused` with how many found the queue full,
  waited too long or left. It names no organisation.

`tests/database-load.test.ts` proves this through the restricted role, with two repositories standing for two API processes.

### Reading one page instead of everything

A normal request loads all rows of its organisation. `readAs` in `packages/db/src/tenant-reads.ts` loads only the caller's own access
rows, in a read-only snapshot, and offers named reads for the rest. Reading any other table through it is an error, so a missing table
cannot look like an empty one. The valuation run history uses it (#2307). The rights are checked on every request, as before.

Routes whose service opens its own transactions (`opensOwnTransactions` in `authorization.ts`) use `readAs` for the first step, which only
finds out who is asking (#2402). The service then loads the organisation's rows once instead of twice and checks the caller again. In the
test with 2,000 stored runs, `GET /v1/questions` reads 2,084 rows (2.4 MB) instead of 4,152 (4.7 MB). Checking a proof
(`/proofs/verify`) still needs the full first read.

With 100,000 stored runs for each of two organisations, on one machine with synthetic data:

| One page of 25 | `readAs` | Whole organisation |
| --- | --- | --- |
| Rows sent by PostgreSQL | 43 | 400,134 |
| Data sent | 57 kB | 464 MB |
| Time | 0.3 s (95% within 0.5 s) | 16 s |

PostgreSQL still looks at every run of the project to find the page. No index was added: with one in page order the planner kept its plan.

Each one rolls the transaction back, so nothing of it is stored. Migrations, restores and exports use their own connections, without
these limits. A connection pooler must accept these settings when a connection opens, or the API cannot connect.

All mutations are committed before the HTTP response returns. Handler exceptions,
HTTP errors and constraint errors roll back the unit of work. Memory tests use the
same serialized, copy-on-write rollback semantics. All application writers must use
this repository contract; administrative concurrent writes must be coordinated.

Persisted records include models, scenarios/calculations, model-version hashes,
round manifests, enrolled participants, accepted masked contribution receipts and
commitments, aggregation commitments, proof receipts and artifact URIs, audit events,
privacy budgets and per-round reservations. Receipt/evidence tables are append-only.
Completed rounds require their manifest, spent reservation, quorum, aggregation
commitment and verified proof row at transaction commit.

Round creation reserves the declared positive finite `epsilonPerRound` against the
shared budget. Acceptance spends that exact reservation together with the completed
round, proof, commitment and audit row. Concurrent acceptance cannot spend it twice.
Database deferred constraints check ledger sums and prevent over-reservation. Open
rounds retain reservations after a crash; automatic expiration/release is deliberately
absent because failure does not prove privacy was not exposed. An operational abort
and reconciliation policy belongs to the privacy/acceptance workstreams (#64/#76).
This change retains the existing simplified accountant and deterministic proof stub;
it does not establish a valid DP mechanism or genuine cryptographic verification.

This first implementation reads the tenant's full control-plane working set on each
request and holds its tenant lock through verification. It favors correctness for the
foundation slice over throughput. Large histories need paged repositories and finer
lock granularity in a later change, preserving the same atomic acceptance contract.
Do not use this approach for unbounded training data or gradient payloads.

## Migration contract

The committed Drizzle journal applies:

1. `0000_flowery_sue_storm`: exact pre-change relational schema, formerly unversioned.
2. `0001_lazy_night_nurse`: manifests and reservation ledger tables.
3. `0002_durable_invariants`: ownership/uniqueness, finite budgets, ledger/acceptance
   checks, evidence immutability and scoped-write triggers.

Custom SQL constraints in `0002` are intentional and must be preserved in subsequent
migrations. Use `db:migrate`, not a schema push that could omit those constraints.
Re-running the migrator is a no-op. Keep the journal with the SQL files.

Before the canonical Node entry point loads tenant state or listens, it compares
every applied migration's SHA-256 and timestamp with the journal and SQL shipped
with that API revision. Missing, duplicate, reordered, modified or additional
records fail startup; a readable collection of tables alone is insufficient.
The restore fixture runs the same read-only check on source and restored databases.
This check never applies migrations or repairs the journal. Deploy the complete
SQL/journal directory with the API. Deployments must coordinate API and database
versions: an older API refuses a database containing newer migrations until a
separate reviewed compatibility policy supports that combination.

In addition to its scoped application-table privileges, the API database role needs
read-only migration-history access. The migration administrator must grant this
before startup, including after restoring into a new database (replace `gefi_api`
with the actual application or restore-validation role):

```sql
GRANT USAGE ON SCHEMA drizzle TO gefi_api;
GRANT SELECT ON TABLE drizzle.__drizzle_migrations TO gefi_api;
```

Do not grant journal writes, schema creation or migration ownership to the API.
The PostgreSQL fixture verifies that an application-table reader fails the new
prerequisite without these two grants, passes after them, and cannot update the
journal. Backup/restore operators need their separately controlled privileges.

Journal identity does not inspect every live table/trigger definition or prove that
an administrator has not altered schema objects after migration. Restrict schema
and migration administration, preserve custom constraints, and retain the existing
live ownership, ledger, rollback and acceptance-invariant tests. A matching journal
is a startup prerequisite, not production approval or artifact-byte recovery.

The integration fixture upgrades populated baseline-schema organizations, models and
zero-spend budgets and verifies that data survives. Existing rounds without manifests
or nonzero legacy expenditure fail migration instead of inventing trustworthy ledger
entries. Reconcile those using audited receipts before a separately reviewed data
migration. No migration can recover lost process-local models, receipts or budgets.
For an existing database created without a migration journal, verify its exact schema
and take a backup before an administrator baselines it; blindly marking the initial
migration applied is unsupported. The automated supported prior schema has its
initial migration recorded and valid parent/ownership/uniqueness relationships.

## Database roles and row-level security (#1274)

Migration `0035_row_level_security` enables and **forces** row-level security on every table with `organization_id` (58 tables). Each table gets the policy `gefi_tenant_isolation`, whose `USING` and `WITH CHECK` clauses are `organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid`.

- The repository already sets the tenant per transaction with `set_config(..., true)`.
- On a pooled connection the setting reads `''` once the transaction ends. `nullif` turns that into `NULL`, so a role without `BYPASSRLS` then sees no rows, can write none, and raises no cast error.

`platform/packages/db/scripts/setup-database-roles.sql` creates three roles. Run it after the migrations, as a superuser or as the administrator of a managed database (see below). It is idempotent and sets no password: the operator provides credentials outside the repository.

| Role | Attributes | Grants |
|---|---|---|
| `gefi_app` (API runtime) | no superuser, no `BYPASSRLS`, owns nothing | `SELECT, INSERT, UPDATE, DELETE` on `public` tables, sequence use, `SELECT` on the migration journal; defaults for new tables |
| `gefi_migrator` (migrations) | `BYPASSRLS`, owns every schema object | schema `CREATE`. `FORCE` binds owners, so `BYPASSRLS` lets a later data migration read every organisation's rows |
| `gefi_operator` (provisioning, `pg_dump`, `pg_restore`) | `BYPASSRLS`, member of `gefi_migrator` | `SELECT` on tables and sequences; restores with `pg_restore --role=gefi_migrator` |

The API must connect as `gefi_app`. The append-only and write-scope triggers still apply under every role.

**Triggers read the real tables.** The script takes the right to create temporary tables away from `gefi_app`, and sets `search_path = pg_catalog, public, pg_temp` on every function in `public`. Otherwise a session that ran its own SQL could create a temporary table under the name a trigger reads and have its own rows checked instead. Run the script again after any migration that adds or replaces a function. A `pg_restore` copy keeps the function setting, but the right to create temporary tables belongs to the database, so run the script on the copy too.

**Tables without `organization_id`.** Migration `0036_row_level_security_legacy_tables` forces row-level security on the fifteen tables that have no `organization_id`. Each policy derives the tenant from the row the table hangs off. There are no exceptions: `RLS_TEMPORARY_EXCEPTIONS` in `src/row-level-security.ts` is empty, and adding a table to it needs its own review.

| Tables | `gefi_tenant_isolation` (`USING` and `WITH CHECK`) |
|---|---|
| `organizations` | `id` equals the tenant setting |
| `users` | a `memberships` row joins the user to the tenant. A user in two organisations is visible to both |
| `model_versions`, `scenarios`, `assumptions`, `calculations`, `training_rounds`, `privacy_budgets`, `budget_reservations` | the `models` row named by `model_id` belongs to the tenant |
| `round_manifests`, `round_roster`, `client_updates`, `update_commitments`, `aggregation_commitments`, `proof_artifacts` | the round's model (`training_rounds` → `models`) belongs to the tenant |

`organizations` and `users` also carry restrictive `gefi_tenant_no_insert` and `gefi_tenant_no_delete` policies. `gefi_app` can therefore never create or delete an organisation or a user, even under a matching tenant setting. Those are provisioning actions for `gefi_operator`, or `gefi_migrator` in a migration; both bypass row-level security. The repository refuses changes to `users` from any request, and changes to `memberships` outside the member routes, with `identity_administration_requires_dedicated_repository`.

**The one exception (#1276, migration `0047`).** An invited person's account is created when they first sign in. The function `gefi_invited_user` does this as its owner, `gefi_migrator`, so the API needs no operator credentials. It creates an account only for an open invitation of the current organisation, with the invited email. It finds an existing account by verified identity, never by email. `PUBLIC` may not execute it; `setup-database-roles.sql` grants it to `gefi_app`, so run that script after the migration.

**Managed PostgreSQL.** A provider's administrator is no superuser. The script then needs PostgreSQL 16 or later and an administrator that owns the database and has `CREATEROLE` and `BYPASSRLS`. Without `BYPASSRLS` it stops and changes nothing when run in one transaction, as the command below does. The command also checks the right before the migrations and stops with `database_deployment_role_needs_bypassrls`. Whether a provider gives that right is a fact to check on a throwaway instance.

**Without development packages.** `drizzle-kit` is a development tool, so a production image migrates with this command instead, from `apps/api`, with `DATABASE_URL` set. It applies the same files and journal:

```bash
node node_modules/tsx/dist/cli.mjs ../../packages/db/scripts/deploy-database.ts setup    # once, on a new database, as its administrator
node node_modules/tsx/dist/cli.mjs ../../packages/db/scripts/deploy-database.ts migrate  # every later release, as gefi_migrator
```

`setup` may be repeated to renew the roles and grants. It sets no password. `GEFI_OPERATOR_MEMBER` names one role that may use `gefi_operator`. `GEFI_ENABLE_PGAUDIT=1` also creates the pgAudit extension.

`domain_holdout_labels` (migration `0049_holdout_studies`, #1547) carries one more restrictive policy, `gefi_holdout_labels_after_exposure`: a label row is readable only after a transaction that recorded the read has committed.

`domain_assisted_revisions`, `domain_assisted_approvals` and `domain_assisted_events` (migration `0089_assisted_records`, #1575) are append-only, including against `TRUNCATE`. Their functions set `search_path` in the migration itself, so they read the real tables even before `setup-database-roles.sql` runs again.

**Enumeration test.** `tests/row-level-security.test.ts` (`TEST_RLS_DATABASE_URL`, superuser on an empty disposable database) fails when any other table lacks forced row-level security and the policy, so every later tenant table must add its own policy in its migration. The same test checks reads and writes as `gefi_app` across organisations and with no tenant setting, both live and on a `pg_dump`/`pg_restore` copy made by `gefi_operator`. CI runs it as the PostgreSQL check `postgres-row-level-security` (`scripts/test-row-level-security.sh`).

**Route matrix as `gefi_app`.** Run `tests/route-authorization.test.ts` with `TEST_AUTH_APPLICATION_ROLE=1` and a superuser `TEST_AUTH_DATABASE_URL`. The suite seeds as the superuser, creates the roles, and then serves every route through `gefi_app`. Its last case checks in `pg_stat_activity` that the repository's connections belong to `gefi_app` without `BYPASSRLS`.

CI runs the route matrix twice: `postgres-route-authorization` as the fixture superuser and `postgres-row-level-security-routes` as `gefi_app`. The other database suites still connect as the superuser.

**Backup and restore as `gefi_operator`.** `postgres-restore` and `postgres-recovery-driver` make their dump and restore as this role. A superuser only creates the empty target database, with `gefi_migrator` as its owner, because `gefi_operator` may not create databases. The recovery driver takes the role in its `operator` option. A backup attempted as `gefi_app` fails: PostgreSQL refuses to dump a table whose rows the role cannot all see. The other suites' restore copies are still made by the superuser.

## Backup and restore

Use a consistent PostgreSQL dump of **all** application tables plus the `drizzle`
migration schema. Never independently copy just the budget or accepted round tables.
For production use secure PostgreSQL credential configuration instead of embedding
credentials in shell commands:

```bash
pg_dump --format=custom --file=accepted-state.dump "$DATABASE_URL"
# Restore to a newly created, isolated database, with writers stopped.
pg_restore --exit-on-error --dbname="$RESTORE_DATABASE_URL" accepted-state.dump
```

After restore, run the same migrator, validate ledger sums, receipts, manifests,
ownership and artifact references, then start the API against the restored database.
The fixture compares every tenant row from source and restore, including reservation
state, proof URI, masked-update URI and migration history. API process restart, database restart and
two simultaneous API processes are exercised separately.

A database dump preserves external artifact **references**, not the bytes behind
`r2://`/other URIs. Object-store versioning, retention, consistent artifact snapshots,
checksums and access restoration must be operated separately before a restored run
can be trusted or resumed. The fixture uses illustrative URIs and does not claim
external artifact availability, production backup scheduling, PITR, measured RPO/RTO,
PostgreSQL failover or genuine proof recovery.

## Reproducible validation

From `platform/`, with Docker, Node >=20 and pinned pnpm 10.33.3:

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
bash scripts/test-persistence.sh
```

The Docker script owns a disposable PostgreSQL 17 container, two dedicated test
databases and a temporary dump. It cleans those resources on exit and requires free
API ports 18871/18872. It prints PostgreSQL version and migration hashes. It tests
migration from the prior schema, repeat migration, two actual API processes,
concurrent acceptance/reservation, API restart, tenant isolation, rollback, database
ownership/uniqueness/ledger constraints, then dump/restore row equality. Integration
tests are explicitly skipped in normal `pnpm test` when database URLs are absent;
the Docker script is the required persistence gate, not those skipped results.
