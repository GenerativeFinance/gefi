# Actual TLS dispatch reply conformance — #79 / #76

This child slice consumes Session05 PR430's actual mTLS coordinator and Session01 PR419's existing reply shape. It exercises malformed, mismatched and unavailable replies using a controlled loopback HTTP responder. The responder has **no PostgreSQL database, ledger, real worker authority or release policy**. It deliberately emits replies the owner database normally prevents. Session05's separate real PostgreSQL/crash/retry evidence remains necessary and retains its own source/environment.

The new boundary checks require the reply's grantId to be the requested grant, attemptNumber to be an integer1..5, releaseState to be possible/disclosed, and leaseUntil to have an explicit timezone. The existing checks of201status, binding/artifact/recipient/epoch/replay and remaining lease continue to apply. Unusable replies cause no artifact send. The service still attempts not_sent reconciliation when an attempt was returned; the real owner may refuse a malformed attempt number, which must remain unresolved rather than being treated as acknowledged.

Run after committing source, with CPython3.11.14 and the recorded OpenSSL runtime/tool:

```sh
python platform/services/secure-aggregation/dispatch-conformance/run.py --out /tmp/public-grant-reply-evidence
```

The26real-process TLS cases include valid delivery; changed binding, recipient, artifact, epoch or grant; replay; invalid attempts; uncharged state; missing/expired/naive leases; unexpected200;401/403/404/409/422/503; malformed/oversized JSON; disconnect; and unavailable outcome acknowledgement after a valid local send. Each refusal requires a recipient-observed dispatch_refused response, no received artifact, no local delivery state, and no attempted handed_off outcome. The positive control verifies exact128public zero bytes; the failed outcome acknowledgement control keeps recipient processing unconfirmed. Requests and actual process/resource/TLS observations are retained, excluding the temporary credential/key files.

Initial source75af4725 failed6cases: wrong grant, attempt0/-1/6, reserved release and naive future lease. Those replies delivered the public fixture under the prior service checks. The original report is retained separately; the correction is qualified by rerunning all26cases. Passing this gate does not establish owner accounting completeness, exactly-once disclosure, financial validity, independent-host isolation or private aggregation. No production sampler is activated; blocked_sampler_unavailable remains. Session01 owns durable outcomes and Session02 owns canonical promotion of this executable gate.
