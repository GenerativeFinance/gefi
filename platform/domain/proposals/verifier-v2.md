# Proposed additive verifier v2 — Session 04 / Session 01 / #211 owner

Status: historical proposal, superseded by the additive contract in
platform/contracts/v2/README.md and @gefi/schemas/verifier-v2. V1 stays strict.
Keep gefi.contracts.v1 strict and
unchanged. Reuse canonicalStatementBytes/canonicalStatementDigest and fzknum-1.0.0
vectors; do not introduce a second public-statement serialization.

Real backend identity: fzkml_groth16; upstream
1a8192fb1552ae4e124ef305841e81f540079d43; BN254 Groth16; exactly three clients,
one feature, scale 16. Do not label it ezkl or deterministic_stub.

A separately versioned gefi.contracts.v2 request should bind an actual proof
artifact SHA-256 and byte length to trusted expected context: canonical statement
digest, numeric-contract version/digest, supported circuit/relation identity,
upstream revision, and verifier-owned keyContextId. The API supplies expected
context from immutable authorized run policy, never from a proof producer's claim.
Return actual received artifact digest, evaluated statement digest, key context,
backend identity, outcome/reason and verifier runtime/source identity. No URI shape
or caller success flag is evidence.

The Python ResearchSession has a trusted ephemeral local keypair with no supported
key export. Session 04's PR #216 reports upstream key and parameter digests: bind
those to the trusted expected context as well as the statement/proof digests.
Digest availability does not imply portable key export or post-restart verification.
A keyContextId must therefore identify an active trusted verifier
context/session, not claim a portable verifying key. If a key digest cannot be
computed through an authorized supported interface, keep it absent and state the
limitation. After restart or loss of the local context, verification is blocked;
do not reconstruct an unrelated key or silently accept old evidence. Public-key
export/portable verification is a separate explicit capability if upstream adds it.

Required negatives: mutated proof bytes, wrong expected statement, wrong/missing
key context, wrong circuit/numeric version, unsupported shape, unavailable backend,
malformed response and late/stale context. Session 04 owns the real commands and
artifacts; Session 01 owns trusted context/persistence and API policy; Session 02
owns CI registration and internal attempt/evidence identities. Actual wire edits
wait for explicit #211-owner handoff; this proposal does not broaden v1 enums.
