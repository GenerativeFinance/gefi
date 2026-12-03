# Session 01 / Session 04 private verifier seam

Contract: Session 02 `e3a47a4b1d862352c3fe13f24efaf5a68d5f19fe`, imported from
`@gefi/schemas/verifier-v2`. V1 serialization and enums remain unchanged.

## Exact transport and lookup

- API -> native: `POST /v2/verify/numeric-statement`, v2 request/result/error.
- API -> native: `GET /v2/key-context`, direct `VerifierKeyContextV2` object,
  or the v2 error envelope with `key_context_unavailable`. Never export keys.
- API -> native: `POST /v2/prove/numeric-statement`, direct existing v1
  `PublicStatement` body, returning exactly the accepted request's `proof` object.
  API hashes/stores actual bytes and checks the key tuple before/after preparation.
- Native -> API: `GET /internal/verifier/admissions/:admissionContextId`, direct
  `TrustedVerifierAdmissionV2` JSON (`requestId`, `expected`, `admissionExpiresAt`,
  `activeKey`). This is a private broker interface composed from the accepted v2
  types, not an independently invented numeric or public application contract.

No authenticated canonical verifier transport currently exists. This integration
uses the existing private service-credential pattern, separate from user OAuth
and participant credentials. The host supplies two distinct 32-byte hex bearer
capabilities: `GEFI_VERIFIER_SERVICE_TOKEN` for API -> native and
`GEFI_VERIFIER_ADMISSION_TOKEN` for native -> API. Do not reuse the participant
token, user credential, or an existing unrelated service credential. Missing or
invalid credentials reject before context lookup; never authorize body metadata.
HTTPS/private binding is required outside explicit loopback research fixtures.
There is no automatic credential provisioning or new user identity provider.

`createGenuineVerifier(repository, tenantId, options)` implements the API client
and immutable admission store. Register the broker with
`registerVerifierAdmissionBroker(app, verifier)` before the first app request.
`resolveModelContext` is a trusted server callback for current project/version and
parent; tenant/model/round/roster/policy fields are derived from canonical records.
No public issuance route is introduced. `issue` receives the verified principal
and its authorization expiry from the owning server operation, never caller claims.

Native broker origin configuration: `GEFI_VERIFIER_ADMISSION_URL` is the API origin
(for local fixtures `http://127.0.0.1:18994`). Use existing `ZK_VERIFIER_BIND` for the
native loopback listener (`127.0.0.1:18993`) and explicit `GEFI_VERIFIER_MODE=research_local`.
The API's explicit `researchLocal` option allows loopback HTTP only; ordinary
configured origins require HTTPS and never follow redirects. The two scoped
credentials above are distinct and must be supplied by the trusted host.

The native AdmissionResolver loads the immutable broker record independently,
then compares its expected key tuple against the native process's OWN current
key/parameter digests. The broker's `activeKey` is only the API-observed tuple; it
is not authority to load caller keys or override native state. Recheck native key
and admission expiry before returning a long-running result. Native restart/key
loss makes old admissions unavailable. Never generate a substitute key to make
a historical proof pass. Broker lookup errors do not fall back to body.expected.

## Application boundary

Session 01 resolves tenant/project/model/version/round, frozen roster/key and
policy digests, parent identity, actual proof bytes/digest and v1 statement from
authorized server records. No public endpoint may mint a trusted admission from
a caller-provided expected object. Expiry is bounded to the authorized operation.
Session 01 rechecks permissions, enrollment, parent/policy and active key before
recording a numeric receipt. A numeric passed receipt remains
`numeric_statement_only` / `applicationBinding:not_proven`. It cannot complete a
private/proof-required round or become an ezkl/deterministic_stub v1 receipt.
Complete authenticated contribution validation and an implemented application
relation remain required.

## Validation handoff

Rust should enforce both scoped bearer capabilities in its private adapter, expose
the key context above, load broker admissions independently, and retain native
positive/negative, wrong tenant/project/model/round/roster/policy/parent, revoked
admission, expired deadline, wrong key, restart/key-loss and unavailable broker
cases. Session 01 will run its live adapter suite with
`TEST_GENUINE_VERIFIER_URL`, `TEST_GENUINE_VERIFIER_SERVICE_TOKEN`,
`TEST_GENUINE_ADMISSION_URL` and `TEST_GENUINE_ADMISSION_TOKEN` using fixture-only
credentials. No private packet, witness or key bytes are requested.

## Live PostgreSQL conformance

Build Session 04's verifier from a clean checkout of
`fde18d3af6104908b679e84e83a5e03d26f21662` with `cargo +1.100.1 build --release
--locked --manifest-path platform/services/zk-verifier/Cargo.toml`. From the API
checkout with its pinned pnpm dependencies installed and Docker available, run:

```bash
TEST_NATIVE_VERIFIER_BIN=/absolute/path/to/release/gefi-zk-verifier \
TEST_NATIVE_VERIFIER_SOURCE_REVISION=fde18d3af6104908b679e84e83a5e03d26f21662 \
bash platform/scripts/test-genuine-verifier-live.sh
```

The runner provisions and removes a dedicated PostgreSQL 17 container. It starts
and stops the actual Rust process and an API broker on loopback, with distinct
fixture credentials generated for each run. It supplies the native process's
`GEFI_VERIFIER_BROKER_URL` and `GEFI_VERIFIER_BROKER_TOKEN` directly. This runner
requires the explicit binary and revision and runs the live test file with zero
skips. See [runtime evidence](evidence/issue-76-v2-native-postgres.md).
