# Genuine verifier boundary: gefi.verifier.v2

Additive contract owned by Session 02 for Sessions 01/04. Import
`@gefi/schemas/verifier-v2`. JSON Schema and shared fixtures are in this directory.
This is the agreed interface for implementing the actual Rust/Python adapter;
it does not activate production or certify a native proof by schema validation.
V1 remains strict/unchanged. The nested statement is **exactly** the existing
gefi.contracts.v1 PublicStatement; use its canonicalStatementBytes/Digest and
existing numeric vectors. No second statement serializer is introduced.

## Supported scope

Backend label: `fzkml_groth16`; pinned upstream
`1a8192fb1552ae4e124ef305841e81f540079d43`; relation `fzknum-1.0.0`;
numeric-contract file digest
`87d097bb7c7af37def94289290fb53e996fc63094144150bc4b1e7112a8b50c0`.
The only currently representable proof bytes are the public 128-byte BN254
Groth16 proof. The canonical statement remains 92 bytes. Private Packet/key
serialization is not exported by upstream; do not invent it or relabel a private
round as this public relation. Unsupported profiles must block explicitly.

## Request / trusted admission

The request contains an ID and bounded deadline; actual canonical-base64 proof
bytes; their immutable expected SHA-256/length; the v1 numeric statement; and an
expected context containing admissionContextId, tenant/project/model/model-version/
round IDs, roster and policy digests, explicit root/continuation parent identity,
statement digest, upstream/numeric-contract identity, and active verifier-owned
keyContextId/verifying-key/proving-parameter digests.

**Body metadata is never authority.** Session 01 supplies a trusted immutable
admission record through the authenticated service boundary. Session 04 resolves
admissionContextId independently and checks `admitGenuineVerifyRequestV2` semantics
before native verification: exact context equality, expiry, a maximum 300-second
deadline, active key context/digests, actual proof bytes/digest, and the existing
canonical statement digest. A missing trusted admission resolver is a blocker,
not permission to trust body.expected. Session 01 rechecks current permissions,
roster/policy and parent state atomically at acceptance. Existing authenticated
contribution checks remain mandatory; no second authentication scheme is defined.

An operator-local ResearchSession may own an ephemeral keypair. The reported key
and parameter digests must match that active verifier context. No imported caller
key is accepted. Restart/context loss blocks old evidence rather than recreating
an unrelated key. Digests do not imply key export or portable verification.

## Results / failures

A passed result is `verified:true`, reason `verified_numeric_statement`, and
explicitly `verificationScope:numeric_statement_only`, `applicationBinding:not_proven`.
It echoes the exact request/artifact/statement/context/key identities and actual
verifier source/environment identity. `bindGenuineVerifyResultV2` checks these
bindings after authenticated transport and native verification. This numeric proof
does **not** cryptographically bind the application context, authenticate a roster,
prove participant permissions, supply DP or establish accepted round execution.
Session 01 must never promote it to a stronger acceptance claim.

Failed/blocked results can never set verified true. A separate bounded error
envelope is available before trusted admission (nullable request ID, closed reason
codes, no tenant/key metadata or arbitrary native stack traces). Unavailable
backend/context/deadline yields blocked; malformed/unauthorized/mismatched evidence
fails closed. Recheck key/admission validity before committing a long-running
result. No URI-shaped success, mock, or fallback proof is allowed.

## Adapter handoff and validation

Session 04 may implement the Rust/Python service boundary against this version and
these fixtures. Required live cases: genuine numeric positive, changed proof or
statement, incorrect expected tenant/project/model/round/roster/policy/parent,
wrong/missing active key/parameters, expired admission, unavailable backend,
unsupported private shape and malformed response. Native positive evidence must
come from the actual backend; fixture success is only structural conformance.

Session 01 must add an explicit v2 adapter to AcceptanceDriver; do not broaden
v1's ezkl/deterministic_stub enum or accept a producer's approval flag. The result
must stay scoped to numeric verification until all separate application acceptance
requirements and genuine private boundaries are met.

Current tests: 26 TypeScript tests, one Python test method over 16 shared structural
fixtures, plus schema typecheck. Zero proof bytes are deliberately used in the
structural fixtures: they do not verify natively. No native verification is claimed.
Regenerate JSON Schema with `pnpm --filter @gefi/api exec tsx ../../ci/generate-verifier-v2.mts`.

Evaluation entry points for Session 04 #90: `evaluation/harness.py` (protocol,
chronological split/leakage checks, aligned generic baseline comparison) and
`@gefi/schemas/domain/evidence` (frozen criteria, metric units/uncertainty, immutable
attempt/result ingestion). Producer review stays unreviewed. Genuine proof/privacy
acceptance is a trusted receipt integration, not a producer-set state field.
