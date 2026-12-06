# Signed contribution admission — s01 / Refs #63

This component is stacked on #58/#59. It does not close #63: project/round contract
review, authoritative enrollment provisioning, artifact-byte integrity and the
supported genuine verifier/accountant integration remain gates. No Cloudflare
Worker, native crypto service, financial calculation or frontend is rewritten.

## Admission and frozen quorum

Authenticated round creation uses a strict runtime schema: a real owned model,
64-hex model hash, positive finite epsilon and 3–100 approved participant UUIDs.
An explicit quorum must equal that roster's size. Duplicate IDs, duplicate signing
keys, unsupported keys, foreign/missing/revoked enrollment, zero/fractional quorum,
null epsilon and unknown policy override fields are rejected. Admission support for
a roster size is not proof that a native backend supports that workload size.

All approved identities and Ed25519 public keys are snapshotted at admission with
an immutable round policy hash. The quorum and denominator are the entire declared
roster. They do not decrease when an update is invalid, a participant is suspended,
or a key rotates. Such changes require explicit review/abort, not an automatic
replacement or refund. Database constraints tie roster members, policy hash,
model/version, quorum and denominator to the immutable manifest and prevent late
roster updates/deletes or changes to the admitted denominator.

## Separate participant credential namespace

Only POST `/v1/federation/rounds/:roundId/updates` accepts
`Authorization: Participant <canonical participant UUID>`. The header locates the
enrollment. The verified Ed25519 signature over the entire request is the
participant credential. The key must match both the current enrollment and the
frozen roster. A changed live key cannot authenticate submissions for an existing
round. User OAuth credentials cannot submit participant updates, and a participant
request cannot become a user principal or access other routes. This is the
[canonical participant credential profile agreed under #61](https://github.com/GenerativeFinance/gefi/issues/61#issuecomment-7447302700).

The strict payload contains organization, model, model-version hash, round,
participant, policy hash, dataset snapshot commitment, update commitment, declared
contribution-byte digest, masked R2 URI, `dpApplied: true`, issued/expiry timestamps
and a canonical 64-byte Ed25519 signature encoded as base64. Signatures expire
within five minutes. Unknown fields (including raw gradient payloads) are rejected.
All IDs used by the signing client must be canonical lowercase UUIDs.

`signingBytes` in `apps/api/src/contributions.ts` exports the exact encoding:
UTF-8 `gefi/contribution/v1\0` followed by recursively sorted-key JSON of the
payload excluding `signature`. The policy hash uses a distinct
`gefi/round-policy/v1\0` domain. These are local TypeScript admission contracts
proposed for review; they do not replace or alter Session 04's native
`gefi.contracts.v1` / `FZKNUM01` serialization.

Current enrollment, status, frozen key and all context bindings are checked inside
the same tenant transaction as insertion. A concurrent identical request returns
one 201 and one 200 with the same receipt. Different content for an accepted
participant/round is 409. Accepted receipts and audit events are immutable. Exact,
still-valid signed replay returns its original receipt even after a completed
round; it does not spend again or replace the cohort. New/conflicting submissions
after closure fail. Expired historical requests must use an authorized receipt-read
path rather than granting indefinite authentication with an old signature.

## Persistence and remaining gates

Migration 0004 adds `round_roster`, signed-context and contribution-digest columns,
ownership checks, immutable roster triggers and deferred manifest/quorum checks.
Apply migrations 0000–0003 from the parent components first. Older rounds with no
approved roster are not silently upgraded or accepted in authenticated mode.
Private signing keys are never persisted in the application database.

The declared contribution digest is signed, but this component does not fetch
masked bytes or prove clipping/noise/aggregation. That integrity and computation
boundary belongs to #78 and Session 04. A signed `dpApplied` flag is not proof of a
privacy mechanism. The current route binds the tenant and immutable model identity.
Project-scoped admission still needs an authoritative project grant and a
server-derived project binding in the signed context. Operator provisioning of
enrollment and key ownership also needs a reviewed administration workflow before
production admission.

Ordinary proof-required completion remains 503 until approved expected statement,
key/backend policy and genuine verifier context are integrated. Tests that create
a completed round use an explicitly labeled simulation fixture; no genuine native
proof or production workload support is asserted.

The follow-up transport/authentication gate caps federation bodies at 16 KiB before
tenant work and does not reveal missing-round or expiry classification to a caller
whose signature/context has not been authenticated.
