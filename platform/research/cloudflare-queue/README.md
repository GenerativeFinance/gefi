# Job dispatch through a queue (#1522)

**Status:** the outbox in `apps/api/src/durable-jobs.ts` is tested code with **no caller in the running platform**. The Cloudflare
part is a disposable local trial. Real dispatch stays blocked until #1521 can prove that an attempt has stopped, and until hosting
is decided in #1256.

## How it works

- **The outbox is the job's event log.** A job and its `queued` event commit together. The event stays pending until a worker claims
  the job, so nothing is ever marked as sent and a dispatcher crash cannot lose one. No new table or migration is needed.
- **A message is one opaque reference:** a digest of the tenant and the event. It names no tenant, project or job.
- **`deliver` decides, in one PostgreSQL transaction.** It checks the worker's current rights, the policy, the attempt and the
  capacity, then claims the job. The queue Worker only does what the answer says.

| Answer | Meaning | Message |
|---|---|---|
| `claimed` | this delivery started the attempt | acknowledged |
| `not_pending` | already claimed, canceled, replaced, or never issued | acknowledged |
| `refused` | malformed, or the worker's rights or the policy no longer allow it | acknowledged |
| `expired` | older than the deadline, 15 minutes by default | copied to the dead-letter queue, then acknowledged |
| `busy`, `unavailable` | capacity is taken, or something is down | retried |

**Until the deadline** the dispatcher may send an event again, even if one copy reached the dead-letter queue. **After it**, only
`redrive` can dispatch the job. That needs `jobs:recover`, checks policy and budget again, and writes a new event and an audit event.
`expiredDispatches` lists what is waiting. Use that list, not the queue: Cloudflare
[deletes dead letters after four days](https://developers.cloudflare.com/queues/configuration/dead-letter-queues/) if nothing reads them.

## Results, 23 December 2026

`packages/db/tests/job-dispatch.test.ts` runs against PostgreSQL. `queue.test.mts` adds a real local queue in workerd.

| Check | Expected | Observed |
|---|---|---|
| 10 jobs, 20 deliveries each, after two dispatcher interruptions | 10 attempts, 10 accepted results | 200 deliveries, 10 claims, 190 repeats, 10 attempts, 10 accepted results |
| Answer lost after the claim | no second attempt | second delivery `not_pending`, 1 attempt |
| Two faulty messages in a batch of five | only those two are retried | the other three were delivered once |
| Outage past the last retry | dead letter, job kept | 4 deliveries, 1 dead letter, job still pending |
| Cancellation before, after and at the same time as each of 20 worker commands | no result after a cancellation | none. Capacity was held until the stop was confirmed |

## Limits

- **`recordOutput` is not fenced.** A canceled worker can still store an output receipt. It cannot make it the job's accepted
  result, because completion checks the fence. A reader must therefore use the job's completed receipt.
- A dead letter must stay in the source queue's jurisdiction. Local queues have none, so this was not tested.
- Hosted delivery times, limits and cost are unknown.
- The trial's supervisor is a flag set by the test. It proves nothing about real process termination.
- There is no job route or screen for people yet. Reopening a job was tested through the coordinator, from a second instance.

## Run

Use a new, empty database for each run. From `platform/`, with the frozen dependencies of `platform/` and
`infrastructure/cloudflare/` installed:

```bash
export GEFI_QUEUE_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/gefi_queue_trial
pnpm --filter @gefi/api exec tsx --test --test-reporter=tap ../../research/cloudflare-queue/queue.test.mts
```

CI runs the PostgreSQL suite, not this one.
