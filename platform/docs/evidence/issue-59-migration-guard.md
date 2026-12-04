# Issue59 migration-history follow-up — Session03

Base: `0bdf5303e378aea707739472e506d319cd755f25`.
Implementation: `29cf466e` on `codex/s03/59-durable-recovery`.
Session01's merged #284 implementation and all existing migrations are preserved.

The previous canonical startup loaded tenant tables but did not check the migration
journal. A readable table set could therefore start with missing or substituted
migration records. The added startup regression failed three checks before the
fix (one explicit-memory case passed), then passed all four after it.

The Node entry point now checks the complete shipped SHA-256/timestamp sequence
before loading tenant state or listening. Incompatible history prevents startup
and closes resources. The check is read-only and never repairs/applies migrations.
The restore fixture uses the same prerequisite on both databases. A new live
PostgreSQL regression substitutes and deletes a migration record while confirming
the previous table-loading check still succeeds, then restores the exact journal.

Actual local results: 4 startup tests, 2 migration identity tests, API60pass/1skip,
DB6pass/149skip, API/DB typecheck and database integration typecheck passed. Node
24.22.3, pnpm10.33.3, macOS/arm64. Logs, exact commands, expected baseline failure,
source/file/log digests and limitations are in `issue-59-migration-guard/receipt.json`.

The desktop lacks Docker/PostgreSQL. Live migration/restart/concurrency/restore
execution is pending the hosted PostgreSQL gate; skipped local tests are not
reported as recovery success. Hosted results will be returned separately.

This prerequisite does not inspect all live schema definitions or recover external
artifact bytes. It deliberately rejects future as well as incomplete histories;
rolling-version compatibility needs a separately reviewed policy. Production
startup, external recovery operations and issue59 closure are not enabled here.
