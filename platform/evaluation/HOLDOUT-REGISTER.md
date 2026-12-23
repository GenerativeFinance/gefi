# Final holdout register (#1547)

`holdout_register.py` is a file-backed reference (SQLite, standard library) for the durable record #1547 asks for. It uses synthetic labels only.

- **Frozen first:** a study's protocol, cohort, attempts and labels cannot change after registration. Earlier exposure must be listed or stated as `unknown`.
- **Reserved once:** each decision is made inside one write transaction. When two processes race, one wins. Delivering the same request again returns the first answer.
- **Exposure is recorded before labels are returned.** Cancelling after that still uses the holdout; cancelling before gives it back. Every attempt is kept.
- **Reproductions** link to the original and add no independent evaluation.
- **Reuse:** overlap is found by entity and date, whatever the study is called. An overlapping study is `exploratory`. A follow-up also needs a fresh cohort and approval by someone other than its registrant.
- **History is append-only** through the register. Someone who can write to the file can still remove those protections.

`zero_signal_selection` picks the best of 100 candidates that have no signal, then scores it on untouched data. Over 200 seeds the winner looks about 2.5 standard errors better than zero, and about zero on the untouched data.

## Limits

- The caller supplies the tenant and actor; nothing authenticates them. Tenant enforcement belongs to #1274 and audit writing to #1275.
- This does not show that PostgreSQL or D1 behaves the same way.
- Overlap uses exact entity names, so an entity under two names is missed.
- `harness.ProtocolLedger` is unchanged, and no study uses this register yet.
