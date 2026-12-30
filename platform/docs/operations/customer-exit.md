# Customer exit

Work item [#1518](https://github.com/GenerativeFinance/gefi/issues/1518). This page covers the export that a leaving organisation receives. It runs on synthetic data only. [#1287](https://github.com/GenerativeFinance/gefi/issues/1287) is NO-GO, so do not run it for a customer.

## Stop new work

```bash
# The reference names the request, such as a ticket. Use `lift` in place of `freeze` to undo it.
EXIT_DATABASE_URL=postgres://<operator>@<host>/<database> \
  pnpm --filter @gefi/api exec tsx ../../packages/db/src/tenant-freeze-cli.ts freeze <organisation id> <owner's user id> <reference>
```

It records the cutoff on the organisation and in its audit history. A change that is already being written is finished first, so each one is either before the cutoff or refused. Repeating the command keeps the first cutoff.

- **Refused after the cutoff** (`organization_frozen`): new projects, models, jobs, runs, dataset snapshots, federation rounds, proposed changes, payments, members, invitations and grants, and also dataset uploads, dated views, funding gaps, funding packages, reports and copies of them. The same holds for comparisons of ways to close a gap, a grant that is taken up for preparation, offers, claims and commitments of sponsored work, copies of award reports, requests for evidence, accepted suggestions and the release of a paragraph made from them, a request or approval to use a file with a cash model, runs on an approved model and new backtest inputs. Temporary access cannot be asked for or approved. A changed role, a wider or longer grant and the return of a removed person or grant are refused too. Migration `0079` and, for later tables, `0080` to `0085`, `0087` to `0089` hold the list, and the database enforces it for every program.
- **Still possible:** reading, finishing or cancelling accepted work, recording a payment that was already started, revoking or ending access, withdrawing a report, pausing a report schedule, receipts, costs and reports of an award, finishing sponsored work, and the export.
- **Not finished:** a proposed change that would create a model and was not applied before the cutoff.
- **Not covered:** experiment plans, holdout studies, dataset registrations, versions of existing model definitions, other new entries in the control register, and questions about a result or an application.

A request cannot set or lift a freeze: the API's database role is refused. Before you export, wait until the open work has ended, or cancel it. The package lists what is still open.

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
| Settle work in progress | The freeze stops new work. A person must still finish or cancel each open item, and nothing checks that before the export |
| Revoke users, connections and shares | Listed, not revoked. Member administration waits for [#1276](https://github.com/GenerativeFinance/gefi/issues/1276) |
| Delete, keep markers for retained references, and restore an older snapshot | Waits for the retention classes in [#1253](https://github.com/GenerativeFinance/gefi/issues/1253) and #1257 |
| Backups, object storage, downloaded copies, provider records and logs | Outside the database. The package names them. A person must account for each with an owner and a date |
| Retire a model without changing older results | Not rehearsed |
| Exit checklist under `/admin` | Not built |
