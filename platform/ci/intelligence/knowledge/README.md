# Independent knowledge admission (GEFI-INT-05)

The SQLite admission ledger models candidate, reviewed, admitted, superseded and revoked states.
Submitting binds the project, exact claim revision, content digest, and immutable evidence references.
Review reads each observation through a trusted evidence resolver, compares its source revision and bytes,
and checks separate storage, indexing and retrieval rights. The review digest binds the policy and each
rights-decision receipt. Admission and release preflight repeat the same checks.

The caller supplies the authenticated principal and the current project policy. Producer, reviewer and
signer identities are disjoint within a policy. The ledger also checks the submitted and reviewed actors
when roles are reassigned. A reviewer can record an admission or retire the exact revision. Supersession
requires a separately admitted revision of the same claim. A signer can read release receipts and has no
admission authority. The local transition history is append-only.

A review goes stale when the policy, the evidence rights or the reviewer's role changes. A stale record cannot be
admitted or released. Any current reviewer other than its producer can renew the review, which returns the record to
`reviewed`; it must then be admitted again. A review that still holds cannot be repeated, and superseded or revoked
records cannot be renewed. A successor needs a current review and cannot be put in place by its own producer.

The evidence resolver is the handoff from the provenance and rights store (#1620–#1624). Its observations
must come from reviewed evidence and a current rights view. A caller must provide consistent policy and
rights snapshots for one transaction. The ledger consumes no asserted rights or approval from a candidate.
This library does not read credentials, deploy the local specialist, or establish a person's authority.

Run with `PYTHONPATH=platform/ci python3 -m unittest discover -s platform/ci/tests -p 'test_intelligence_knowledge*.py'`.
Tests use only synthetic principals, evidence and rights receipts.
