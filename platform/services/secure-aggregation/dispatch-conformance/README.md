# Actual TLS dispatch reply conformance — #79 / #76

This child slice consumes Session 05 PR #430's actual mTLS coordinator and
Session 01 PR #419's existing reply shape. A controlled loopback HTTP responder
supplies malformed, mismatched and unavailable replies. It has no PostgreSQL
database, ledger, real worker authority or release policy. The owner database
normally prevents these invalid replies. PR #430's real PostgreSQL crash/retry
evidence remains necessary and retains its own source and environment.

Session 05 incorporated the finding directly into PR #430 at `a5404867`.
This child consumes that exact coordinator implementation; its final diff has
no production transport change. The coordinator requires the requested `grantId`, an integer `attemptNumber`
in 1..5, `releaseState` of `possible` or `disclosed`, and a `leaseUntil` with an
explicit timezone. Existing status, binding, artifact, recipient, epoch, replay
and remaining-lease checks continue to apply. An unusable reply prevents the
artifact send. The service attempts `not_sent` reconciliation when an attempt
was returned; the real owner may refuse a malformed attempt number. Such a
refusal must remain unresolved rather than being treated as acknowledged.

Run after committing source, using the recorded CPython and OpenSSL versions:

```sh
python platform/services/secure-aggregation/dispatch-conformance/run.py --out /tmp/public-grant-reply-evidence
```

The 26 cases run the coordinator and clients as separate processes over actual
TLS. They cover valid delivery; changed binding, recipient, artifact, epoch or
grant; replay; invalid attempts; an uncharged release; missing, expired or naive
leases; unexpected HTTP 200; HTTP 401/403/404/409/422/503; malformed or oversized
JSON; disconnect; and unavailable outcome acknowledgement after a valid send.
Each expected refusal requires a recipient-observed `dispatch_refused`, no
received artifact, no local delivery state and no attempted `handed_off`
outcome. The positive control checks exactly 128 public zero bytes. The failed
outcome-acknowledgement control keeps recipient processing unconfirmed.

Initial source `75af4725` failed six cases: wrong grant, attempts 0/-1/6,
reserved release and a naive future lease. All six delivered the public fixture.
The original failed report is retained unchanged under `evidence/initial-failure`.
Its `rejectionStage` field described the expected stage even for failed cases;
use `expectedOutcomeSatisfied`, `actualArtifactDelivery` and recipient
observations to assess those retained failures. New runs label an unmet
rejection explicitly. The earlier Session 04 correction is under `evidence/qualified`;
the independent confirmation of the owner's implementation is under
`evidence/owner-qualified`, with
transport regressions under `evidence/configuration-regression`. Reports record
exact source revisions, source hashes, runtimes and actual process/TLS/resource
observations. Temporary credentials and private keys are excluded.

Passing this gate does not establish durable accounting, exactly-once disclosure,
financial validity, independent-host isolation or private aggregation. No native
proof or production privacy sampler runs here; `blocked_sampler_unavailable`
remains. Session 01 owns durable outcomes. Session 02 owns canonical promotion
of this executable gate.
