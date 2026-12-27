"""Fixtures for the rights policy and version-aware deduplication (GEFI-INT-04.04, #1623). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_store_rights

SQLite stands in for the isolated D1 store. Expected outcomes are written out by hand.
"""
import hashlib
import sqlite3
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intelligence.store import dedup  # noqa: E402
from intelligence.store import metadata as md  # noqa: E402
from intelligence.store import migrate as mg  # noqa: E402
from intelligence.store import rights  # noqa: E402

NOW = "2026-12-19T00:00:00Z"
_counter = iter(range(1, 10_000))


class Base(unittest.TestCase):
    def setUp(self):
        self.conn = mg.connect()
        self.addCleanup(self.conn.close)
        mg.migrate(self.conn, now=NOW)
        self.store = md.ProjectStore(self.conn, "alpha")
        self.store.ensure_project(NOW)

    def batch(self, store=None):
        n = next(_counter)
        return (store or self.store).batch(f"b{n}", source="test", source_revision="r1",
                                           input_sha256=f"{n:064x}", now=NOW)

    def artifacts(self, *ids, store=None):
        with self.batch(store) as w:
            for i, artifact_id in enumerate(ids):
                w.artifact(artifact_id, hashlib.sha256(artifact_id.encode()).hexdigest(), 10, "text/html")


class RightsPolicy(Base):
    def setUp(self):
        super().setUp()
        self.artifacts("art-1")
        with self.batch() as w:
            w.storage_state("art-1", "approved")

    def test_a_withdrawn_or_quarantined_artifact_is_denied_whatever_its_rights(self):
        self.artifacts("art-q")
        with self.batch() as w:
            for artifact in ("art-1", "art-q"):
                for kind in md.RIGHTS:
                    rights.decide(w, artifact, kind, "granted", basis="b", decided_by="reviewer-a")
        self.assertTrue(all(rights.admission(self.store, "art-1", use).allowed for use in rights.REQUIRES))
        self.assertEqual({use: rights.admission(self.store, "art-q", use).reasons for use in rights.REQUIRES},
                         {use: () if use == "storage" else ("artifact_not_approved:quarantine",) for use in rights.REQUIRES})
        with self.batch() as w:
            w.storage_state("art-1", "withdrawn")
        for use in rights.REQUIRES:
            self.assertEqual(rights.admission(self.store, "art-1", use).reasons, ("artifact_not_approved:withdrawn",))
        with self.assertRaises(md.StoreError) as caught:
            with self.batch() as w:
                w.storage_state("art-1", "approved")
        self.assertEqual(caught.exception.code, "artifact_withdrawn_final")

    def grant(self, *kinds, decision="granted"):
        with self.batch() as w:
            for kind in kinds:
                rights.decide(w, "art-1", kind, decision, basis="licence CC-BY-4.0 §2", decided_by="reviewer-a")

    def test_no_recorded_rights_denies_every_use(self):
        for use in rights.REQUIRES:
            decision = rights.admission(self.store, "art-1", use)
            self.assertFalse(decision.allowed, use)
            self.assertIn("right_absent:storage", decision.reasons)

    def test_unknown_rights_deny_admission_with_their_own_reason(self):
        self.grant("storage")
        self.grant("index", decision="unknown")
        decision = rights.admission(self.store, "art-1", "index")
        self.assertEqual((decision.allowed, decision.reasons), (False, ("right_unknown:index",)))

    def test_each_use_needs_exactly_its_own_chain_of_grants(self):
        self.grant("storage", "index", "rag")
        allowed = {use: rights.admission(self.store, "art-1", use).allowed for use in rights.REQUIRES}
        self.assertEqual(allowed, {"storage": True, "index": True, "rag": True, "commercial": False,
                                   "training": False, "redistribution": False})

    def test_granting_one_right_never_implies_another(self):
        self.grant("commercial", "training", "redistribution", "rag")
        self.assertEqual(rights.admission(self.store, "art-1", "rag").reasons,
                         ("right_absent:storage", "right_absent:index"))
        self.assertEqual(rights.admission(self.store, "art-1", "training").reasons, ("right_absent:storage",))

    def test_a_denied_right_denies_even_when_others_are_granted(self):
        self.grant("storage", "index", "rag")
        self.grant("index", decision="denied")
        self.assertEqual(rights.admission(self.store, "art-1", "rag").reasons, ("right_denied:index",))

    def test_every_decision_is_kept_in_order_and_rights_cannot_be_deleted(self):
        self.grant("training", decision="unknown")
        self.grant("training")
        self.grant("training", decision="denied")
        self.assertEqual([(seq, d) for seq, d, _, _ in rights.history(self.store, "art-1", "training")],
                         [(1, "unknown"), (2, "granted"), (3, "denied")])
        for sql in ("DELETE FROM rights", "DELETE FROM rights_history", "UPDATE rights_history SET decision = 'granted'"):
            with self.assertRaises(sqlite3.IntegrityError) as caught:
                self.conn.execute(sql)
            self.assertIn("rights_history_preserved", str(caught.exception))

    def test_a_decision_needs_a_basis_and_a_decider_and_a_known_kind(self):
        for kwargs in ({"basis": " ", "decided_by": "r"}, {"basis": "b", "decided_by": ""}):
            with self.assertRaises(md.StoreError):
                with self.batch() as w:
                    rights.decide(w, "art-1", "storage", "granted", **kwargs)
        with self.assertRaises(md.StoreError):
            with self.batch() as w:
                rights.decide(w, "art-1", "resale", "granted", basis="b", decided_by="r")

    def test_a_missing_artifact_and_another_projects_rights_are_denied(self):
        self.grant("storage")
        self.assertEqual(rights.admission(self.store, "art-missing", "storage").reasons, ("artifact_missing",))
        beta = md.ProjectStore(self.conn, "beta")
        beta.ensure_project(NOW)
        self.assertEqual(rights.admission(beta, "art-1", "storage").reasons, ("artifact_missing",))


class Urls(unittest.TestCase):
    def test_url_normalizes_origin_but_preserves_source_reference(self):
        cases = {
            "HTTPS://Example.COM:443/Papers/A/?utm_source=x&b=2&a=1#sec":
                "https://example.com/Papers/A/?utm_source=x&b=2&a=1#sec",
            "http://example.com:80": "http://example.com/",
            "http://example.com:8080/x": "http://example.com:8080/x",
            "https://example.com/x?fbclid=1&gclid=2": "https://example.com/x?fbclid=1&gclid=2",
            "https://Example.com?": "https://example.com/?",
            "https://example.com/source?format=%2f&format=%2F": "https://example.com/source?format=%2f&format=%2F",
            "https://[2001:db8::1]:8443/p": "https://[2001:db8::1]:8443/p",
        }
        for raw, expected in cases.items():
            self.assertEqual(dedup.canonical_url(raw), expected, raw)

    def test_non_web_urls_are_refused(self):
        for raw in ("ftp://example.com/a", "javascript:alert(1)", "example.com/a", ""):
            with self.assertRaises(md.StoreError) as caught:
                dedup.canonical_url(raw)
            self.assertEqual(caught.exception.code, "url_unsupported")

    def test_malformed_source_references_are_refused_without_echoing_input(self):
        for raw in ("https://owner:synthetic-secret@example.com/r", "https://example.com:abc/p",
                    "https://example.com/p\n", "https://example.com/p\\report"):
            with self.subTest(raw=raw), self.assertRaises(md.StoreError) as caught:
                dedup.canonical_url(raw)
            self.assertEqual(str(caught.exception), "url_unsupported")


class Dedup(Base):
    def test_same_url_different_revision_is_retained_and_paired_for_review(self):
        self.artifacts("art-v1", "art-v2")
        with self.batch() as w:
            self.assertEqual(dedup.record_source(w, "art-v1", "https://example.com/report", "2025-01"), [])
            self.assertEqual(dedup.record_source(w, "art-v2", "https://EXAMPLE.com:443/report", "2026-03"), ["art-v1"])
        self.assertEqual(self.store.count("artifacts"), 2)
        self.assertEqual(dedup.pending(self.store), [("art-v1", "art-v2", "same_url_new_revision", 1.0)])

    def test_distinct_locators_keep_the_same_revision_without_a_false_match(self):
        sources = (
            "https://example.com/report?view=full&view=abridged#summary",
            "https://example.com/report?view=abridged&view=full#summary",
            "https://example.com/report/?view=full&view=abridged#summary",
            "https://example.com/report?view=full&view=abridged#appendix",
        )
        identifiers = [f"source-{i}" for i in range(len(sources))]
        self.artifacts(*identifiers)
        with self.batch() as w:
            for ident, url in zip(identifiers, sources):
                self.assertEqual(dedup.record_source(w, ident, url, "2026-12"), [])
        self.assertEqual(dedup.pending(self.store), [])
        self.assertEqual(self.store.select("SELECT canonical_url FROM artifact_sources WHERE project_id = ? "
                                           "ORDER BY artifact_id"), [(source,) for source in sources])

    def test_the_same_observation_twice_is_refused(self):
        self.artifacts("art-a")
        with self.assertRaises(md.StoreError) as caught:
            with self.batch() as w:
                dedup.record_source(w, "art-a", "https://example.com/r", "v1")
                dedup.record_source(w, "art-a", "https://example.com/r", "v1")
        self.assertEqual(caught.exception.code, "duplicate")

    def test_different_bytes_at_one_revision_are_kept_as_a_conflict_for_review(self):
        self.artifacts("art-a", "art-b")
        with self.batch() as w:
            dedup.record_source(w, "art-a", "https://example.com/r", "v1")
            self.assertEqual(dedup.record_source(w, "art-b", "https://example.com/r", "v1"), ["art-a"])
        self.assertEqual(dedup.pending(self.store), [("art-a", "art-b", "same_revision_conflict", 1.0)])

    def test_the_same_bytes_at_a_second_revision_are_recorded_without_a_new_artifact(self):
        self.artifacts("art-a")
        with self.batch() as w:
            for revision in ("v1", "v2"):
                self.assertEqual(dedup.record_source(w, "art-a", "https://example.com/r", revision), [])
        self.assertEqual(self.store.select("SELECT revision FROM artifact_sources WHERE project_id = ? ORDER BY revision"),
                         [("v1",), ("v2",)])
        self.assertEqual(dedup.pending(self.store), [])

    def test_similar_content_is_proposed_not_merged(self):
        self.artifacts("art-a", "art-b", "art-c")
        base = "the quarterly revenue of the company grew by twelve percent on stronger subscription renewals"
        texts = {"art-b": base + " in europe", "art-c": "an unrelated note about office opening hours on fridays"}
        with self.batch() as w:
            proposed = dedup.propose_similar(w, "art-a", base, texts, threshold=0.8)
        self.assertEqual([other for other, _ in proposed], ["art-b"])
        self.assertGreaterEqual(proposed[0][1], 0.8)
        self.assertEqual(self.store.count("artifacts"), 3)
        self.assertEqual([(l, r, reason) for l, r, reason, _ in dedup.pending(self.store)],
                         [("art-a", "art-b", "similar_content")])

    def test_similarity_reference_values(self):
        self.assertEqual(dedup.similarity("a b c d", "a b c d"), 1.0)
        self.assertEqual(dedup.similarity("a b c d", "w x y z"), 0.0)
        # shingles {abc, bcd} vs {abc, bce}: one shared of three distinct
        self.assertAlmostEqual(dedup.similarity("a b c d", "a b c e"), 1 / 3)
        self.assertEqual(dedup.similarity("", ""), 0.0)

    def test_only_a_named_human_decision_resolves_a_candidate_and_it_is_final(self):
        self.artifacts("art-v1", "art-v2")
        with self.batch() as w:
            dedup.record_source(w, "art-v1", "https://example.com/r", "v1")
            dedup.record_source(w, "art-v2", "https://example.com/r", "v2")
        with self.assertRaises(md.StoreError):
            with self.batch() as w:
                dedup.resolve(w, "art-v2", "art-v1", "newer_revision", decided_by="  ")
        with self.batch() as w:
            dedup.resolve(w, "art-v2", "art-v1", "newer_revision", decided_by="reviewer-b")
        self.assertEqual(dedup.pending(self.store), [])
        with self.assertRaises(md.StoreError) as caught:
            with self.batch() as w:
                dedup.resolve(w, "art-v1", "art-v2", "same_work", decided_by="reviewer-c")
        self.assertEqual(caught.exception.code, "dedup_decision_final")
        # Both revisions are still present after the decision.
        self.assertIsNotNone(self.store.artifact("art-v1"))
        self.assertIsNotNone(self.store.artifact("art-v2"))

    def test_a_decided_status_without_a_person_is_refused_by_the_schema(self):
        self.artifacts("art-a", "art-b")
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute("INSERT INTO dedup_candidates VALUES ('alpha', 'art-a', 'art-b', 'similar_content', 0.9, "
                              "'same_work', NULL, NULL)")

    def test_candidates_cannot_pair_across_projects(self):
        self.artifacts("art-a")
        beta = md.ProjectStore(self.conn, "beta")
        beta.ensure_project(NOW)
        self.artifacts("art-b", store=beta)
        with self.assertRaises(md.StoreError) as caught:
            with self.batch() as w:
                dedup.propose_similar(w, "art-a", "x y z", {"art-b": "x y z"}, threshold=0.5)
        self.assertEqual(caught.exception.code, "reference_missing")


class Contradictions(Base):
    def test_contradictory_claims_and_evidence_are_preserved_side_by_side(self):
        self.artifacts("art-1", "art-2")
        with self.batch() as w:
            w.claim("claim-growth", "Revenue grew 12% in 2025.")
            w.claim("claim-decline", "Revenue fell in 2025.")
            w.evidence("ev-1", "claim-growth", "art-1", "p.4", "supports")
            w.evidence("ev-2", "claim-growth", "art-2", "table 3", "contradicts")
            w.evidence("ev-3", "claim-decline", "art-2", "table 3", "supports")
        self.assertEqual(dedup.contradictions(self.store), [("claim-growth", 1, 1)])
        self.assertEqual((self.store.count("claims"), self.store.count("evidence")), (2, 3))
        statements = dict(self.conn.execute("SELECT claim_id, statement FROM claims WHERE project_id = 'alpha'"))
        self.assertEqual(statements["claim-growth"], "Revenue grew 12% in 2025.")
        self.assertEqual(statements["claim-decline"], "Revenue fell in 2025.")


if __name__ == "__main__":
    unittest.main()
