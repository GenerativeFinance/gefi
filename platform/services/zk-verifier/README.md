# Verification boundary (#75)

The HTTP service validates the existing `gefi.contracts.v1` requests, but
does not have an approved genuine backend, trusted expected statement or
verification-key policy. Every valid verification request therefore returns
HTTP 503 with the existing `ServiceError` envelope (`internal_error`). A URI,
hash, prover-looking filename or cohort count cannot produce `verified: true`.
Malformed/version-invalid requests return HTTP 422. JSON bodies are limited
to 16 KiB before application processing. `/health` reports process liveness.
`/ready` reports service reachability with `proofVerification: unavailable`
and `productionReady: false`.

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

Start this verifier first with `GEFI_MODE=demo` and `ZK_VERIFIER_BIND=127.0.0.1:18092`. These are actual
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

## Standalone API adoption

PR218 now includes Session01's exact published adoption5a1bcba as a
cherry-pick, preserving its author and all four API file contents. The default
client and actual HTTP test expect503/false when the v1 backend is unavailable.
The API rejects without completing the round or charging the legacy policy
counter; charging follows verification. Explicit server-owned demo mode remains
simulation. The standalone branch passed20API/live methods,3Rust methods and
API typechecking on1a46b5a; evidence is in `evidence/standalone-api-adoption`.
This resolves the stale standalone CI expectation rather than changing a draft
flag or enabling stub success. Genuine numeric v2 remains the additive PR231.


### Current-main reconciliation

`evidence/main-reconciliation/receipt.json` records the exact source and base
including the concurrent published824173d fix. All35API tests across8files
passed, including actual loopback v1 HTTP and readiness checks, alongside3Rust
methods, strict locked Clippy and API typechecking. The strict Session01 client
policy remains byte-identical to5a1bcba. Merged runtime startup requires explicit
demo mode; v1 readiness reports proof verification unavailable and production
not ready. This evidence does not promote v1 to genuine verification. The PR
stays draft pending the separately documented production integration requirements.
