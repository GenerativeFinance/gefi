# One-transaction intake (#1618, #1619)

Contract: `gefi.ci-intel.intake.v1`. Code: `intake.py`. Tests: `tests/test_intelligence_intake.py`.

`Intake.accept(raw_envelope, payload, now, expected_revision)` joins the envelope check (#1618), strict JSONL (#1616),
redaction (#1617) and the queue (#1619).

| Step | Refused with |
|---|---|
| 1. Authenticate the envelope: key, scope, time, signature, payload digest, revision | `IngestRefused` |
| 2. Parse the payload against a closed schema registry | `JsonlRefused` |
| 3. Match each record's repository, revision and run to the signed envelope | `IntakeRefused` (`record_binding_missing`, `record_binding_mismatch`) |
| 4. Redact each record for the `persist` sink | `RedactionRefused` |
| 5. In one transaction, consume the nonce and queue the redacted bytes | `IngestRefused` (`replay`), `QueueRefused` |

## Guarantees

- **Nothing is lost to a crash.** The nonce and the message commit together or not at all. The sender retries the same
  envelope.
- **A refusal writes nothing** and leaves the nonce unused.
- **The unredacted payload is never stored.** A field without a classification is refused in step 4.
- **A key can't speak for another scope.** All three signed scope fields must be bound to a record field, or the
  intake refuses its own configuration (`config_invalid`).
- **Same evidence, one message.** The message ID is a digest of the project, repository, revision, run and original
  payload digest. A new nonce for the same evidence gives `duplicate`.

## Operations

- **Changed redaction rules:** evidence sent again after a rule change has different redacted bytes, so the queue
  refuses it with `idempotency_conflict` and keeps the first copy. Decide by hand which one to keep.
- **Nonce pruning and loss:** as in [INGEST-AUTH.md](INGEST-AUTH.md). The nonce table is now in the queue's database,
  so both are backed up and restored together. After restoring an older copy, refuse intake for `max_lifetime + skew`.
- **Rollback:** delete `intake.py`, this file and its tests. Nothing imports them and nothing is provisioned.

## Limitations

- SQLite only. D1 has no interactive transactions, so a Worker needs one `batch()` that inserts the nonce and the
  message, relying on the nonce primary key to abort both. That is not built or tested.
- `max_payload_bytes` is checked after the caller has read the body. The transport must cap the stream.
- Not reviewed independently.
