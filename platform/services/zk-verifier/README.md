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
