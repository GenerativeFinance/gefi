# Private storage for run outputs (#1525)

**Status:** `apps/api/src/output-store.ts` stores the results of [calculation jobs](../../docs/operations/calculation-jobs.md), with the
bytes in PostgreSQL (`packages/db/src/output-objects.ts`). It is off until a server is configured. This folder is a disposable
local trial of its R2 side. No bucket was created. Hosting is still the owner's decision (#1256).

## How it works

1. A worker uploads the bytes to a private, create-once key. **Uploading shows them to nobody.**
2. The service reads the object back and checks its length and SHA-256.
3. One PostgreSQL transaction checks that the worker still owns the attempt, then commits the receipt. The audit event binds it to
   the attempt, fence, manifest, rights revision and publication version.
4. People can download only the receipt the job was **completed** with. An older or unaccepted one needs `replay:read`.

The key is three digests: tenant, attempt and content. It shows no name or id.

## Results, 23 December 2026

`packages/db/tests/output-store.test.ts` makes every decision in PostgreSQL, with storage faults injected in memory.
`r2.test.mts` runs the storage contract against local R2. The two were not run as one path.

| Check | Observed |
|---|---|
| Interrupted before or after the upload, a stale "not found", a lost commit answer | the exact retry ends with one receipt and one event |
| Canceled, expired or replaced attempt, also during the upload | refused, nothing visible |
| Different bytes under the same key | refused and the stored object kept |
| Role revoked before or during a download, another institution, licence withdrawn, superseded result | refused |
| 20 writers for one R2 key | one created |
| Interrupted cleanup | the next run finishes it. The referenced result stays |

## Cleanup

`reconcile` removes an object only if no receipt refers to it, its attempt has lost the job, no legal hold applies and the grace
period is over. An attempt is used once, so it can never publish that object later. Every removal has an audit event before and after.

## Limits

- **Legal holds have no source yet.** `held` is supplied by the caller, and the platform stores no holds (#1253).
- A download that is refused because the caller is no longer a member is recorded without a user id.
- Publishing uses the dataset rights at that moment. If they are withdrawn later, downloads are refused but the object stays.
- Hosted R2 was not tested: jurisdiction, cost, lifecycle rules and event delivery are unknown.

## Run

From `platform/`, with the frozen dependencies of `platform/` and `infrastructure/cloudflare/` installed:

```bash
pnpm --filter @gefi/api exec tsx --test --test-reporter=tap ../../research/cloudflare-outputs/r2.test.mts
```

CI runs the PostgreSQL suite, not this one.
