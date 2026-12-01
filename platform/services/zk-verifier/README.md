Current additive native integration is documented in [GENUINE-V2.md](GENUINE-V2.md).
The v1 routes below retain their fail-closed behavior. Historical evidence and
unresolved deployment limitations are preserved here; PR218 is currently ready
for review, and a ready flag alone does not complete API/key integration.

# Verification boundary (#75)

The HTTP service validates the existing `gefi.contracts.v1` requests, but
does not have an approved genuine backend, trusted expected statement or
verification-key policy. Every valid verification request therefore returns
HTTP 503 with the existing `ServiceError` envelope (`internal_error`). A URI,
hash, prover-looking filename or cohort count cannot produce `verified: true`.
Malformed/version-invalid requests return HTTP 422. JSON bodies are limited
to 16 KiB before application processing. `/health` reports process liveness,
not verification readiness.

This deliberately removes the former deterministic URI/cohort success path.
It does not implement remote proof fetching, cryptographic verification,
authorization or replay-safe acceptance. Do not retry an unavailable result
as a local successful stub. The real, session-local FZKML fixture and its
negative cases are in PR #216; its ephemeral research key is not an approved
production key. No new wire serialization or prover label is introduced here.

## Reproduction and integration

From the repository root, with Rust 1.100.1 (the merged service-contract
dependency lock needs a newer compiler than upstream FZKML's Rust 1.85.1):

```sh
cargo +1.100.1 test --locked --manifest-path platform/services/zk-verifier/Cargo.toml
cargo +1.100.1 clippy --locked --manifest-path platform/services/zk-verifier/Cargo.toml --all-targets -- -D warnings
```

Actual macOS arm64 test run: three methods passed. These exercise all shared
client/aggregation request fixtures, malformed JSON, unsupported fields,
invented digest-bearing URIs, a large valid cohort count and oversized input.
These HTTP tests establish failure behavior, not proof validity.

Session 01 owns API-client fallback behavior and the live integration-test
expectations: both valid remote calls must yield `false / verifier_internal_error`
and raw HTTP 503; invalid requests remain 422. Session 01 acknowledged that
handoff. Session 02 owns a correctly named genuine-backend contract and
trusted-context/result extensions. Both are prerequisites to enabling a
production positive path; #75 remains open.

## Executed live API handoff

Session 01 published its coordinated client/test changes in
`codex/s01/63-signed-contributions` at
`723550a273110506e00c70b92f3068c8a6ef48c3`. In an isolated checkout, cherry-picking
this verifier change produced tested integration revision
`b1907aea033c7d205727b24e6897b6320bebd42d` (branch
`codex/s04/75-live-conformance`). The real Rust service bound only to loopback;
**19 API unit/live HTTP tests across two files passed** on Node 24.22.3,
pnpm 10.33.3 and Rust 1.100.1. The full transcript and source/runtime provenance
are in `evidence/`. Reproduce after installing the locked platform workspace:

```sh
TEST_ZK_VERIFIER_URL=http://127.0.0.1:18092 pnpm --filter @gefi/api exec vitest run src/zk-verify-client.test.ts src/zk-verifier.integration.test.ts
```

Start this verifier first with `ZK_VERIFIER_BIND=127.0.0.1:18092`. These are actual
HTTP failure-envelope checks plus client policy tests; no proof-required round
was accepted. Session 01's branch must still be integrated into main, so the
standalone verifier PR remains a draft. The named-backend/trusted-context v2
contract remains a Session 02 proposal, not an enabled capability.

## Current additive v2 integration

PR218 is ready for review; its ready flag does not enable a backend. Session02's
verifier-v2 contract is now approved. [PR231](https://github.com/GenerativeFinance/gefi/pull/231)
implements actual resident numeric verification with independently fetched
admissions. Session01 [dd86f44](https://github.com/GenerativeFinance/gefi/commit/dd86f44)
retains seven actual PostgreSQL/API/native checks against native ea761a6. The
v1 routes in this PR remain unavailable; numeric_statement_only /
applicationBinding:not_proven cannot authorize a private application round.
Earlier proposal/draft statements above describe the original evidence period.


### Expanded HTTP input and capacity conformance

`evidence/http-input-capacity/` retains a committed-source run of7 Rust methods
and50named actual HTTP cases with0skips. Numeric counts, weights, input and
order/output mutations with independently authorized recomputed digests reach
native verification and fail; mismatched authorized digests reject before native.
Each negative response records the actual native-call delta. A real delayed
broker response exercises the2second timeout. Controlled session-lock contention
checks that an actual HTTP prover task retains its capacity permit after client
cancellation, then recovers with a fresh genuine proof and verification. This
does not simulate memory exhaustion or establish a native memory ceiling.
The accepted relation, serializer and numeric-only assurance remain unchanged;
Session01 owns authenticated metadata and durable acceptance/release enforcement.
