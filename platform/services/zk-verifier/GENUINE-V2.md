# Resident numeric verifier and independent admission — #75

This service implements Session 02's `gefi.verifier.v2` contract, using native
FZKML `1a8192fb1552ae4e124ef305841e81f540079d43`. The one supported relation is
`fzknum-1.0.0`, numeric contract digest
`87d097bb7c7af37def94289290fb53e996fc63094144150bc4b1e7112a8b50c0`.
Its three public client records and public weight use the unchanged v1 92-byte
canonical statement: 84 input bytes followed by the signed output. Proofs are
canonical base64 encoding of exactly 128 native compressed Groth16 bytes. No
private packet relation, user key import or URI fetch is supported.

## Authorized flow

The trusted host supplies two distinct 32-byte lowercase hex bearer capabilities.
`GET /v2/key-context` exposes only the current native key/parameter digests and a
fresh process-local context ID. `POST /v2/prove/numeric-statement` receives the
existing v1 public statement and returns exactly the contract proof object.
These provider operations require the service capability. Actual key material
stays resident in the selected native process. Native restart generates a new context; historical
admissions cannot substitute a new key for an old proof.

Session 01's API stores actual proof bytes and freezes an admission derived from
its canonical authorized records. `POST /v2/verify/numeric-statement` validates the
shared v2 request, independently fetches `GET /internal/verifier/admissions/:id`
from the configured API origin using the separate broker capability, and compares
its immutable expected context and active key to the request and resident tuple.
It checks artifact bytes/hash, canonical statement digest, admission expiry and a
maximum five-minute deadline. After native verification, it resolves admission
again before returning a bound result. Broker 401/403/404 rejects authorization;
409 rejects context; typed 503 blocked outcomes remain unavailable. Redirects
are never followed; lookup failure never authorizes body metadata.

An identical numeric verification can repeat. Reuse against a different request,
round, tenant, policy, roster, model or parent fails authorization/context binding.
Single-use dispatch and replay-safe accepted state belong to the API owner; this
service does not create another persistence implementation. A numeric pass always
states `verificationScope:numeric_statement_only` and
`applicationBinding:not_proven`. It cannot authorize a protected contribution,
private round, DP release, financial result or payment.

## Configuration and limits

V2 is unavailable by default. The implemented deployment profile must explicitly
select `GEFI_GENUINE_VERIFIER_MODE=research_loopback` or the64-bit Linux
`research_linux_process` profile and a loopback
`ZK_VERIFIER_BIND` (for example `127.0.0.1:18993`). Supply:

- `GEFI_VERIFIER_SERVICE_TOKEN`: 64 lowercase hex characters; API uses the same.
- `GEFI_VERIFIER_BROKER_TOKEN`: distinct 64 lowercase hex characters; maps to
  Session 01's `admissionToken` / `GEFI_VERIFIER_ADMISSION_TOKEN`.
- `GEFI_VERIFIER_BROKER_URL`: API origin, for example `http://127.0.0.1:18994/`;
  maps to Session 01's `GEFI_VERIFIER_ADMISSION_URL`.
- `GEFI_VERIFIER_SOURCE_REVISION`: exact 40-character implementation revision.

Non-loopback research deployment is rejected. The HTTP broker client accepts
HTTPS or explicit loopback HTTP, without userinfo, query, fragment or path.
Production transport, secret provisioning and durable key management remain
unavailable. Credentials used by the test suite are public synthetic fixtures.

JSON and broker responses are bounded to 16 KiB; eight concurrent HTTP requests,
one native job, a two-second broker timeout and a 30-second request timeout are
enforced. Native work retains its capacity permit even when an awaiting request
times out. Saturation fails closed. The in-process `research_loopback` profile has no OS memory/CPU isolation.
The Linux process profile enforces kernel address-space/CPU bounds, cancellation,
termination/reaping and ephemeral-key recovery; see
[resource conformance](resource-conformance/README.md) for exact semantics.
No aggregate host memory limit or production rate-limit is claimed.
`verifierEnvironmentDigest` hashes the OS/architecture/package/native-profile
descriptor; it is not a container digest or hardware attestation. Source revision
is trusted host configuration, not remote attestation.

## Reproduction and evidence

```sh
cargo +1.100.1 test --release --locked --manifest-path platform/services/zk-verifier/Cargo.toml -- --nocapture
cargo +1.100.1 clippy --locked --manifest-path platform/services/zk-verifier/Cargo.toml --all-targets -- -D warnings
```

Set `GEFI_V2_EVIDENCE_DIR` to retain public synthetic real proof bytes, the exact
92-byte statement, HTTP request/result and independent broker admission. Tests
exercise actual loopback HTTP for both service and broker, native proving and
verification, foreign proofs that verify under their own keys, context changes,
revocation before/after work, changed inputs/output/artifact, malformed/oversized
requests, missing backend, broker failures and resource saturation. Shared
structural fixtures separately validate shape; their zero bytes never count as
native proof evidence. A fixture authority exercises the broker seam; it does
not establish PostgreSQL-backed API admission. Run Session 01's actual live
adapter suite separately before reporting that integration complete.

Local reproduction uses Rust1.100.1. Actual Ubuntu24.04 x86_64 CI also passed
all six native verifier test methods, formatting and strict Clippy with Rust1.91.1
(run46636586289); that earlier combined run failed inherited aggregation formatting and stale API
stub expectations. The current stack composes the owner-reviewed integration
fixes; `evidence/native-ci.json` preserves the original remote result.
The pinned native crate
requires serde 1.0.228, serde_json 1.0.145 and sha2 0.10.8; Cargo.lock records this
compatibility profile. This service build is distinct from the earlier Python
wheel / Rust 1.85.1 profile. No dependency security audit is implied.
