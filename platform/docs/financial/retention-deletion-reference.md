# Retention and deletion reference

Offline reference for [#1253](https://github.com/GenerativeFinance/gefi/issues/1253). It plans what to redact or delete and shows what must remain. It touches no stored record, and every record in its tests is fictional.

The code is `platform/packages/schemas/src/domain/retention-deletion.ts`.

## Rules

- A record without a class is refused. A class allows only the uses its rule names.
- Retention ends exactly at the creation time plus the rule's days. A deletion request takes effect at its own time.
- A step covers the record and everything made from it, inside one tenant.
- A hold stops every group it touches, and every group that shares a record with one of those. Nothing is removed until it is released.
- Deletion wins over redaction. A repeated run changes nothing.
- A tombstone keeps the digest, cause and time, with no content. The audit event stays.
- A restored backup applies the tombstones again, so a deleted record still returns `record_deleted`. The tombstones must be kept outside the backup.

## Not done

- The classes, periods and uses are inputs. #1257 has not set them, and no legal review is recorded.
- Stored datasets, snapshots and artifacts are immutable by database trigger. A migration, the enforcement at `admitUse`, the scheduled command and the PostgreSQL restore test are #1253's remaining work.
- Holds cover records only. Who may place one is an owner decision.
- Offline copies and exports already delivered are outside this plan.

## Reproduce

From `platform/packages/schemas`:

```sh
pnpm exec vitest run src/domain/retention-deletion.test.ts
```
