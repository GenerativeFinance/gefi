# Staging backups, restore checks and the disaster-recovery exercise (#1285)

**Status on 14 December 2026: nothing here has run against staging.** No staging environment exists (#1283 and #1284 are
open), so there are no scheduled backups, no restore-check records and no recovery exercise. The host's backup facility,
schedule and retention depend on the provider of the managed region ADR-0002 chose (row 1256-1, 23 December 2026), which is
not named yet, and are declared by #1283. This file
records the procedure and the code that will produce the evidence; it records no RPO, RTO or backup id.

The recovery targets in #1281 (15 minutes RPO, 4 hours RTO when this was written) are planning hypotheses until an
authorized exercise measures them. They are not claims.

## Backups

To fill in after #1283 is applied:

| Field | Value | Source |
|---|---|---|
| Facility | not decided | the managed region's provider (row 1256-1; none named), declared in `platform/infra/staging/` (#1283) |
| Schedule | not decided | #1283 |
| Retention | not decided | #1283 |
| Location | not decided | #1283 |
| Two consecutive scheduled backups (ids, times) | not observed | #1285 AC1 |

Under the #1256 default, record bytes stay in PostgreSQL and are inside the backup. If ADR-0002 adds an object store,
its versioning and retention are checked the same way and listed here.

## Scheduled restore check

Code: `platform/packages/db/src/restore-check.ts`. Entry point: `platform/packages/db/src/restore-check-cli.ts`.
Tests: `platform/packages/db/tests/restore-check.test.ts`.

One check:

1. Reads the backup file. Missing gives `failed` with `backup_missing:<id>`. If a digest was declared and the bytes differ,
   it gives `backup_digest_mismatch:<id>`.
2. Restores it with `pg_restore --exit-on-error` into a new `release-validation-restore-<short-id>-<random-suffix>` database. Concurrent checks use separate targets. It never
   touches any other database. A file `pg_restore` cannot read gives `backup_unreadable:<id>`.
3. Runs this revision's migrator, then requires the exact applied history, hash and time of every migration, at this
   revision's head. Otherwise it gives `migrations_not_at_head:<hash>`, or `extra_applied_<n>` for migrations this
   revision does not have.
4. Reconciles the copy with `reconcileDatabase` from `recovery-driver.ts`, which it imports and does not edit. It then
   compares the copy with the previous **passing** record, on the columns that record could see:
   - every earlier audit row is still present, unchanged and in order (`auditContinuity`). Otherwise it gives
     `audit_row_changed:<event id>`, `audit_row_missing:<event id>` or `audit_row_reordered_or_missing:<event id>`;
   - a table that disappeared gives `table_missing:<table>`;
   - a table whose row count fell is listed in `fellSincePrevious`. It is reported, not judged, because deletion policy
     belongs to #1253. Whichever of #1253 and this issue merges second adds its deletion-ledger replay here.

   The first check has no previous passing record and sets the baseline.
5. Verifies every organisation's [audit hash chain](../security/audit-chain.md) (#1275). A rejected chain gives
   `audit_chain_invalid:<detail>`. A check run without the verifier ends `blocked` with
   `audit_chain_verifier_unavailable:#1275`, and never `passed`.
6. Drops the restored copy, whatever the outcome, and records that it is gone.

The record (`gefi.restore-check/v1`) holds the backup id, file digest and size, per-table row counts and digests, the
migration history, the continuity result, the tables whose count fell, the chain result, the previous passing check it
was compared with, and the full reconciliation and column list the next check compares with. The status uses the #1289
vocabulary: `not_run | blocked | failed | passed | inconclusive`. Records are append-only files. A later check never
rewrites an earlier record, and failed, blocked and inconclusive records never become the baseline.

```bash
# From platform/. The admin URL names the isolated validation cluster and is read from the environment only.
RESTORE_CHECK_ADMIN_URL=postgres://<validation-cluster> pnpm --filter @gefi/api exec tsx ../../packages/db/src/restore-check-cli.ts \
  --backup-id <host backup id> --backup-file <path to the exported dump> [--backup-sha256 <hex>] \
  --records <records directory> [--pg-bin <PostgreSQL client bin directory>] [--interval-minutes 1440 --grace-minutes 120]
```

Exit status: 0 passed, 1 failed, 2 blocked or inconclusive, 3 usage error.

The schedule that runs this command, and where its records are kept, follow the host chosen in ADR-0002 and are not
written yet. A dispatch-only or scheduled workflow is a central CI change that goes through S02 and its merge-contract
entry.

### Local verification

The test restores real `pg_dump` files in a disposable cluster:

```bash
# From platform/packages/db, with a throwaway PostgreSQL 16 cluster on 127.0.0.1:55432 (trust auth, user gefi).
TEST_RESTORE_CHECK_ADMIN_URL=postgres://gefi@127.0.0.1:55432/postgres TEST_RESTORE_CHECK_PG_BIN=/usr/lib/postgresql/16/bin \
  npx vitest run tests/restore-check.test.ts
```

It covers:
- a baseline check;
- a check without the chain verifier (`blocked`);
- appended audit rows (`passed`);
- an edited audit row, made as a superuser would with triggers off (`failed`, event named);
- a deleted audit row (`failed`, event named, `audit_events` listed as fallen);
- a foreign migration (`failed`);
- a rejected chain;
- a missing, an unreadable and a wrong-digest backup;
- a comparison that skips failed records;
- the notification rules.

Proposed CI registration, for S02: add a `postgres-restore-check` entry to `POSTGRES_FIXTURES["test-persistence.sh"]` in
`ci/run.py`, and a `run_suite postgres-restore-check tests/restore-check.test.ts` line in `scripts/test-persistence.sh`
with `TEST_RESTORE_CHECK_ADMIN_URL` set to the container's admin database (the test creates and drops its own databases). The runner also needs PostgreSQL client tools whose `pg_restore` can read the server's dump format.

## Bring one organisation back (#1526)

The restore check above says whether a backup is whole. This says whether the restored platform may serve an organisation
again. Code: `platform/apps/api/src/recovery-checkpoint.ts` and `recovery-cli.ts`.

1. **Every few minutes, while all is well:** save a checkpoint and keep it away from the database. It holds ids and digests, no results.

   ```bash
   RECOVERY_DATABASE_URL=… pnpm --filter @gefi/api exec tsx src/recovery-cli.ts capture <organisation id> <new checkpoint file>
   ```

2. **After an incident:** restore into a new database. Start no API and no worker yet.
3. Compare the restored database with the newest checkpoint:

   ```bash
   RECOVERY_DATABASE_URL=… pnpm --filter @gefi/api exec tsx src/recovery-cli.ts verify <checkpoint file> <new report file>
   ```

4. If the backup is older than the checkpoint, use a newer backup. If there is none, the owner decides whether to go on without
   the events that are gone. This records the decision and their numbers in the restored audit history:

   ```bash
   RECOVERY_DATABASE_URL=… pnpm --filter @gefi/api exec tsx src/recovery-cli.ts accept <checkpoint file> <owner's user id> <reference>
   ```

   Then verify again. Returned access and a broken history still keep the API closed.
5. Start the API with `GEFI_RECOVERY_REPORT=<report file>`. Keep the variable until a new report has no findings. A finding that
   cannot be cleared holds only its own job.

| Finding | Effect | What to do |
|---|---|---|
| `ledger_behind_checkpoint` | The API does not start. | Step 4. The other findings show what is lost. |
| `ledger_diverged`, `audit_chain_broken`, `system_differs` | The API does not start. | Find the difference, or use another backup. |
| `access_returned` | The API does not start. | The finding names a person, grant, project, invitation or session that the checkpoint does not show and no later audit event explains. Close it in the restored database, then verify again. |
| `attempt_uncertain` | That job is not dispatched. | Start the worker's client on the host that ran it. It stops the attempt and says so. Then verify again. |
| `job_missing_from_ledger` | That job is not dispatched. | It went further than the backup knows. Cancel it, and submit it again under a new key if it is still needed. |
| `settlement_missing_from_ledger` | That job is not dispatched. | Compare with the provider before anything is charged again. |
| `object_missing`, `object_changed` | That result is not served. | Copy the object back from another copy. |
| `output_missing_from_ledger` | That result is not served. | Its record is gone, not its bytes. Submit the calculation again. |
| `removed_object_returned` | None by itself. | Delete the object by hand. There is no command for it yet. |

The drill in `platform/packages/db/tests/calculation-jobs.test.ts` does all of this with a real dump, the real client and
GF-M38. It checks that the old result is unchanged, a revoked person stays out, work that waited for five hours runs once, an interrupted job runs again only after a new report, a new job is accepted and the exit
package can be read offline. On 25 December 2026 it was usable again after 6 seconds. No job or result was lost, and one audit event was lost and accepted. That is a small
synthetic database on one machine: it says nothing about staging, where nothing has been measured.

Not covered: a hosted backup, objects in a separate store in another region, and the reviewed venture pack.

## Notification

`restoreNotification` decides whether a notification is owed:

- `failed` when the latest check failed;
- `missed` when no check was recorded within one interval plus grace, or none was ever recorded.

`blocked` and `inconclusive` do not notify; they show in the record and in the #1281 gate row.

`deliverRestoreNotification` sends only through a transport it is given. With none, it records
`notification_delivery_unauthorized:#1282` and sends nothing.

The recipient is the incident contact named in #1282's runbook; its address is never stored in code or records. Real
delivery needs #1282's authorization. Until then only the stub transport in the tests has been exercised.

## Disaster-recovery exercise

Run only with the owner's authorization, on staging, by the break-glass holder, who is the owner (row 1258-8). No real
customer data is involved.

1. **Before.** Record:
   - the exercise id;
   - the source revision and the image digests #1284 deployed, from its readback;
   - the backup schedule in force.
2. **Markers.** Create a table outside `public`, so the application schema and reconciliation are unaffected:

   ```sql
   create schema if not exists dr_exercise;
   create table dr_exercise.markers (seq bigserial primary key, at timestamptz not null default clock_timestamp(),
     exercise_id text not null);
   ```

   A job inserts one row a minute (`insert into dr_exercise.markers (exercise_id) values ('<exercise id>')`) and logs
   each insert's time.
3. **Incident.** Declare the incident and record its time from the operator's clock and the job log. Stop the marker job.
4. **Recover.** Recover into a **fresh** environment from the latest backup, with the same image digests.
5. **Measure.**
   - Read `select max(at) from dr_exercise.markers` from the restored database.
   - Run the restore check above against the same backup.
   - Record when `/ready` first reports ready.
6. **Record.** Build the record with `recoveryExerciseRecord` (`platform/packages/db/src/recovery-exercise.ts`):
   - RPO = incident − newest restored marker;
   - RTO = incident → later of API ready and restore check passed.

   The result is:
   - `failed` on a missed target, a digest mismatch, no restored marker, no readiness, or a failed restore check;
   - `inconclusive` while the restore check is only `blocked`;
   - `passed` otherwise.

   A miss is kept with its cause. A later attempt is a new record.
7. **After.** Drop `dr_exercise` from staging. Post the restore-check and exercise records on #93 as criterion 2's restore
   evidence, as proposed in https://github.com/GenerativeFinance/gefi/issues/93#issuecomment-7687551318, and link them
   from the #1281 row.

## Who may run what

| Action | Who | Authorization |
|---|---|---|
| Local restore-check tests | anyone | none: disposable local cluster, synthetic rows |
| Scheduled restore check on staging backups | the job, once scheduled | the host and job from #1283 and #1284 |
| Real notification delivery | the job | #1282 incident contact and transport |
| DR exercise | the owner, as break-glass holder (row 1258-8) | owner's authorization for the exercise |
