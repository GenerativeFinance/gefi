# Idempotent ingestion queue and dead-letter table (#1619)

Parent: #1595 (GEFI-INT-03). Contract: `gefi.ci-intel.ingest-queue.v1`. Status: **sidecar, not wired**. Nothing in
`run.py`, `aggregate.py`, `.github/workflows/*` or the `Platform / Required` check calls this code, and no queue or
database is provisioned.

`ingest_queue.py` is standard library only and runs on Python 3.11 or later.

## Where this sits

```
verified envelope (#1618) → redacted payload (#1617) → Queue.enqueue(message_id, project, payload)
                                                              │
                                             Queue.process_one(handler) ─► records + checkpoint (one transaction)
                                                              │
                                                     dead_letters ◄─ retries exhausted / poison / conflict
                                                              │
                                           replay_dead_letter(operator, reason) ─► audit (append-only)
```

`intake.Intake` ([INTAKE.md](INTAKE.md)) runs these steps with the nonce and the message in one transaction.

The isolation spec proposed in #1667 has a Cloudflare Queue (`gefi-intel-ingest`) with one consumer and a D1 database.
Cloudflare Queues deliver at least once, so the consumer must be idempotent by itself; that is what this module
provides. Its tables use only SQLite features D1 also supports (primary keys, `ON CONFLICT`, triggers, transactions).
No D1 run has been done.

## Guarantees

| Property | How |
|---|---|
| Duplicate delivery of one message → one record | `message_id` is the primary key; a second `enqueue` with the same payload returns `duplicate`. A done message is never processed again. |
| Same evidence under two message ids → one logical record | Records are keyed by `(project, record_key)` with a content-derived key. The second insert is a no-op if the body is identical. |
| Same id, different payload | Refused (`idempotency_conflict`); the stored message is never overwritten. |
| Same record key, different body | The message is dead-lettered (`record_conflict`); the first record is kept. |
| Crash between writes | Records, checkpoint, message state and audit entry are committed in one `BEGIN IMMEDIATE` transaction. A process killed inside it (tested with `os._exit` after the record write and after the checkpoint write) leaves no record and no checkpoint, and the message stays `pending`. |
| Concurrent workers | The handler runs outside the transaction. Completion, retry and dead-letter writes require a `pending` message with both the same attempt count and the same operator replay count. A worker that loses the race gets `lost_race` and writes nothing, even if operator replay reset the attempt count to a previously used value. |
| Bounded retries | `Retryable` and unexpected handler errors retry after `backoff(n) = min(cap, base · 2^(n−1))`. At `max_attempts` the message is dead-lettered (`retries_exhausted`). Defaults: 5 attempts, 30 s base, 1 h cap. |
| A handler that kills its process | The start is committed before the handler runs. A start with no outcome after `handler_lease` (900 s) is a lost worker: it uses one attempt and is audited as `worker_lost`. At `max_attempts` the message is dead-lettered (`worker_lost`). Messages without a start in progress go first, so one bad message does not hold up the others. Set the lease above the longest handler run: a slower worker that is still alive gets `lost_race`. |
| Poison | `Poison`, invalid handler output (not a list of `Record`s, bad or duplicate keys, NaN, non-JSON) or a record conflict dead-letters at once. |
| Operator replay | `replay_dead_letter(message_id, actor, reason)` needs a named operator (not `system`) and a one-line reason of 8–500 characters. A reason or name that looks like a credential is refused, because the audit log cannot be corrected. It resets the attempt budget and is written to the audit log in the same transaction. |
| Audit | Every transition is appended to `audit`. Triggers abort any `UPDATE` or `DELETE` on it. |

## Handler contract

`handler(project, payload) -> list[Record]` must be a pure function of its input: no I/O, no clock, no randomness.
It runs outside the transaction and may run more than once for the same message (after a crash, or on two workers
at once). Only one run commits. The payload it receives has already been verified (#1618) and redacted (#1617).

## Operations

- **Dead letters:** `dead_letters()` lists them with reason, attempts and replay count, never content.
- **Replay:** fix the cause first (a schema registration, an upstream bug), then replay with a reason that names the
  fix. A message that fails again returns to the dead-letter table with its replay count kept.
- **Evidence:** `snapshot()` gives message, record, checkpoint, dead-letter and audit counts, with no payload or
  record content.
- **Recovery:** after any crash, restart the worker. Nothing needs repair: uncommitted work was rolled back and its
  message is still `pending`.
- **Rollback:** delete `ingest_queue.py`, this file and `tests/test_intelligence_ingest_queue.py`. Nothing else imports
  them, and nothing was provisioned.

## Verification

From `platform/ci`:

```bash
python3 -m unittest tests.test_intelligence_ingest_queue
```

The fixtures cover:
- repeated delivery of one message, the same evidence under two ids, an id reused with another payload, and
  conflicting record content;
- project isolation, and 8 workers draining 40 messages concurrently;
- a hard crash in a child process at both points inside the commit transaction, and an exception raised at the same
  points in-process;
- the backoff schedule and its cap, exhaustion into the dead-letter table, unexpected handler errors, poison, and five
  kinds of invalid output;
- an audited operator replay and its validation, and the append-only audit log;
- input validation, and a snapshot that carries no content.

## Limitations

- SQLite locally; D1 not exercised. A Cloudflare Queue's own retry and dead-letter settings would sit in front of this
  and should be set to hand messages over rather than drop them; that is a deployment decision for #1605/#1667.
- The handler must be pure, because it runs outside the transaction. A handler with side effects would need a
  transactional outbox, which is not provided.
- Retention of `done` messages and audit rows is not implemented; it belongs to the retention limits in #1670.
- No hosted CI run yet, and no independent review.
