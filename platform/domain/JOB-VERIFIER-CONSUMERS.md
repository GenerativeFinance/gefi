# Job and verifier consumer examples

The approved `examples/job-spec.v1.json` is a synthetic admission payload.
Variables in a real request come from the currently authorized manifest and its
scoped run. A worker claims a known attempt, then uses the returned fencing
generation for subsequent commands. The Session 01 authenticated worker route
validates the following command shapes.

```json
[
  {"command":"claim","attemptId":"attempt-2"},
  {"command":"heartbeat","fence":3},
  {"command":"read_artifact","fence":3,"receiptId":"receipt-1"},
  {"command":"acknowledge_cancel","fence":3}
]
```

The worker reads the actual authorized artifact bytes and the
`X-Content-SHA256` response header. A stale fence, cancellation, revoked access,
or an output receipt from another attempt prevents the read. Cancellation
acknowledgment and resource-failure recovery require confirmed execution stop.
The worker's current `JobState` projection exposes stage, fence, measurements and
ordered history. The completed output receipt is retained on the durable job
row. Use the separately authorized receipt reader for the artifact itself.

`../contracts/v2/fixtures.json` contains the shared TypeScript/Python/Rust
numeric-verifier request and response examples. The application can display
numeric proof validity, unavailable or failed verification, and its own round
acceptance as separate states. Verifier success alone establishes the declared
numeric statement.
