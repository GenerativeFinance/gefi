"""Seven separate facts about each item: none follows from another (#1623, #1625). Synthetic people, sources and rights only."""
import hashlib
import json
from pathlib import Path
import sqlite3
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intelligence.knowledge import status  # noqa: E402
from intelligence.knowledge.admission import Candidate, Evidence, EvidenceRef, Ledger, Policy, Refused  # noqa: E402
from intelligence.store import metadata, migrate, rights  # noqa: E402

NOW = "2026-12-27T00:00:00Z"
BODY = b"report bytes"
REVISION, SOURCE = "a" * 40, "b" * 40
POLICY = Policy("alpha", "v1", frozenset({"producer"}), frozenset({"reviewer", "other-reviewer"}), frozenset({"signer"}))


def sha(data):
    return hashlib.sha256(data).hexdigest()


def candidate(revision=REVISION, statement="Revenue grew."):
    return Candidate("alpha", "claim-1", revision, sha(statement.encode()), (EvidenceRef("ev-1", SOURCE, sha(BODY)),))


class Facts(unittest.TestCase):
    def setUp(self):
        conn = migrate.connect()
        self.addCleanup(conn.close)
        migrate.migrate(conn, now=NOW)
        self.conn, self.store = conn, metadata.ProjectStore(conn, "alpha")
        self.store.ensure_project(NOW)
        with self.batch("b1") as w:
            w.artifact("art-1", sha(BODY), len(BODY), "text/plain")
            w.claim("claim-1", "Revenue grew.")
            w.evidence("ev-1", "claim-1", "art-1", "p.1", "supports")
            w.execute("INSERT INTO register_resources VALUES ('alpha', 'RES-1', '{\"status\":\"verified\"}', ?, 'b1', 'b1')", ("0" * 64,))
        self.ledger = Ledger(":memory:", self.resolve)
        self.addCleanup(self.ledger.close)
        self.item = candidate()
        self.ledger.submit(self.item, POLICY, "producer")

    def batch(self, name):
        return self.store.batch(name, source="test", source_revision="r1", input_sha256=sha(name.encode()), now=NOW)

    def resolve(self, project, evidence_id):
        granted = {kind for (kind,) in self.store.select("SELECT right_kind FROM rights WHERE project_id = ? AND decision = 'granted'")}
        held = self.store.select("SELECT count(*) FROM artifacts WHERE project_id = ? AND storage_state <> 'withdrawn'")[0][0]
        return Evidence(project, "claim-1", REVISION if evidence_id == "ev-1" else "d" * 40, sha(b"Revenue grew."), SOURCE, BODY, True, frozenset(granted), "c" * 64) if held else None

    def grant(self, decision="granted", name="rights"):
        with self.batch(name) as w:
            for kind in sorted(status.REQUIRED_RIGHTS):
                rights.decide(w, "art-1", kind, decision, basis="synthetic licence", decided_by="reviewer")

    def admit(self):
        self.grant()
        self.ledger.review(self.item, POLICY, "reviewer")
        self.ledger.admit(self.item, POLICY, "reviewer")

    def record(self, outcome, suite="replay", actor="reviewer"):
        return status.record_test(self.ledger, self.item, POLICY, actor, suite=suite, outcome=outcome, result=b'{"cases":1}')

    def report(self, items=None):
        return status.report(self.store, self.ledger, (self.item,) if items is None else items, POLICY)

    def true(self, kind="revisions", index=0):
        return {fact for fact, value in self.report()[kind][index]["facts"].items() if value}

    def test_a_register_row_is_only_discovered_whatever_it_says_about_itself(self):
        self.assertEqual(self.report()["register"], [{"id": "RES-1", "facts": {"discovered": True, **dict.fromkeys(status.FACTS[1:])}}])

    def test_each_step_adds_its_own_fact_and_no_other(self):
        self.assertEqual(self.true(), {"discovered"})
        self.grant()
        self.assertEqual(self.true(), {"discovered", "rights_verified"})
        self.assertEqual(self.true("artifacts"), {"discovered", "rights_verified"})
        self.ledger.review(self.item, POLICY, "reviewer")
        self.assertEqual(self.true(), {"discovered", "rights_verified", "reviewed"})
        self.ledger.admit(self.item, POLICY, "reviewer")
        self.assertEqual(self.true(), {"discovered", "rights_verified", "reviewed", "admitted"})
        self.record("passed")
        self.assertEqual(self.true(), {"discovered", "rights_verified", "reviewed", "admitted", "tested"})

    def test_a_right_denied_later_is_shown_beside_the_admission(self):
        self.admit()
        self.grant("denied", "later")
        self.assertEqual(self.true(), {"discovered", "admitted"})
        with self.assertRaisesRegex(Refused, "rights_unverified"):
            self.ledger.attest((self.item,), POLICY, "signer")

    def test_one_missing_right_is_not_verified(self):
        with self.batch("partial") as w:
            rights.decide(w, "art-1", "storage", "granted", basis="synthetic licence", decided_by="reviewer")
        self.assertIs(self.report()["revisions"][0]["facts"]["rights_verified"], False)

    def test_withdrawn_and_revoked_are_different_facts(self):
        self.admit()
        self.conn.execute("UPDATE artifacts SET storage_state = 'withdrawn'")
        self.assertEqual(self.true(), {"discovered", "rights_verified", "admitted", "withdrawn"})
        self.assertEqual(self.true("artifacts"), {"discovered", "rights_verified", "withdrawn"})
        self.ledger.retire(self.item, POLICY, "reviewer")
        self.assertEqual(self.true(), {"discovered", "rights_verified", "withdrawn", "revoked"})

    def test_a_replaced_revision_is_withdrawn_and_its_successor_is_not(self):
        with self.batch("b2") as w:
            w.evidence("ev-2", "claim-1", "art-1", "p.2", "supports")
        self.admit()
        successor = Candidate("alpha", "claim-1", "d" * 40, self.item.content_sha256, (EvidenceRef("ev-2", SOURCE, sha(BODY)),))
        self.ledger.submit(successor, POLICY, "producer")
        self.ledger.review(successor, POLICY, "reviewer")
        self.ledger.admit(successor, POLICY, "reviewer")
        self.ledger.retire(self.item, POLICY, "reviewer", successor=successor)
        for items in ((self.item, successor), (successor,)):
            old, new = (r["facts"] for r in self.report(items)["revisions"])
            self.assertEqual((old["withdrawn"], old["admitted"], new["withdrawn"], new["admitted"]), (True, False, False, True))

    def test_evidence_of_another_claim_leaves_rights_unknown(self):
        self.grant()
        with self.batch("b3") as w:
            w.claim("claim-2", "Something else.")
            w.evidence("ev-3", "claim-2", "art-1", "p.3", "supports")
        borrowed = Candidate("alpha", "claim-1", "e" * 40, sha(b"x"), (EvidenceRef("ev-3", SOURCE, sha(BODY)),))
        self.ledger.submit(borrowed, POLICY, "producer")
        self.assertIsNone(self.report((self.item, borrowed))["revisions"][1]["facts"]["rights_verified"])

    def test_a_retracted_claim_is_withdrawn(self):
        self.conn.execute("UPDATE claims SET status = 'retracted'")
        self.assertIn("withdrawn", self.true())

    def test_revoked_text_is_revoked_in_every_revision_that_carries_it(self):
        self.admit()
        other = candidate("d" * 40)
        self.ledger.submit(other, POLICY, "producer")
        self.ledger.retire(self.item, POLICY, "reviewer")
        self.assertEqual([r["facts"]["revoked"] for r in self.report((self.item, other))["revisions"]], [True, True])

    def test_the_latest_result_of_every_suite_must_pass_and_failures_stay(self):
        for outcome, suite, tested in (("failed", "replay", False), ("passed", "replay", True), ("inconclusive", "oracle", False),
                                       ("passed", "oracle", True), ("failed", "replay", False)):
            self.record(outcome, suite)
            self.assertIs(self.report()["revisions"][0]["facts"]["tested"], tested, (outcome, suite))
        self.assertEqual(self.ledger.db.execute("SELECT count(*) FROM knowledge_tests").fetchone()[0], 5)
        for sql in ("UPDATE knowledge_tests SET outcome = 'passed'", "DELETE FROM knowledge_tests",
                    "INSERT OR REPLACE INTO knowledge_tests SELECT * FROM knowledge_tests"):
            with self.subTest(sql), self.assertRaisesRegex(sqlite3.IntegrityError, "immutable"):
                self.ledger.db.execute(sql)

    def test_a_result_belongs_to_one_exact_revision(self):
        self.record("passed")
        other = candidate("d" * 40)
        self.ledger.submit(other, POLICY, "producer")
        self.assertEqual([r["facts"]["tested"] for r in self.report((self.item, other))["revisions"]], [True, False])

    def test_who_may_record_a_result_and_what(self):
        for actor in ("producer", "signer", "stranger"):
            with self.subTest(actor), self.assertRaisesRegex(Refused, "role_not_authorized"):
                self.record("passed", actor=actor)
        swapped = Policy("alpha", "v2", frozenset({"someone"}), frozenset({"producer"}), frozenset({"signer"}))
        with self.assertRaisesRegex(Refused, "reviewer_is_producer"):
            status.record_test(self.ledger, self.item, swapped, "producer", suite="replay", outcome="passed", result=b"x")
        for suite, outcome, result in (("", "passed", b"x"), ("replay", "ok", b"x"), ("replay", "passed", b""), ("replay", "passed", "x")):
            with self.subTest(suite=suite, outcome=outcome, result=result), self.assertRaisesRegex(Refused, "test_result_invalid"):
                status.record_test(self.ledger, self.item, POLICY, "reviewer", suite=suite, outcome=outcome, result=result)

    def test_a_review_by_someone_who_lost_the_role_does_not_hold(self):
        self.admit()
        later = Policy("alpha", "v2", frozenset({"producer"}), frozenset({"other-reviewer"}), frozenset({"signer"}))
        facts = status.report(self.store, self.ledger, (self.item,), later)["revisions"][0]["facts"]
        self.assertEqual((facts["reviewed"], facts["admitted"]), (False, True))

    def test_a_revision_that_was_not_passed_is_listed_with_unknowns(self):
        self.admit()
        facts = self.report(())["revisions"][0]["facts"]
        self.assertEqual(facts, {"discovered": True, "admitted": True, "reviewed": None, "rights_verified": None, "tested": None, "withdrawn": None, "revoked": None})

    def test_evidence_that_is_not_in_the_store_leaves_rights_unknown(self):
        self.grant()
        other = Candidate("alpha", "claim-1", "d" * 40, sha(b"x"), (EvidenceRef("ev-9", SOURCE, sha(BODY)),))
        self.ledger.submit(other, POLICY, "producer")
        self.assertIsNone(self.report((self.item, other))["revisions"][1]["facts"]["rights_verified"])

    def test_no_report_for_unknown_or_repeated_revisions_another_project_or_a_restored_store(self):
        for items, reason in (((self.item, self.item), "candidate_repeated"), ((candidate("d" * 40),), "candidate_missing")):
            with self.subTest(reason), self.assertRaisesRegex(Refused, reason):
                self.report(items)
        elsewhere = Policy("beta", "v1", POLICY.producers, POLICY.reviewers, POLICY.signers)
        with self.assertRaisesRegex(Refused, "project_mismatch"):
            status.report(self.store, self.ledger, (self.item,), elsewhere)
        self.admit()

        def rolled_back(project, evidence_id):
            raise Refused("rights_history_rollback")
        self.ledger.evidence = rolled_back
        with self.assertRaisesRegex(Refused, "rights_history_rollback"):
            self.report()

    def test_the_report_is_reproducible_and_changes_nothing(self):
        self.admit()
        def everything():
            return [*self.conn.iterdump(), *self.ledger.db.iterdump()]
        before, first = everything(), self.report()
        self.assertEqual(first, self.report())
        self.assertEqual(everything(), before)
        self.assertEqual(json.loads(json.dumps(first)), first)
        self.assertEqual(first["counts"]["revisions"], {"discovered": 1, "reviewed": 1, "rights_verified": 1, "tested": 0, "admitted": 1, "withdrawn": 0, "revoked": 0})


if __name__ == "__main__":
    unittest.main()
