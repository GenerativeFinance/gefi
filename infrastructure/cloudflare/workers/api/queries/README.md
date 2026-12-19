# Read-only D1 queries for operators

## `exact_replay_identity_exceptions.sql` (#1218)

Lists passed exact replays in `model_run_attempts` whose runner provider or runner model string is NULL or blank.
Migration `0005_model_run_attempts.sql` accepted such rows: its CHECK compares the runner identity with `=`, and a
comparison with NULL never fails a CHECK. `0006_exact_replay_runner_identity.sql` refuses new ones. It does not touch
rows already stored, and the table is append-only, so a row found here can only be reported.

### When to run it

Run it once for each D1 database of the API Worker (`gefi-api-*` in `workers/api/wrangler.jsonc`) that had 0005 applied
**before** 0006. A database whose first migration run applied 0005 and 0006 together cannot hold such a row. For it,
record "not applicable: 0005 and 0006 were applied together" with the evidence in the template below, instead of a count.

Do not run it as part of a test against a hosted database, and do not edit, delete or relabel any row it returns. How
the API should present such an attempt is an owner decision on #1218 ("reader behaviour"), made only if a row is found.

### How (operator, read-only)

The operator holds the Cloudflare credential. From `infrastructure/cloudflare`:

```bash
pnpm wrangler d1 migrations list <database-name> --remote --env <env>
```

```bash
pnpm wrangler d1 execute <database-name> --remote --env <env> --file workers/api/queries/exact_replay_identity_exceptions.sql --json
```

The first command shows which migrations the database has and in what order. The second is a single `SELECT`.

### Evidence template (copy to #1218 or the release record; one block per database)

```text
Database:            <database-name> (env <env>, Worker <gefi-api | gefi-api-eu | gefi-api-us>)
Read at (UTC):       <timestamp>
Operator:            <role, not a personal name>
Repository commit:   <SHA whose query file was run>
Query file SHA-256:  <sha256sum workers/api/queries/exact_replay_identity_exceptions.sql>
Migrations applied:  <output of `d1 migrations list`, or its summary: names and applied-at times>
0005 before 0006?:   <yes: 0005 applied at …, 0006 at … | no: applied together at …>
Result:              <row count> rows | not applicable (applied together)
Row ids:             <ids and created_at, or "none">
Reclassified?:       no (the query is read-only; any reader change is a separate owner decision)
```

The workerd harness (`pnpm test:auth-runtime`) runs this file against a local upgraded database. There it must return
exactly the three seeded NULL-identity attempts, and nothing on a database built with 0006 from the start.
