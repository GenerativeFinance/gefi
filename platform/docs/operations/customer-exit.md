# Customer exit

Work item [#1518](https://github.com/GenerativeFinance/gefi/issues/1518). This page covers the export that a leaving organisation receives. It runs on synthetic data only. [#1287](https://github.com/GenerativeFinance/gefi/issues/1287) is NO-GO, so do not run it for a customer.

## Make the package

```bash
# From platform/. The folder must not exist yet. The role must bypass row-level security.
EXIT_DATABASE_URL=postgres://<operator>@<host>/<database> \
  pnpm --filter @gefi/api exec tsx ../../packages/db/src/tenant-exit-cli.ts <organisation id> <absolute new folder>
```

It only reads the database, in one snapshot, and prints the SHA-256 of `exit.json`. Send that digest by a different route than the package. The folder gets its name only when it is complete, so start again after an interruption. Exit status: 0 written, 1 refused, 3 usage.

It refuses to run when:

- the database has a table that [`EXIT_TABLES`](../../packages/db/src/tenant-exit.ts) does not list, or a column named like a secret or a personal identifier that no rule covers;
- the organisation's [audit chain](../security/audit-chain.md) is broken;
- the role would see only some rows.

If you add a table, add a line for it to `EXIT_TABLES`, with a `key` when it has no `id` column. Until then every export stops with `exit_table_unclassified`.

## What the package holds

| Part | Content |
|---|---|
| `exit.json` | Every table with its row count and digest, what was held back with the reason and another way to check it, and what was still open at the cutoff: jobs, reviews, model releases, holdout evaluations, saved runs, grants, subscriptions, members and sessions |
| `tables/` | The organisation's rows, one JSON object per line, written by PostgreSQL so that no number is rounded |
| `read_exit_package.py` | A reader that needs only Python 3.10 |
| `README.md` | How to check the package, and what is not in it |

Held back:

- a dataset snapshot, an uploaded file with its records, or a result made from a dataset, when the dataset's current terms do not permit it or the file was withdrawn. Terms that are missing or unreadable count as no permission;
- the content of every report and funding record in a project where such a result exists, because a record can repeat its figures;
- email addresses and sign-in identities, until [#1257](https://github.com/GenerativeFinance/gefi/issues/1257) decides;
- the sealed labels of a holdout study, because reading them counts as a use of the holdout. The digest is in the study row;
- sign-in sessions, records from the payment provider and single federation contributions.

## What the reader checks

Every file digest and row count, that every row with an organisation id has this one, the whole audit chain with the decisions it records, every run manifest and every result file. It then recalculates the monthly balances of each cash result from the stored inputs with its own code, and lists the results it could not recalculate. Saved runs of approved definitions leave with their stored digests, but the reader does not check them.

It cannot show that the package is complete, or who made it. Without the separate digest, it shows only that the package agrees with itself.

## Not done

| Part of #1518 | State |
|---|---|
| Freeze new work at the cutoff and settle work in progress once | Open work is listed, not stopped. A freeze needs a stored state, so a migration |
| Revoke users, connections and shares | Listed, not revoked. Member administration waits for [#1276](https://github.com/GenerativeFinance/gefi/issues/1276) |
| Delete, keep markers for retained references, and restore an older snapshot | Waits for the retention classes in [#1253](https://github.com/GenerativeFinance/gefi/issues/1253) and #1257 |
| Backups, object storage, downloaded copies, provider records and logs | Outside the database. The package names them. A person must account for each with an owner and a date |
| Retire a model without changing older results | Not rehearsed |
| Exit checklist under `/admin` | Not built |
