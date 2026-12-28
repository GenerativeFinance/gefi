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

    def admit(self, candidate, policy=POLICY):
        self.ledger.submit(candidate, policy, PRODUCER)
        self.ledger.review(candidate, policy, REVIEWER)
        self.ledger.admit(candidate, policy, REVIEWER)

    def copies(self, *names):
        """Candidates with the same text under other ids, each with its own evidence."""
        made = {name: replace(self.candidate, id=name) for name in names}
        self.ledger.evidence = lambda project, id: self.evidence
        original = self.ledger._review_receipt

        def receipt(candidate, policy, reviewer):
            self.evidence = replace(self.evidence, claim_id=candidate.id, revision=candidate.revision,
                                    claim_sha256=candidate.content_sha256)
            return original(candidate, policy, reviewer)
        self.ledger._review_receipt = receipt
        return made.values()

    def test_revoked_text_stops_at_every_later_step(self):
        first, waiting, reviewed, late = self.copies("case-1", "case-2", "case-3", "case-4")
        self.admit(first)
        self.ledger.submit(waiting, POLICY, PRODUCER)
        self.ledger.submit(reviewed, POLICY, PRODUCER)
        self.ledger.review(reviewed, POLICY, REVIEWER)
        self.ledger.retire(first, POLICY, REVIEWER)
        for step in (lambda: self.ledger.submit(late, POLICY, PRODUCER), lambda: self.ledger.review(waiting, POLICY, REVIEWER),
                     lambda: self.ledger.admit(reviewed, POLICY, REVIEWER)):
            with self.assertRaisesRegex(Refused, "^content_revoked$"):
                step()

    def test_revoked_text_cannot_supersede(self):
        first, other = self.copies("case-1", "case-2")
        old = replace(other, revision="d" * 40, content_sha256="e" * 64)
        self.admit(first)
        self.admit(old)
        self.admit(other)
        self.ledger.retire(first, POLICY, REVIEWER)
        with self.assertRaisesRegex(Refused, "^content_revoked$"):
            self.ledger.retire(old, POLICY, REVIEWER, successor=other)

    def test_a_producer_cannot_retire_or_supersede_under_another_letter_case(self):
        (candidate,) = self.copies("case-1")
        self.admit(candidate)
        switched = replace(POLICY, producers=frozenset({"other-producer"}), reviewers=frozenset({PRODUCER.title()}))
        with self.assertRaisesRegex(Refused, "^transition_refused$"):
            self.ledger.retire(candidate, switched, PRODUCER.title())
        old = replace(candidate, revision="d" * 40, content_sha256="e" * 64)
        theirs = replace(POLICY, producers=frozenset({"other-producer"}))
        self.ledger.submit(old, theirs, "other-producer")
        self.ledger.review(old, theirs, REVIEWER)
        self.ledger.admit(old, theirs, REVIEWER)
        with self.assertRaisesRegex(Refused, "^reviewer_is_producer$"):
            self.ledger.retire(old, switched, PRODUCER.title(), successor=candidate)

    def test_one_person_cannot_hold_two_roles_by_changing_letter_case(self):
        with self.assertRaisesRegex(Refused, "^roles_overlap$"):
            replace(POLICY, reviewers=frozenset({PRODUCER.upper()}))
        self.ledger.submit(self.candidate, POLICY, PRODUCER)
        switched = replace(POLICY, producers=frozenset(), reviewers=frozenset({PRODUCER.title()}))
        with self.assertRaisesRegex(Refused, "^reviewer_is_producer$"):
            self.ledger.review(self.candidate, switched, PRODUCER.title())

    def test_anyone_who_once_produced_or_reviewed_cannot_sign(self):
        self.admit(self.candidate)
        second = "fixture-second-reviewer"
        for former, role in ((REVIEWER, "reviewers"), (PRODUCER, "producers")):
            changed = {"reviewers": frozenset({second}), "signers": frozenset({former.upper()})}
            if role == "producers":
                changed["producers"] = frozenset()
            policy = replace(POLICY, version=f"fixture-{role}", **changed)
            self.ledger.review(self.candidate, policy, second)
            self.ledger.admit(self.candidate, policy, second)
            with self.subTest(role), self.assertRaisesRegex(Refused, "^not_releasable$"):
                self.ledger.attest((self.candidate,), policy, former.upper())

    def test_revoked_content_does_not_return_under_another_revision_or_id(self):
        other, evidence = fixture("f" * 40)
        self.admit(self.candidate)
        first, self.evidence = self.evidence, evidence
        self.admit(other)  # the same text, admitted at a second revision before the revocation
        self.evidence = first
        self.ledger.retire(self.candidate, POLICY, REVIEWER)
        self.evidence = evidence
        with self.assertRaisesRegex(Refused, "^content_revoked$"):
            self.ledger.attest((other,), POLICY, SIGNER)
        for again in (replace(self.candidate, revision="d" * 40), replace(self.candidate, id="case-2")):
            with self.assertRaisesRegex(Refused, "^content_revoked$"):
                self.ledger.submit(again, POLICY, PRODUCER)
        for sql in ("DELETE FROM knowledge_revoked_content", "UPDATE knowledge_revoked_content SET project = 'x'"):
            with self.assertRaises(sqlite3.IntegrityError):
                self.ledger.db.execute(sql)

    def test_a_state_row_that_disagrees_with_the_event_log_is_refused(self):
        self.ledger.submit(self.candidate, POLICY, PRODUCER)
        self.ledger.review(self.candidate, POLICY, REVIEWER)
        self.ledger.db.execute("UPDATE knowledge_candidates SET state = 'admitted'")
        with self.assertRaisesRegex(Refused, "^ledger_state_mismatch$"):
            self.ledger.attest((self.candidate,), POLICY, SIGNER)
        self.ledger.db.execute("UPDATE knowledge_candidates SET state = 'reviewed', producer = 'someone-else'")
        with self.assertRaisesRegex(Refused, "^ledger_state_mismatch$"):
            self.ledger.admit(self.candidate, POLICY, REVIEWER)

    def test_a_candidate_of_another_project_is_refused(self):
        with self.assertRaisesRegex(Refused, "^project_mismatch$"):
            self.ledger.submit(replace(self.candidate, project="another-project"), POLICY, PRODUCER)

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
