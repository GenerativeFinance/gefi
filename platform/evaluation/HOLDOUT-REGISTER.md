# Final holdout register (#1547)

`holdout_register.py` is a file-backed reference (SQLite, standard library) for the durable record #1547 asks for. It uses synthetic labels only.

- **Frozen first:** a study's protocol, cohort, attempts and labels cannot change after registration. Earlier exposure must be listed or stated as `unknown`.
- **Reserved once:** each decision is made inside one write transaction. When two processes race, one wins. Delivering the same request again returns the first answer.
- **Exposure is recorded before labels are returned.** Cancelling after that still uses the holdout; cancelling before gives it back. Every attempt is kept.
- **An attempt belongs to whoever reserved it.** Nobody else can close it, so a colleague cannot cancel it and take the holdout. If that person is gone, a reviewer retires the study and a new one is registered.
- **Reproductions** link to the original and add no independent evaluation.
- **Reuse:** overlap is found by entity and date, whatever the study is called. An overlapping study is `exploratory`. A follow-up also needs a fresh cohort and approval by someone other than its registrant.
- **History is append-only** through the register. Someone who can write to the file can still remove those protections.

`zero_signal_selection` picks the best of 100 candidates that have no signal, then scores it on untouched data. Over 200 seeds the winner looks about 2.5 standard errors better than zero, and about zero on the untouched data.

## The durable store

Migration `0049_holdout_studies` and `apps/api/src/holdout-studies.ts` keep the same record in PostgreSQL. The tenant and actor come from the verified principal, and permissions from the project's current grants. `scripts/test-holdout-studies.sh` runs it as the restricted application role, crashes the server once, and replays one sequence of calls against this reference.

- The database itself refuses a second reservation, a read without a reservation, an update and a delete.
- A label row cannot be read until a transaction that recorded the exposure has committed. Recording it, looking and rolling back shows nothing.
- Overlap covers every project in the tenant. A study in a project the reader cannot see still counts, but is not named.
- A retired study keeps its history and its reason, and takes no further reservation or read.

No route or job uses the store yet. #1547 may open a final cohort only after the #1250 review permits a comparative study. The application still supplies `actor_id`: the database checks that the reader matches the reservation, not who is connected. Anyone holding the operator role can read labels directly.

## Limits of the reference

- The caller supplies the tenant and actor; nothing authenticates them. Tenant enforcement belongs to #1274 and audit writing to #1275.
- Only the sequence in the PostgreSQL suite is compared with the durable store. D1 is not covered.
- Overlap uses exact entity names, so an entity under two names is missed.
- `harness.ProtocolLedger` is unchanged, and no study uses either register yet.
