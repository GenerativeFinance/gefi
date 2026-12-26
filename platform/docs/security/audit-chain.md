# Audit hash chain

Work item [#1275](https://github.com/GenerativeFinance/gefi/issues/1275). Each organisation's audit events form one chain. A check can name the first event that was changed, removed or reordered, without an earlier copy of the database.

## How it works

- `appendAuditEvent` in [`@gefi/audit-events`](../../packages/audit-events/src/index.ts) is the only writer. It refuses an event without an organisation. `single-writer.test.ts` fails if other product code writes audit events directly.
- Each event has a `sequence` that starts at 1 for its organisation and has no gaps, the `previous_hash`, and its own `hash`. The repository already serialises one organisation's writes under a lock.
- A personal request (My workspace) loads only the last link of the chain. Its unit of work stores an event only if it is the next link and its hash fits, and refuses any other with `personal_audit_unchained`.
- `hash` is the SHA-256 of the previous hash followed by the event as JSON with sorted keys: `actorId`, `createdAt` (UTC, milliseconds), `id`, `kind`, `organizationId`, `payload`, `previousHash`, `schema` (`gefi.audit-event/v1`), `sequence`, `subjectId`, `subjectType`. The first event uses 64 zeros as its previous hash.
- The events for governance and cash review decisions also hold `payload.record`: the table, id and SHA-256 of the decision row. An edited or missing decision row is reported at that event.
- `GET /v1/audit` leaves out the three chain fields. Gaps in the sequence would show a caller how many events were withheld.

## Events from before the chain

Migration `0038_audit_chain` does not update them. Their chain columns stay empty. For each organisation that had events, it adds one `audit.chain.sealed` event with sequence 1 that holds their count and digest. Events without an organisation get their own seal and belong to no chain.

Stop every API process before this migration and start the new version after it.

**Rolling back the API.** The version before this migration can still read, but PostgreSQL refuses its audit events (constraint `audit_events_chained`), and with them every change that records one. So a rolled-back API is read-only in practice and the chain stays intact. Return to the new version with a forward fix, or restore the database copy taken before the migration. Do not drop the constraint to make the old version write: its events could never be added to the chain, and the verifier would report that organisation as broken from then on.

## Verify

```bash
# From platform/. The role must bypass row-level security, or the check refuses to run. It only reads.
AUDIT_CHAIN_DATABASE_URL=postgres://<operator>@<host>/<database> \
  pnpm --filter @gefi/api exec tsx ../../packages/db/src/audit-chain-cli.ts [--heads <earlier report>]
```

It prints a report with, for each organisation, `intactThrough` or the first broken sequence and its reason. Exit status: 0 intact, 1 broken, 3 usage or connection error. The [scheduled restore check](../operations/backup-restore.md) runs the same verifier on each restored copy.

Keep each report outside the database and pass it as `--heads` next time. Without it, the two cases marked below are not found.

| Change made in the database | Found without an earlier report | Found with one |
|---|---|---|
| An event edited, removed from the middle, reordered or moved to another organisation | Yes | Yes |
| An event added outside the chain, or a change to the events from before it | Yes | Yes |
| A recorded decision row edited or removed | Yes | Yes |
| Events removed from the end | **No** | Yes, if the report covered them |
| The chain rewritten from some event on, with every later hash recomputed | **No** | Yes, if the report covered that event |

## What it does not show

- That every action was recorded. It covers only what the writer was given.
- Who made a change. It shows that a row differs, not how.
- Anything against someone who can change both the database and the saved reports. There is no signature and no external anchor.
- That events from before the migration were unchanged before it ran. The seal fixes them as they were at that moment.

Nothing here deletes or expires an audit event. Retention waits for [#1257](https://github.com/GenerativeFinance/gefi/issues/1257).
