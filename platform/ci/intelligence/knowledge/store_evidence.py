"""Evidence for the admission ledger, read from the metadata and blob stores (#1625, handoff from #1620 to #1624).

`StoreEvidence` is the resolver that `admission.Ledger` calls for every reference, at review, admission and release.
It reads the store as it is now, so a right that is denied or an artifact that is withdrawn after a review stops the
next release. It never decides anything itself.

The identities come from the store, not from the submission: the claim's revision is the source revision of the batch
that wrote the claim, and the evidence's source revision is that of the batch that wrote the artifact.

Provenance that is in conflict is not verified evidence. The reference is unverified when the claim is contested or
retracted, when any artifact contradicts the claim, when this reference does not support it, or when another artifact
with different bytes was recorded for the same URL and revision and no person has decided between them.

A restored store has forgotten every decision made after its snapshot, so a right denied since then reads as granted.
`decision_heads` records the latest decision on each right. The operator keeps it outside the store, next to the
snapshot identity and the minimum revocation epoch. A store that lacks one of those decisions, or holds a different one
in its place, is refused with `rights_history_rollback` until the decisions are replayed.
"""
from __future__ import annotations

import hashlib
from typing import Mapping

from .. import canonical
from ..store.blobstore import BlobError, BlobStore, ManifestEntry
from ..store.metadata import ProjectStore
from .admission import REQUIRED_RIGHTS, Candidate, Evidence, Ledger, Policy, Refused

HEADS = "gefi.intel-knowledge.decision-heads.v1"


def _decision(row) -> str:
    """Who decided what, and why. The time is left out, because a replayed decision is recorded later."""
    seq, decision, basis, decided_by = row
    return canonical.digest({"seq": seq, "decision": decision, "basis": basis, "decided_by": decided_by})


def _history(store: ProjectStore, artifact_id: str) -> dict[str, list[tuple]]:
    rows = store.select("SELECT right_kind, seq, decision, basis, decided_by FROM rights_history"
                        " WHERE project_id = ? AND artifact_id = ? ORDER BY right_kind, seq", (artifact_id,))
    history: dict[str, list[tuple]] = {}
    for kind, *row in rows:
        history.setdefault(kind, []).append(tuple(row))
    return history


def decision_heads(store: ProjectStore) -> dict:
    """The latest decision on every right, and every withdrawn artifact, to keep outside the store."""
    artifacts = store.select("SELECT artifact_id, storage_state FROM artifacts WHERE project_id = ? ORDER BY artifact_id")
    return {"contract": HEADS, "project": store.project_id,
            "rights": {artifact_id: {kind: {"seq": rows[-1][0], "sha256": _decision(rows[-1])}
                                     for kind, rows in _history(store, artifact_id).items()}
                       for artifact_id, _ in artifacts},
            "withdrawn": [artifact_id for artifact_id, state in artifacts if state == "withdrawn"]}


class StoreEvidence:
    """Pass an instance as the ledger's `evidence`. `heads` is the last `decision_heads` the operator recorded."""

    def __init__(self, store: ProjectStore, blobs: BlobStore, *, heads: Mapping):
        if store.project_id != blobs.project_id:
            raise Refused("project_mismatch")
        if (not isinstance(heads, Mapping) or set(heads) != {"contract", "project", "rights", "withdrawn"}
                or heads["contract"] != HEADS or heads["project"] != store.project_id):
            raise Refused("decision_heads_invalid")
        self.store, self.blobs, self.heads = store, blobs, heads

    def _require_not_rolled_back(self, artifact_id, state, history):
        if artifact_id in self.heads["withdrawn"] and state != "withdrawn":
            raise Refused("rights_history_rollback")
        for kind, head in self.heads["rights"].get(artifact_id, {}).items():
            recorded = {row[0]: row for row in history.get(kind, ())}.get(head["seq"])
            if recorded is None or _decision(recorded) != head["sha256"]:
                raise Refused("rights_history_rollback")

    def _in_conflict(self, claim_id, artifact_id) -> bool:
        return bool(self.store.select(
            "SELECT 1 FROM evidence WHERE project_id = ? AND claim_id = ? AND stance = 'contradicts'", (claim_id,))
            or self.store.select(
                "SELECT 1 FROM dedup_candidates WHERE project_id = ? AND ? IN (left_id, right_id)"
                " AND reason = 'same_revision_conflict' AND status = 'pending'", (artifact_id,)))

    def __call__(self, project: str, evidence_id: str) -> Evidence | None:
        if project != self.store.project_id:
            return None
        rows = self.store.select(
            "SELECT e.claim_id, e.stance, c.statement, c.status, cb.source_revision, a.artifact_id, a.sha256, a.bytes,"
            " a.storage_state, ab.source_revision FROM evidence e"
            " JOIN claims c ON c.project_id = e.project_id AND c.claim_id = e.claim_id"
            " JOIN batches cb ON cb.project_id = c.project_id AND cb.batch_id = c.batch_id"
            " JOIN artifacts a ON a.project_id = e.project_id AND a.artifact_id = e.artifact_id"
            " JOIN batches ab ON ab.project_id = a.project_id AND ab.batch_id = a.batch_id"
            " WHERE e.project_id = ? AND e.evidence_id = ?", (evidence_id,))
        if not rows:
            return None
        claim_id, stance, statement, status, revision, artifact_id, digest, size, state, source_revision = rows[0]
        history = _history(self.store, artifact_id)
        self._require_not_rolled_back(artifact_id, state, history)
        if state != "approved" or stance != "supports" or status != "asserted" or self._in_conflict(claim_id, artifact_id):
            return None
        try:
            body = self.blobs.read(ManifestEntry(project, "approved", digest, size))
        except BlobError:
            return None
        decided = {kind: history[kind] for kind in sorted(REQUIRED_RIGHTS) if kind in history}
        return Evidence(project, claim_id, revision, hashlib.sha256(statement.encode("utf-8")).hexdigest(), source_revision, body,
                        True, frozenset(kind for kind, rows in decided.items() if rows[-1][1] == "granted"),
                        canonical.digest({"artifact_id": artifact_id, "sha256": digest,
                                          "rights": {kind: [_decision(row) for row in rows]
                                                     for kind, rows in decided.items()}}))


def releases_to_revoke(ledger: Ledger, released: tuple[Candidate, ...], policy: Policy, signer: str) -> dict[str, str]:
    """Released candidates that could not be released today, as `{candidate digest: reason}`.

    A right that is denied does not reach machines that already hold a generation. The revocation authority reads this
    list and decides what to publish. It is not published automatically: a revocation is permanent, and
    `evidence_unverified` can also mean that the blob store did not answer.
    """
    due = {}
    for candidate in released:
        try:
            ledger.attest((candidate,), policy, signer)
        except Refused as refusal:
            due[candidate.sha256] = str(refusal)
    return due
