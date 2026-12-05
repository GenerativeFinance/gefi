# Operational replay for exact cash

Use the authorization header and project identity from [cash API](cash-api.md).
Replay endpoints also require the current project `replay:read` grant.
A rerun additionally requires `replay:run` and `runs:write`.

- `GET /v1/financial/cash-runs/:id/historical` returns
  `{ "mode": "retrieve_evidence", "executed": false, "artifactDigestVerified": true, ... }`
  after checking the original receipt and bytes. Follow its artifact URI, or
  use the original project receipt's scoped artifact route.
- `POST /v1/financial/cash-runs/:id/replays` accepts
  `{ "mode": "exact_replay" }` or `{ "mode": "approximate_rerun" }` with an
  `Idempotency-Key`. It returns a replay receipt, a linked attempt, an optional
  output receipt, and a completion time. A concurrent repeat may receive 202
  while the accepted request is running. Reusing the key for another mode or
  original run yields 409.
- `GET /v1/financial/cash-runs/:id/replays/:replayId` returns that durable
  receipt and attempt. The replay ID is `replay.requestAttemptId`.

An exact replay uses the original input and embedded run context so it can
compare complete output bytes. On equality it writes a new attempt and receipt
that reference the existing content-addressed artifact. An approximate rerun
uses the approved bounded producer with a fresh attempt context, records the
new output and leaves `outputMatch` null. This version supports the currently
approved source and environment, with up to one bound feature snapshot. A missing matching producer returns a
blocked receipt. A changed candidate digest returns a failed receipt. An
interrupted request whose outcome remains unknown becomes a terminal failure
without a new dispatch on the same key. Replay outcomes do not grant proof,
privacy assurance or permission to publish.
