"""Project-scoped admission ledger. Transport authentication and rights resolution are caller-owned."""

import hashlib
import re
import sqlite3
from contextlib import contextmanager
from dataclasses import asdict, dataclass
from typing import Callable

from .. import canonical

ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,95}")
REVISION = re.compile(r"[0-9a-f]{40}")
HEX = canonical.SHA256
REQUIRED_RIGHTS = frozenset({"storage", "index", "rag"})
MAX_EVIDENCE_BYTES = 4 * 1024 * 1024


def same_actor(first, second):
    """GitHub logins and email addresses ignore case, so `alice` and `Alice` are one person."""
    return isinstance(first, str) and isinstance(second, str) and first.casefold() == second.casefold()


class Refused(ValueError):
    """Stable refusal code without submitted content."""


def matches(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None


@dataclass(frozen=True)
class Policy:
    project: str
    version: str
    producers: frozenset[str]
    reviewers: frozenset[str]
    signers: frozenset[str]

    def __post_init__(self):
        roles = (self.producers, self.reviewers, self.signers)
        if not matches(ID, self.project) or not matches(ID, self.version):
            raise Refused("policy_invalid")
        if any(not isinstance(role, frozenset) or not all(matches(ID, actor) for actor in role) for role in roles):
            raise Refused("policy_invalid")
        if len({actor.casefold() for role in roles for actor in role}) != sum(map(len, roles)):
            raise Refused("roles_overlap")

    @property
    def sha256(self):
        return canonical.digest({"project": self.project, "version": self.version, "producers": sorted(self.producers),
                                 "reviewers": sorted(self.reviewers), "signers": sorted(self.signers)})

    def require(self, role: str, actor: str):
        if not matches(ID, actor) or actor not in getattr(self, role):
            raise Refused("role_not_authorized")


@dataclass(frozen=True)
class EvidenceRef:
    id: str
    source_revision: str
    sha256: str


@dataclass(frozen=True)
class Evidence:
    """Observation from a trusted store adapter, never from the submission body."""
    project: str
    claim_id: str
    revision: str
    claim_sha256: str
    source_revision: str
    body: bytes
    verified: bool
    rights: frozenset[str]
    rights_receipt_sha256: str


@dataclass(frozen=True)
class Candidate:
    project: str
    id: str
    revision: str
    content_sha256: str
    evidence: tuple[EvidenceRef, ...]

    def __post_init__(self):
        if (not matches(ID, self.project) or not matches(ID, self.id) or not matches(REVISION, self.revision)
                or not matches(HEX, self.content_sha256)):
            raise Refused("candidate_invalid")
        if (not isinstance(self.evidence, tuple) or not 1 <= len(self.evidence) <= 32
                or not all(isinstance(ref, EvidenceRef) and matches(ID, ref.id)
                           and matches(REVISION, ref.source_revision) and matches(HEX, ref.sha256) for ref in self.evidence)
                or len({ref.id for ref in self.evidence}) != len(self.evidence)):
            raise Refused("evidence_refs_invalid")

    def document(self):
        return {"project": self.project, "id": self.id, "revision": self.revision, "content_sha256": self.content_sha256,
                "evidence": [asdict(ref) for ref in sorted(self.evidence, key=lambda ref: ref.id)]}

    @property
    def sha256(self):
        return canonical.digest(self.document())


class Ledger:
    """SQLite reference. One connection per worker; a trusted principal is required at every transition."""

    def __init__(self, database: str, evidence: Callable[[str, str], Evidence | None], *,
                 minimum_head: tuple[int, str] | None = None):
        """`minimum_head` is the last `head()` recorded outside this file. A copy restored from before it has forgotten
        later revocations and would admit revoked text again, so it is refused (`ledger_rollback`)."""
        self.db = sqlite3.connect(database, isolation_level=None)
        self.evidence = evidence
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS knowledge_candidates (
              project TEXT, id TEXT, revision TEXT, candidate_sha256 TEXT NOT NULL, producer TEXT NOT NULL,
              state TEXT NOT NULL, reviewer TEXT, review_sha256 TEXT, PRIMARY KEY (project, id, revision)
            ) STRICT;
            CREATE TABLE IF NOT EXISTS knowledge_events (
              sequence INTEGER PRIMARY KEY, project TEXT NOT NULL, id TEXT NOT NULL, revision TEXT NOT NULL,
              candidate_sha256 TEXT NOT NULL, state TEXT NOT NULL, actor TEXT NOT NULL, review_sha256 TEXT
            ) STRICT;
            CREATE TABLE IF NOT EXISTS knowledge_revoked_content (
              project TEXT NOT NULL, content_sha256 TEXT NOT NULL, PRIMARY KEY (project, content_sha256)
            ) STRICT;
            CREATE TRIGGER IF NOT EXISTS knowledge_revoked_content_no_update BEFORE UPDATE ON knowledge_revoked_content
              BEGIN SELECT RAISE(ABORT, 'immutable knowledge revocation'); END;
            CREATE TRIGGER IF NOT EXISTS knowledge_revoked_content_no_delete BEFORE DELETE ON knowledge_revoked_content
              BEGIN SELECT RAISE(ABORT, 'immutable knowledge revocation'); END;
            CREATE TRIGGER IF NOT EXISTS knowledge_events_no_update BEFORE UPDATE ON knowledge_events
              BEGIN SELECT RAISE(ABORT, 'immutable knowledge event'); END;
            CREATE TRIGGER IF NOT EXISTS knowledge_events_no_delete BEFORE DELETE ON knowledge_events
              BEGIN SELECT RAISE(ABORT, 'immutable knowledge event'); END;
            -- INSERT OR REPLACE deletes the old row without firing the delete trigger.
            CREATE TRIGGER IF NOT EXISTS knowledge_events_no_replace BEFORE INSERT ON knowledge_events
              WHEN EXISTS (SELECT 1 FROM knowledge_events WHERE sequence = NEW.sequence)
              BEGIN SELECT RAISE(ABORT, 'immutable knowledge event'); END;
        """)
        if minimum_head is not None and self._head_at(minimum_head[0]) != tuple(minimum_head):
            self.db.close()
            raise Refused("ledger_rollback")

    def _head_at(self, sequence) -> tuple[int, str]:
        rows = self.db.execute("SELECT sequence, project, id, revision, candidate_sha256, state, actor, review_sha256"
                               " FROM knowledge_events WHERE sequence <= ? ORDER BY sequence", (sequence,)).fetchall()
        return rows[-1][0] if rows else 0, canonical.digest([list(row) for row in rows])

    def head(self) -> tuple[int, str]:
        """The last event and the digest of every event up to it, to keep outside this file."""
        return self._head_at(2**63 - 1)

    def close(self):
        self.db.close()

    @contextmanager
    def _transaction(self):
        self.db.execute("BEGIN IMMEDIATE")
        try:
            yield
            self.db.execute("COMMIT")
        except BaseException:
            self.db.execute("ROLLBACK")
            raise

    @staticmethod
    def _identity(candidate, policy):
        if candidate.project != policy.project:
            raise Refused("project_mismatch")
        return candidate.project, candidate.id, candidate.revision

    def _record(self, candidate, policy):
        identity = self._identity(candidate, policy)
        row = self.db.execute(
            "SELECT candidate_sha256, producer, state, reviewer, review_sha256 FROM knowledge_candidates"
            " WHERE project = ? AND id = ? AND revision = ?", identity).fetchone()
        if row is None:
            raise Refused("candidate_missing")
        if row[0] != candidate.sha256:
            raise Refused("candidate_changed")
        # The row is a mutable summary of the append-only events. When they disagree, the row was edited.
        events = self.db.execute(
            "SELECT candidate_sha256, state, actor, review_sha256 FROM knowledge_events"
            " WHERE project = ? AND id = ? AND revision = ? ORDER BY sequence", identity).fetchall()
        reviews = [actor for _, state, actor, _ in events if state == "reviewed"]
        if (not events or any(event[0] != row[0] for event in events) or events[0][1:3] != ("candidate", row[1])
                or (events[-1][1], events[-1][3]) != (row[2], row[4]) or row[3] != (reviews[-1] if reviews else None)):
            raise Refused("ledger_state_mismatch")
        return row[1:]

    def _require_content_not_revoked(self, candidate):
        """Revoked text stays revoked under a new revision or id. A correction needs new text."""
        if self.db.execute("SELECT 1 FROM knowledge_revoked_content WHERE project = ? AND content_sha256 = ?",
                           (candidate.project, candidate.content_sha256)).fetchone():
            raise Refused("content_revoked")

    def _event(self, candidate, state, actor, review=None):
        self.db.execute("INSERT INTO knowledge_events (project, id, revision, candidate_sha256, state, actor, review_sha256)"
                        " VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (candidate.project, candidate.id, candidate.revision, candidate.sha256, state, actor, review))

    def submit(self, candidate: Candidate, policy: Policy, actor: str):
        identity = self._identity(candidate, policy)
        policy.require("producers", actor)
        with self._transaction():
            changed = self.db.execute(
                "INSERT INTO knowledge_candidates (project, id, revision, candidate_sha256, producer, state)"
                " VALUES (?, ?, ?, ?, ?, 'candidate') ON CONFLICT DO NOTHING",
                (*identity, candidate.sha256, actor)).rowcount
            if not changed:
                raise Refused("candidate_exists")
            self._require_content_not_revoked(candidate)
            self._event(candidate, "candidate", actor)

    def _review_receipt(self, candidate, policy, reviewer):
        observations = []
        for ref in sorted(candidate.evidence, key=lambda ref: ref.id):
            proof = self.evidence(candidate.project, ref.id)
            if (not isinstance(proof, Evidence) or proof.verified is not True or not isinstance(proof.body, bytes)
                    or not 1 <= len(proof.body) <= MAX_EVIDENCE_BYTES):
                raise Refused("evidence_unverified")
            if ((proof.project, proof.claim_id, proof.revision, proof.claim_sha256, proof.source_revision)
                    != (candidate.project, candidate.id, candidate.revision, candidate.content_sha256, ref.source_revision)
                    or hashlib.sha256(proof.body).hexdigest() != ref.sha256):
                raise Refused("evidence_binding_mismatch")
            if (not isinstance(proof.rights, frozenset) or not REQUIRED_RIGHTS <= proof.rights
                    or not matches(HEX, proof.rights_receipt_sha256)):
                raise Refused("rights_unverified")
            observations.append({"id": ref.id, "rights_receipt_sha256": proof.rights_receipt_sha256})
        return canonical.digest({"candidate_sha256": candidate.sha256, "policy_sha256": policy.sha256,
                                 "reviewer": reviewer, "observations": observations})

    def _current(self, candidate, policy, reviewer, review):
        """Whether a recorded review still holds. The receipt binds the policy, so it also covers the reviewer's role.

        Evidence or rights that no longer verify raise instead.
        """
        return self._review_receipt(candidate, policy, reviewer) == review

    def _change(self, candidate, state, actor, reviewer, review):
        self.db.execute("UPDATE knowledge_candidates SET state = ?, reviewer = ?, review_sha256 = ?"
                        " WHERE project = ? AND id = ? AND revision = ?",
                        (state, reviewer, review, candidate.project, candidate.id, candidate.revision))
        self._event(candidate, state, actor, review)

    def review(self, candidate: Candidate, policy: Policy, actor: str):
        """Review a candidate, or renew a stale review. A renewed record is only `reviewed` and must be admitted again."""
        policy.require("reviewers", actor)
        with self._transaction():
            producer, state, reviewer, recorded = self._record(candidate, policy)
            if state != "candidate" and (state not in ("reviewed", "admitted")
                                         or self._current(candidate, policy, reviewer, recorded)):
                raise Refused("transition_refused")
            if same_actor(producer, actor):
                raise Refused("reviewer_is_producer")
            self._require_content_not_revoked(candidate)
            review = self._review_receipt(candidate, policy, actor)
            self._change(candidate, "reviewed", actor, actor, review)
            return review

    def admit(self, candidate: Candidate, policy: Policy, actor: str):
        policy.require("reviewers", actor)
        with self._transaction():
            producer, state, reviewer, review = self._record(candidate, policy)
            if state != "reviewed":
                raise Refused("transition_refused")
            self._require_content_not_revoked(candidate)
            if reviewer != actor or same_actor(producer, actor) or self._review_receipt(candidate, policy, actor) != review:
                raise Refused("review_stale")
            self._change(candidate, "admitted", actor, reviewer, review)

    def retire(self, candidate: Candidate, policy: Policy, actor: str, *, successor: Candidate | None = None):
        policy.require("reviewers", actor)
        with self._transaction():
            producer, state, reviewer, review = self._record(candidate, policy)
            if same_actor(producer, actor) or state not in ("admitted", "reviewed", "superseded"):
                raise Refused("transition_refused")
            if successor is None:
                self.db.execute("INSERT INTO knowledge_revoked_content VALUES (?, ?) ON CONFLICT DO NOTHING",
                                (candidate.project, candidate.content_sha256))
                self._change(candidate, "revoked", actor, reviewer, review)
                return
            if state != "admitted" or successor.id != candidate.id or successor.revision == candidate.revision:
                raise Refused("successor_invalid")
            author, successor_state, *recorded = self._record(successor, policy)
            if successor_state != "admitted":
                raise Refused("successor_invalid")
            self._require_content_not_revoked(successor)
            if same_actor(author, actor):
                raise Refused("reviewer_is_producer")
            if not self._current(successor, policy, *recorded):
                raise Refused("review_stale")
            self._change(candidate, "superseded", actor, reviewer, review)

    def attest(self, candidates: tuple[Candidate, ...], policy: Policy, signer: str) -> list[dict]:
        """Generate release input. A signer never produced or reviewed an included candidate, under any policy version."""
        policy.require("signers", signer)
        with self._transaction():
            bindings = []
            for candidate in candidates:
                producer, state, reviewer, review = self._record(candidate, policy)
                involved = [row[0] for row in self.db.execute(
                    "SELECT actor FROM knowledge_events WHERE project = ? AND id = ? AND revision = ?",
                    self._identity(candidate, policy))]
                if state != "admitted" or any(same_actor(signer, actor) for actor in involved):
                    raise Refused("not_releasable")
                self._require_content_not_revoked(candidate)
                policy.require("reviewers", reviewer)
                if self._review_receipt(candidate, policy, reviewer) != review:
                    raise Refused("review_stale")
                bindings.append({"candidate": candidate.document(), "candidate_sha256": candidate.sha256,
                                 "producer": producer, "reviewer": reviewer, "review_sha256": review})
            return bindings
