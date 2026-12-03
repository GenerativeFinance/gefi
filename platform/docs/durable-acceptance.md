# Durable acceptance and disclosure journal — Session 01 / #76

This slice builds the control-plane transitions before the native backend,
accountant and run/evaluation integrations arrive. It does **not** enable ordinary
verified-success. The default authenticated driver persists a failed operation
and returns 503 `approved_context_unavailable`, without an external effect or
privacy spend. Explicit demo mode uses labelled simulation receipts.

## Request and durable state

`POST /v1/federation/rounds/:id/aggregate` requires `Idempotency-Key` in ordinary
execution: 1–128 ASCII letters, digits, `_`, `-` or `:`. Repeating the key resumes
the same operation. A different key conflicts while it is pending; after acceptance
the API returns the original receipt. The key is tenant-scoped and cannot identify
a second round in that tenant. Demo mode can derive a key from the round ID.

Migration 0006 adds tenant-owned operations, effect outbox rows, append-only stage
events and a separate append-only disclosure journal. Stages distinguish admission,
commitment preparation/execution, proving, verification, evaluation, publication,
recovery, acceptance and failure. Failed evidence is quarantined in its operation;
it never becomes an accepted proof artifact. GET round includes operation status
and history, under the existing tenant/role policy.

Each phase uses a short PostgreSQL transaction. Ordinary authorization reloads the
current membership for every transaction. Tenant advisory locks serialize writers;
operation revision and effect lease predicates additionally guard SQL updates.
External work runs **after** the intent commits, outside the transaction. A
completed effect is immutable and reused. A lease token rejects stale completion.

Retries use the same operation/effect key. An expired lease or thrown external call
means an uncertain outcome, not permission to execute again. Only the trusted
driver's `reconcile` can supply the retained provider outcome. Unknown remains 202
`recovering`, with no blind resend. Retry the same aggregate request to reconcile;
this slice does not add a scheduler or a privileged automatic recovery identity.

## Exposure is independent of acceptance

Proof preparation can upload artifacts or send inputs to a private worker.
Consequently, **before the first external prepare call**, one transaction marks
the reservation spent and commits an immutable `possible` disclosure event tied to
the prepare effect. A crash before dispatch can overestimate exposure; it cannot
erase a potentially completed external effect. The event binds the aggregate,
expected statement and context hashes; subsequent artifact references and digests
remain in the retained effect outputs. Publication has its own outbox effect.

Verification/evaluation rejection, lost upload/publication acknowledgements and
later policy revocation retain this charge. No automatic refund is provided.
Accepted state atomically commits the original receipt, proof artifact, aggregate
commitment, completed round and audit event. Deferred SQL checks require all four
completed effects, successful verification/evaluation/publication, the proof and
the charged disclosure record. Terminal receipts and disclosure/history rows
cannot be rewritten. Backup/restore includes pending and uncertain effects.

The charge is the existing reservation's conservative policy amount. It is **not**
a new measured DP accountant, a mechanism proof or permission to claim privacy.
Production needs Session 04's supported mechanism/accountant contract, including
what a retry/new release consumes. Accountant version, delta and reserved epsilon
are frozen in the operation input and checked again before later transitions.

## Trusted adapter boundary and remaining integration gates

`AcceptanceDriver` in `apps/api/src/acceptance.ts` is an internal server interface,
not a replacement for `gefi.contracts.v1`. No HTTP body can set its approval flags.
It resolves the approved expected statement, backend, key ID, policy and accountant;
prepare/verify/evaluate/publish outputs are strictly bounded and validated. Ordinary
execution rejects simulated preparation and deterministic-stub verification.
Membership, frozen participant keys, policy and ledger bindings are checked again
before publication and final acceptance. A context hash alone is not verification.

No production driver is wired. Before one may approve a context it must retrieve
and hash actual artifacts, invoke the genuine supported verifier with trusted key
material and complete authenticated contribution validation, supply actual required
evaluation evidence, and reconcile provider effects by durable identity. Native
`verify == true` alone is insufficient: #223 documents envelope/signature/lineage
cases with a valid numeric proof. Its session-local keys are not exported as a
production trust policy. Session 04 owns those services; none was changed here.

Session 02 owns #72/#73 manifest/result contracts. This coordinator uses the
already frozen round manifest and local phase records; it does not invent their
authoritative run/attempt hierarchy or certify evaluation quality. Integrate those
feature modules and the approved assurance policy before ordinary success.

Apply migrations in order with `pnpm db:migrate`; do not replace them with schema
push. This branch stacks on #66's 0005 schema. Existing completed legacy rounds
return their prior receipt, without inventing historical disclosure evidence.
