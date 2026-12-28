# Independent knowledge admission (GEFI-INT-05)

The SQLite admission ledger models candidate, reviewed, admitted, superseded and revoked states.
Submitting binds the project, exact claim revision, content digest, and immutable evidence references.
Review reads each observation through a trusted evidence resolver, compares its source revision and bytes,
and checks separate storage, indexing and retrieval rights. The review digest binds the policy and each
rights-decision receipt. Admission and release preflight repeat the same checks.

The caller supplies the authenticated principal and the current project policy. Producer, reviewer and
signer identities are disjoint within a policy. The ledger also checks the submitted and reviewed actors
when roles are reassigned. Names that differ only in letter case are one person. Someone who ever submitted or
reviewed a revision cannot sign it, under any later policy. A reviewer can record an admission or retire the exact revision. Supersession
requires a separately admitted revision of the same claim. A signer can read release receipts and has no
admission authority. The local transition history is append-only, and every operation checks the current state row
against it (`ledger_state_mismatch`).

Revocation covers the text, not only the revision. The same content cannot be submitted, reviewed, admitted or
released again under another revision or id (`content_revoked`). A correction needs new text.

A review goes stale when the policy, the evidence rights or the reviewer's role changes. A stale record cannot be
admitted or released. Any current reviewer other than its producer can renew the review, which returns the record to
`reviewed`; it must then be admitted again. A review that still holds cannot be repeated, and superseded or revoked
records cannot be renewed. A successor needs a current review and cannot be put in place by its own producer.

The evidence resolver is the handoff from the provenance and rights store (#1620–#1624). `store_evidence.StoreEvidence`
reads the current store: commits come from the batches that wrote the claim and the artifact, bytes are hashed again, and
the rights receipt covers the whole decision history of the required rights. Contested, contradicted or non-supporting
evidence is unverified, and so is one of two different artifacts recorded for the same URL and revision until a person
decides. Its observations must come from reviewed evidence and a current rights view. A caller must provide consistent policy and
rights snapshots for one transaction. The ledger consumes no asserted rights or approval from a candidate.
This library does not read credentials, deploy the local specialist, or establish a person's authority.

Run with `PYTHONPATH=platform/ci python3 -m unittest discover -s platform/ci/tests -p 'test_intelligence_knowledge*.py'`.
Tests use only synthetic principals, evidence and rights receipts.

## After a restore

A restored copy has forgotten what was decided after its snapshot. These values, kept outside the files they protect, stop
it from bringing revoked knowledge back:

| Value | Recorded with | Refusal |
| --- | --- | --- |
| Latest decision on every right, withdrawn artifacts | `store_evidence.decision_heads(store)` | `rights_history_rollback` |
| Which bytes have which id, conflicting sources, contradicted claims | the same | `decision_history_rollback` |
| Last admission event and the digest of all events | `Ledger.head()`, passed as `minimum_head` | `ledger_rollback` |
| Minimum revocation epoch | the revocation authority | `revocation_rollback` |

Record them after each decision. Without `minimum_head` the ledger cannot tell an old copy from the current one, and
an old copy would admit revoked text again under a new id. The revocation feed does not catch that, because it names
candidates and not their text.

`store_evidence.releases_to_revoke` lists released candidates that could not be released today, with the reason. The
revocation authority decides what to publish.

## Signed generations and local synchronization

The generation document binds the project, policy, signer key, nonce, generation number, revocation
epoch, and every reviewed claim and content digest. A separate signing service receives the exact
canonical bytes. The reference verifier uses OpenSSL Ed25519 with public keys pinned by the caller.
It verifies the signature, exact member set, bytes, and project scope before activation. Members are
bounded UTF-8 evidence and have no extraction paths.

An independent revocation authority publishes signed cumulative generations and candidate digests.
Revocation keys and identities are separate from the producer, reviewer and release signer.
Each feed has a lifetime of at most five minutes. Renewal advances the epoch. Local state refuses
older epochs, conflicting documents at one epoch and updates that drop a prior revocation.
The operator supplies a trusted minimum epoch when opening the store, including after restoring
a backup. Consumers must refresh from the authority and supply a trusted clock.

After a policy or revocation-key change, open the store with the new trust and pass the old one as `previous_trust`.
The next feed must be signed under the new trust, advance the epoch and repeat every earlier revocation. The old trust
only checks the feed already stored. A generation signed under an old policy stays unreadable, so a policy change also
needs a new generation. Without `previous_trust` the refresh is refused. Do not delete the database to get past that:
it holds the replay and revocation history.

A feed is cumulative and limited to 256 KiB, which is about 3,900 revoked candidate digests. A larger feed is refused, and
context stops when the stored one expires. The authority must plan for that limit; no compaction is defined yet.

The local SQLite transaction commits the package, active pointer, previous pointer, replay nonce
and generation high-water mark together. An explicit rollback rechecks the prior package against
the current feed and preserves the high-water mark. Every context read verifies the stored signature,
content digests and fresh revocations. Missing or expired state returns no context. No network,
inference, key provisioning or production bindings are included.

Consumers must treat returned evidence text as quoted data. A successful context read does not confer
instruction authority. The caller owns the specialist route and must enforce that handling at the
last use boundary. A locally valid feed cannot report an event the authority has yet to publish.

## CI24 local qualification

`python3 -m intelligence.knowledge.ci24 --source-sha REVISION`, with `PYTHONPATH=platform/ci`,
runs the fixed twelve-control fixture matrix from a clean checkout. Cleanliness is checked with a new Git index, so an
edit hidden with `assume-unchanged` or `skip-worktree` is refused, as is an ignored module beside the sources. Each control has a separate
positive and negative fixture and a canonical receipt bound to the checked-out commit. Missing,
skipped or failing fixtures block the result. The runner keeps counts and test identities, with no raw
fixture logs. Its patch fixtures compare an observed Git patch and exact before/after revisions with
an independently declared expected patch. They never apply a proposal.

The Required workflow admits only the existing normalized report artifact names. `intelligence/isolation.py` checks
every download step of that job, and its tests fail if a wildcard or an intelligence sidecar is added. Intelligence
sidecars remain informational, with their existing names. Assertion comparison refuses a repeated
observed identity before an outcome can replace one already counted.

The local receipt records `independent_review: pending`. It measures synthetic controls on the
recorded revision. It conveys no knowledge approval, live collector qualification, or deployment authority.

## Status of each item

`status.report` lists every register row, artifact and submitted revision with seven separate facts: discovered, reviewed,
rights-verified, tested, admitted, withdrawn and revoked. None is derived from another, so a disagreement stays visible, such
as an admitted revision whose rights were denied later. A row of the Master Register is only ever `discovered`. `null` means
that a fact does not apply or could not be established.

`status.record_test` appends a test result for one exact revision, with the digest of the result file. The recorder must be a
reviewer who did not produce it. **Test results do not gate admission.** Making them a condition is an owner decision. The test
records are in the ledger file, but no recorded head covers them, so a restored copy can lack recent results.

## Foundation receipt (INT-01 to INT-05)

`foundation.py` runs every test module behind issues #1605 to #1629 once, at one exact commit, and writes one receipt. For
seven threats it also names the cases that must work and the cases that must be refused: unauthorized access, bad signatures,
malformed artifacts, poisoned metadata, duplicate delivery, revoked material and a compromised collector. A skipped, missing
or renamed test blocks. From a clean checkout, with Node 22.18 or later and OpenSSL:

```bash
PYTHONPATH=platform/ci python3 -m intelligence.knowledge.foundation --source-sha "$(git rev-parse HEAD)"
```

The same commit and tools give the same receipt. Each issue lists what no test here can show, under `open`. The receipt is the
author's evidence, `independent_review` always reads `pending`, and it closes no issue.
