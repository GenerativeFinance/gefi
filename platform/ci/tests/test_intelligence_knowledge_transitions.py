"""Independent transition table for the knowledge ledger (#1625, #1626). The outcomes below are declared, not derived."""

import hashlib
import sqlite3
import unittest
from dataclasses import replace

from intelligence.knowledge.admission import Candidate, Evidence, EvidenceRef, Ledger, Policy, Refused

ALICE, BOB, CAROL, SIGNER = "alice-producer", "bob-reviewer", "carol-reviewer", "sam-signer"
POLICY = Policy("synthetic", "v1", frozenset({ALICE}), frozenset({BOB, CAROL}), frozenset({SIGNER}))
CHANGED = replace(POLICY, version="v2")
PROOF = b"synthetic proof"
OLD, NEW = "a" * 40, "b" * 40


def digest(data):
    return hashlib.sha256(data).hexdigest()


def claim(revision=OLD):
    return Candidate("synthetic", "claim", revision, digest(revision.encode()), (EvidenceRef(f"proof-{revision[0]}", "c" * 40, digest(PROOF)),))


# Every state by every operation. A string is the refusal code; a tuple is the state that follows.
TABLE = {
    #              submit              review                 admit                  revoke                 supersede              attest
    "absent":     (("candidate",),     "candidate_missing",   "candidate_missing",   "candidate_missing",   "candidate_missing",   "candidate_missing"),
    "candidate":  ("candidate_exists", ("reviewed",),         "transition_refused",  "transition_refused",  "transition_refused",  "not_releasable"),
    "reviewed":   ("candidate_exists", "transition_refused",  ("admitted",),         ("revoked",),          "successor_invalid",   "not_releasable"),
    "admitted":   ("candidate_exists", "transition_refused",  "transition_refused",  ("revoked",),          ("superseded",),       ("admitted",)),
    "superseded": ("candidate_exists", "transition_refused",  "transition_refused",  ("revoked",),          "successor_invalid",   "not_releasable"),
    "revoked":    ("candidate_exists", "transition_refused",  "transition_refused",  "transition_refused",  "transition_refused",  "not_releasable"),
}
# The same, after the policy version changed. Only a stale review may be renewed, and it loses its admission.
STALE = {
    "candidate":  (("reviewed",),        "transition_refused", "not_releasable"),
    "reviewed":   (("reviewed",),        "review_stale",       "not_releasable"),
    "admitted":   (("reviewed",),        "transition_refused", "review_stale"),
    "superseded": ("transition_refused", "transition_refused", "not_releasable"),
    "revoked":    ("transition_refused", "transition_refused", "not_releasable"),
}


class LedgerCase(unittest.TestCase):
    def setUp(self):
        self.proofs = {}
        self.ledger = self.open()

    def open(self):
        ledger = Ledger(":memory:", lambda project, proof: self.proofs.get(proof))
        self.addCleanup(ledger.close)
        for revision in (OLD, NEW):
            item = claim(revision)
            self.proofs[item.evidence[0].id] = Evidence("synthetic", "claim", revision, item.content_sha256, "c" * 40, PROOF, True,
                                                        frozenset({"storage", "index", "rag"}), "d" * 64)
        return ledger

    def advance(self, ledger, state, item, producer=ALICE, policy=POLICY):
        if state == "absent":
            return
        ledger.submit(item, policy, producer)
        if state == "candidate":
            return
        ledger.review(item, policy, BOB)
        if state == "reviewed":
            return
        ledger.admit(item, policy, BOB)
        if state == "revoked":
            ledger.retire(item, policy, BOB)
        elif state == "superseded":
            ledger.retire(item, policy, BOB, successor=claim(NEW))

    def state(self, ledger, item):
        row = ledger.db.execute("SELECT state FROM knowledge_candidates WHERE revision = ?", (item.revision,)).fetchone()
        return row and row[0]

    def expect(self, ledger, item, operation, outcome):
        before, events = self.state(ledger, item), ledger.db.execute("SELECT count(*) FROM knowledge_events").fetchone()[0]
        if isinstance(outcome, tuple):
            operation()
            self.assertEqual(self.state(ledger, item), outcome[0])
            return
        with self.assertRaises(Refused) as caught:
            operation()
        self.assertEqual(str(caught.exception), outcome)
        self.assertEqual(self.state(ledger, item), before)
        self.assertEqual(ledger.db.execute("SELECT count(*) FROM knowledge_events").fetchone()[0], events)


class TransitionTable(LedgerCase):
    def test_every_state_and_operation(self):
        operations = (lambda ledger, item: ledger.submit(item, POLICY, ALICE), lambda ledger, item: ledger.review(item, POLICY, BOB),
                      lambda ledger, item: ledger.admit(item, POLICY, BOB), lambda ledger, item: ledger.retire(item, POLICY, BOB),
                      lambda ledger, item: ledger.retire(item, POLICY, BOB, successor=claim(NEW)),
                      lambda ledger, item: ledger.attest((item,), POLICY, SIGNER))
        for state, outcomes in TABLE.items():
            for number, outcome in enumerate(outcomes):
                with self.subTest(state=state, operation=number):
                    ledger = self.open()
                    self.advance(ledger, "admitted", claim(NEW))
                    self.advance(ledger, state, claim())
                    self.expect(ledger, claim(), lambda: operations[number](ledger, claim()), outcome)

    def test_every_state_after_a_policy_change(self):
        operations = (lambda ledger, item: ledger.review(item, CHANGED, CAROL), lambda ledger, item: ledger.admit(item, CHANGED, BOB),
                      lambda ledger, item: ledger.attest((item,), CHANGED, SIGNER))
        for state, outcomes in STALE.items():
            for number, outcome in enumerate(outcomes):
                with self.subTest(state=state, operation=number):
                    ledger = self.open()
                    self.advance(ledger, "admitted", claim(NEW))
                    self.advance(ledger, state, claim())
                    self.expect(ledger, claim(), lambda: operations[number](ledger, claim()), outcome)


class Renewal(LedgerCase):
    def test_renewed_record_needs_a_new_admission_and_keeps_its_history(self):
        item = claim()
        self.advance(self.ledger, "admitted", item)
        first = self.ledger.attest((item,), POLICY, SIGNER)[0]["review_sha256"]
        second = self.ledger.review(item, CHANGED, CAROL)
        self.assertNotEqual(first, second)
        with self.assertRaisesRegex(Refused, "^not_releasable$"):
            self.ledger.attest((item,), CHANGED, SIGNER)
        with self.assertRaisesRegex(Refused, "^review_stale$"):  # only the renewing reviewer can admit it
            self.ledger.admit(item, CHANGED, BOB)
        self.ledger.admit(item, CHANGED, CAROL)
        binding = self.ledger.attest((item,), CHANGED, SIGNER)[0]
        self.assertEqual((binding["reviewer"], binding["review_sha256"]), (CAROL, second))
        self.assertEqual(self.ledger.db.execute("SELECT state, actor FROM knowledge_events ORDER BY sequence").fetchall(),
                         [("candidate", ALICE), ("reviewed", BOB), ("admitted", BOB), ("reviewed", CAROL), ("admitted", CAROL)])

    def test_another_reviewer_can_renew_after_the_first_loses_the_role(self):
        self.advance(self.ledger, "admitted", claim())
        without_bob = replace(POLICY, reviewers=frozenset({CAROL}))
        with self.assertRaisesRegex(Refused, "^role_not_authorized$"):
            self.ledger.attest((claim(),), without_bob, SIGNER)
        self.ledger.review(claim(), without_bob, CAROL)
        self.ledger.admit(claim(), without_bob, CAROL)
        self.assertEqual(self.ledger.attest((claim(),), without_bob, SIGNER)[0]["reviewer"], CAROL)

    def test_a_producer_cannot_renew_and_missing_evidence_or_rights_block_renewal(self):
        self.advance(self.ledger, "admitted", claim())
        switched = Policy("synthetic", "v2", frozenset(), frozenset({ALICE, BOB}), frozenset({SIGNER}))
        self.expect(self.ledger, claim(), lambda: self.ledger.review(claim(), switched, ALICE), "reviewer_is_producer")
        good = self.proofs["proof-a"]
        for bad, code in ((None, "evidence_unverified"), (replace(good, rights=frozenset({"storage"})), "rights_unverified")):
            self.proofs["proof-a"] = bad
            self.expect(self.ledger, claim(), lambda: self.ledger.review(claim(), CHANGED, CAROL), code)


class SeparationOfDuties(LedgerCase):
    def test_nobody_puts_their_own_successor_in_place(self):
        both = replace(POLICY, producers=frozenset({ALICE, "mallory"}))
        self.advance(self.ledger, "admitted", claim(), policy=both)
        self.advance(self.ledger, "admitted", claim(NEW), producer="mallory", policy=both)
        promoted = replace(POLICY, reviewers=frozenset({BOB, CAROL, "mallory"}))
        self.expect(self.ledger, claim(), lambda: self.ledger.retire(claim(), promoted, "mallory", successor=claim(NEW)), "reviewer_is_producer")

    def test_only_an_admitted_successor_can_replace_a_claim(self):
        for state, code in (("absent", "candidate_missing"), ("candidate", "successor_invalid"), ("reviewed", "successor_invalid"),
                            ("revoked", "successor_invalid")):
            with self.subTest(successor=state):
                ledger = self.open()
                self.advance(ledger, "admitted", claim())
                self.advance(ledger, state, claim(NEW))
                self.expect(ledger, claim(), lambda: ledger.retire(claim(), POLICY, CAROL, successor=claim(NEW)), code)

    def test_a_stale_successor_cannot_replace_a_claim(self):
        self.advance(self.ledger, "admitted", claim())
        self.advance(self.ledger, "admitted", claim(NEW))
        retire = lambda policy: self.ledger.retire(claim(), policy, CAROL, successor=claim(NEW))
        self.expect(self.ledger, claim(), lambda: retire(CHANGED), "review_stale")
        self.expect(self.ledger, claim(), lambda: retire(replace(POLICY, reviewers=frozenset({CAROL}))), "review_stale")
        retire(POLICY)
        self.assertEqual(self.state(self.ledger, claim()), "superseded")


class History(LedgerCase):
    def test_events_cannot_be_changed_deleted_or_replaced(self):
        self.advance(self.ledger, "reviewed", claim())
        before = self.ledger.db.execute("SELECT * FROM knowledge_events").fetchall()
        copy = "INTO knowledge_events SELECT 1, project, id, revision, candidate_sha256, 'revoked', 'ghost', NULL FROM knowledge_events WHERE sequence = 1"
        for statement in ("UPDATE knowledge_events SET actor = 'ghost'", "DELETE FROM knowledge_events", f"INSERT OR REPLACE {copy}", f"REPLACE {copy}"):
            with self.subTest(statement[:18]), self.assertRaisesRegex(sqlite3.IntegrityError, "immutable knowledge event"):
                self.ledger.db.execute(statement)
        self.assertEqual(self.ledger.db.execute("SELECT * FROM knowledge_events").fetchall(), before)


if __name__ == "__main__":
    unittest.main()
