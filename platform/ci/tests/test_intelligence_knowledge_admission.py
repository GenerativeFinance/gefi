"""Synthetic admission decisions. These identifiers confer no real rights or approvals."""

import hashlib
import sqlite3
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path

from intelligence.knowledge.admission import Candidate, Evidence, EvidenceRef, Ledger, Policy, Refused

PROJECT = "synthetic"
REVISION = "a" * 40
SOURCE = "b" * 40
PAYLOAD = b"Claim under a synthetic research fixture."
PROOF = b"Reviewed observations in the synthetic fixture."
PRODUCER, REVIEWER, SIGNER = "fixture-producer", "fixture-reviewer", "fixture-signer"
POLICY = Policy(PROJECT, "fixture-v1", frozenset({PRODUCER}), frozenset({REVIEWER}), frozenset({SIGNER}))


def hash_bytes(value):
    return hashlib.sha256(value).hexdigest()


def fixture(revision=REVISION):
    candidate = Candidate(PROJECT, "case-1", revision, hash_bytes(PAYLOAD),
                          (EvidenceRef("proof-1", SOURCE, hash_bytes(PROOF)),))
    evidence = Evidence(PROJECT, candidate.id, revision, candidate.content_sha256, SOURCE, PROOF, True,
                        frozenset({"storage", "index", "rag"}), "c" * 64)
    return candidate, evidence


class Admission(unittest.TestCase):
    def setUp(self):
        self.candidate, self.evidence = fixture()
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.database = str(Path(self.directory.name) / "fixture.sqlite")
        self.ledger = Ledger(self.database, lambda project, id: self.evidence)
        self.addCleanup(self.ledger.close)

    def test_exact_evidence_and_review_gate_release(self):
        self.ledger.submit(self.candidate, POLICY, PRODUCER)
        for state in ("candidate", "reviewed"):
            with self.subTest(state=state), self.assertRaisesRegex(Refused, "^not_releasable$"):
                self.ledger.attest((self.candidate,), POLICY, SIGNER)
            if state == "candidate":
                review = self.ledger.review(self.candidate, POLICY, REVIEWER)
        self.ledger.admit(self.candidate, POLICY, REVIEWER)
        self.assertEqual(self.ledger.attest((self.candidate,), POLICY, SIGNER), [{
            "candidate": self.candidate.document(), "candidate_sha256": self.candidate.sha256,
            "producer": PRODUCER, "reviewer": REVIEWER, "review_sha256": review,
        }])
        self.assertEqual(self.ledger.db.execute("SELECT state FROM knowledge_events ORDER BY sequence").fetchall(),
                         [("candidate",), ("reviewed",), ("admitted",)])

    def test_producer_cannot_review_even_after_role_reassignment(self):
        with self.assertRaisesRegex(Refused, "^roles_overlap$"):
            replace(POLICY, reviewers=frozenset({PRODUCER}))
        self.ledger.submit(self.candidate, POLICY, PRODUCER)
        switched = replace(POLICY, producers=frozenset(), reviewers=frozenset({PRODUCER}))
        with self.assertRaisesRegex(Refused, "^reviewer_is_producer$"):
            self.ledger.review(self.candidate, switched, PRODUCER)

    def test_missing_fabricated_and_unlicensed_evidence_are_refused(self):
        self.ledger.submit(self.candidate, POLICY, PRODUCER)
        original = self.evidence
        cases = ((None, "evidence_unverified"), (replace(original, verified=False), "evidence_unverified"),
                 (replace(original, body=b"changed"), "evidence_binding_mismatch"),
                 (replace(original, project="another-project"), "evidence_binding_mismatch"),
                 (replace(original, rights=frozenset({"storage", "index"})), "rights_unverified"))
        for proof, code in cases:
            with self.subTest(code=code), self.assertRaisesRegex(Refused, f"^{code}$"):
                self.evidence = proof
                self.ledger.review(self.candidate, POLICY, REVIEWER)
        self.assertEqual(self.ledger.db.execute("SELECT count(*) FROM knowledge_events").fetchone(), (1,))

    def test_stale_review_cannot_admit_changed_policy_candidate_or_rights(self):
        self.ledger.submit(self.candidate, POLICY, PRODUCER)
        with self.assertRaisesRegex(Refused, "^transition_refused$"):
            self.ledger.admit(self.candidate, POLICY, REVIEWER)
        self.ledger.review(self.candidate, POLICY, REVIEWER)
        cases = (
            (replace(self.candidate, content_sha256="0" * 64), POLICY, "candidate_changed"),
            (self.candidate, replace(POLICY, version="fixture-v2"), "review_stale"),
            (self.candidate, replace(POLICY, reviewers=frozenset()), "role_not_authorized"),
        )
        for candidate, policy, code in cases:
            with self.subTest(code=code), self.assertRaisesRegex(Refused, f"^{code}$"):
                self.ledger.admit(candidate, policy, REVIEWER)
        self.evidence = replace(self.evidence, rights_receipt_sha256="d" * 64)
        with self.assertRaisesRegex(Refused, "^review_stale$"):
            self.ledger.admit(self.candidate, POLICY, REVIEWER)

    def test_superseding_and_revocation_never_reactivate_an_old_candidate(self):
        self.ledger.submit(self.candidate, POLICY, PRODUCER)
        self.ledger.review(self.candidate, POLICY, REVIEWER)
        self.ledger.admit(self.candidate, POLICY, REVIEWER)
        replacement, self.evidence = fixture("d" * 40)
        self.ledger.submit(replacement, POLICY, PRODUCER)
        with self.assertRaisesRegex(Refused, "^successor_invalid$"):
            self.ledger.retire(self.candidate, POLICY, REVIEWER, successor=replacement)
        self.ledger.review(replacement, POLICY, REVIEWER)
        self.ledger.admit(replacement, POLICY, REVIEWER)
        self.ledger.retire(self.candidate, POLICY, REVIEWER, successor=replacement)
        self.ledger.retire(replacement, POLICY, REVIEWER)
        replay = Ledger(self.database, lambda project, id: self.evidence)
        self.addCleanup(replay.close)
        for item in (self.candidate, replacement):
            with self.assertRaisesRegex(Refused, "^not_releasable$"):
                replay.attest((item,), POLICY, SIGNER)
            with self.assertRaisesRegex(Refused, "^transition_refused$"):
                replay.review(item, POLICY, REVIEWER)
        with self.assertRaises(sqlite3.IntegrityError):
            replay.db.execute("DELETE FROM knowledge_events")

    def test_revoked_right_or_role_prevents_signer_preflight(self):
        self.ledger.submit(self.candidate, POLICY, PRODUCER)
        self.ledger.review(self.candidate, POLICY, REVIEWER)
        self.ledger.admit(self.candidate, POLICY, REVIEWER)
        with self.assertRaisesRegex(Refused, "^role_not_authorized$"):
            self.ledger.attest((self.candidate,), replace(POLICY, signers=frozenset()), SIGNER)
        self.evidence = replace(self.evidence, rights=frozenset({"storage"}))
        with self.assertRaisesRegex(Refused, "^rights_unverified$"):
            self.ledger.attest((self.candidate,), POLICY, SIGNER)
