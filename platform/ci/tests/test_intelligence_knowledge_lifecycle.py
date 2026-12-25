"""One synthetic CI artifact from collection to revocation (#1614 to #1628). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_knowledge_lifecycle

collector -> quarantine -> signed intake -> queue -> blob and metadata store -> rights -> review by another person ->
signed generation -> local store -> context -> revocation. Every stage is the real module; only the transport, clock,
keys and people are synthetic. Each hostile case names the stage that must stop it.
"""
import hashlib
import json
import shutil
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path

import test_intelligence_collector as source
import test_intelligence_intake as intake_fixtures
import test_intelligence_pipeline as intake_path
from intelligence import canonical, ingest_queue
from intelligence.knowledge.admission import Candidate, EvidenceRef, Ledger, Policy, Refused
from intelligence.knowledge.release import REVOCATIONS, Signed, Trust, create_generation
from intelligence.knowledge.store_evidence import StoreEvidence, decision_heads, releases_to_revoke
from intelligence.knowledge.sync import LocalStore
from intelligence.store import backup, dedup, metadata, migrate, rights
from intelligence.store.blobstore import BlobStore, ManifestEntry, MemoryBucket, record_artifact
from test_intelligence_knowledge_release import FixtureKey
from test_intelligence_store_backup import TestOnlyCipher

NOW, DAY = 1_798_000_000, "2026-12-25T00:00:00Z"
AUTHOR, REVIEWER, SIGNER, REVOKER = "fixture-author", "fixture-reviewer", "fixture-signer", "fixture-revoker"
POLICY = Policy("gefi", "v1", frozenset({AUTHOR}), frozenset({REVIEWER}), frozenset({SIGNER}))
CLAIM = "The ledger test passed at this commit."
URL = "https://github.com/GenerativeFinance/gefi/actions/runs/4242"


def sha(data):
    return hashlib.sha256(data).hexdigest()


class Lifecycle(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        directory = tempfile.TemporaryDirectory()
        cls.addClassCleanup(directory.cleanup)
        cls.signer, cls.revoker = (FixtureKey(Path(directory.name), actor) for actor in (SIGNER, REVOKER))
        cls.trust = Trust(POLICY, {"sign": cls.signer.public}, {"revoke": cls.revoker.public})
        # Collect once, through the tested intake path. What the queue worker is given is what the store receives.
        pipeline = intake_path.Pipeline("test_a_clean_artifact_becomes_redacted_attributed_records")
        pipeline.setUp()
        cls.addClassCleanup(pipeline.doCleanups)
        document, (result,) = pipeline.ingest(source.archive({"results.jsonl": intake_path.lines(intake_path.RECORD)}))
        assert (document["status"], result["outcome"]) == ("collected", "enqueued"), (document, result)
        delivered = []

        def keep(project, body):
            delivered.append((project, body))
            return [ingest_queue.Record(r["test"], r) for r in map(json.loads, body.splitlines())]

        assert pipeline.intake.queue.process_one(keep, intake_fixtures.NOW)["outcome"] == "done"
        ((cls.project, cls.body),) = delivered
        cls.revision = result["attribution"]["revision"]

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="gefi-lifecycle-"))
        self.addCleanup(shutil.rmtree, self.root, True)
        self.counter = 0
        self.conn, self.bucket = migrate.connect(), MemoryBucket()
        self.addCleanup(self.conn.close)
        migrate.migrate(self.conn, now=DAY)
        self.store, self.blobs = metadata.ProjectStore(self.conn, "gefi"), BlobStore(self.bucket, "gefi")
        self.store.ensure_project(DAY)
        with self.batch() as writer:
            stored = record_artifact(writer, self.blobs, self.body, "run-4242", "application/x-ndjson")
            dedup.record_source(writer, "run-4242", URL, self.revision)
            writer.claim("claim-1", CLAIM)
            writer.evidence("proof-1", "claim-1", "run-4242", "line 1", "supports")
        self.entry = stored.entry
        self.candidate = Candidate("gefi", "claim-1", self.revision, sha(CLAIM.encode()),
                                   (EvidenceRef("proof-1", self.revision, sha(self.body)),))
        self.members = {"claim-1": CLAIM.encode()}
        self.ledger = self.open_ledger()
        self.local = LocalStore(str(self.root / "local.sqlite"), self.trust, minimum_epoch=1)
        self.addCleanup(self.local.close)

    def batch(self, store=None, revision=None):
        self.counter += 1
        return (store or self.store).batch(f"b{self.counter}", source="ci", source_revision=revision or self.revision,
                                           input_sha256=f"{self.counter:064x}", now=DAY)

    def open_ledger(self, name="ledger.sqlite", store=None, blobs=None, heads=None, **options):
        resolver = StoreEvidence(store or self.store, blobs or self.blobs, heads=heads or decision_heads(store or self.store))
        ledger = Ledger(str(self.root / name), resolver, **options)
        self.addCleanup(ledger.close)
        return ledger

    def decide(self, kind, decision, basis="synthetic licence", store=None):
        with self.batch(store) as writer:
            rights.decide(writer, "run-4242", kind, decision, basis=basis, decided_by="fixture-rights-owner")

    def approve(self):
        for kind in ("storage", "index", "rag"):
            self.decide(kind, "granted")
        self.blobs.approve(self.entry, decision_receipt="synthetic decision")
        with self.batch() as writer:
            writer.storage_state("run-4242", "approved")

    def admit(self, ledger=None, candidate=None):
        ledger, candidate = ledger or self.ledger, candidate or self.candidate
        ledger.submit(candidate, POLICY, AUTHOR)
        ledger.review(candidate, POLICY, REVIEWER)
        ledger.admit(candidate, POLICY, REVIEWER)

    def release(self, number=1, epoch=1, ledger=None):
        return create_generation(ledger or self.ledger, POLICY, SIGNER, "sign", number, epoch, sha(str(number).encode()),
                                 (self.candidate,), self.members, self.signer.sign)

    def feed(self, epoch=1, revoked=()):
        body = canonical.dumps({"contract": REVOCATIONS, "project": "gefi", "policy_sha256": POLICY.sha256, "issuer": REVOKER,
                                "key_id": "revoke", "epoch": epoch, "issued_at": NOW, "expires_at": NOW + 300,
                                "generations": [], "candidate_digests": sorted(revoked)})
        return Signed(body, self.revoker.sign(body))

    def serve(self):
        self.approve()
        self.admit()
        self.local.refresh_revocations(self.feed(), NOW)
        self.local.activate(self.release(), self.members, NOW)

    def refused(self, reason, call, *args, **options):
        with self.assertRaisesRegex(Refused, f"^{reason}$"):
            call(*args, **options)

    def test_an_artifact_is_served_with_its_commit_and_then_revoked(self):
        self.assertEqual((self.project, self.revision), ("gefi", source.HEAD))
        self.assertNotIn(intake_fixtures.CANARY.encode(), self.body)
        self.serve()
        context = self.local.context(NOW)
        self.assertEqual([(r["id"], r["revision"], r["evidence_text"]) for r in context["records"]],
                         [("claim-1", source.HEAD, CLAIM)])
        self.assertEqual(releases_to_revoke(self.ledger, (self.candidate,), POLICY, SIGNER), {})
        # The rights owner withdraws one right. The next release stops, and the authority sees what is already out.
        self.decide("rag", "denied", "licence ended")
        self.refused("rights_unverified", self.release, 2)
        due = releases_to_revoke(self.ledger, (self.candidate,), POLICY, SIGNER)
        self.assertEqual(due, {self.candidate.sha256: "rights_unverified"})
        self.local.refresh_revocations(self.feed(2, due), NOW)
        self.refused("generation_revoked", self.local.context, NOW)

    def test_nothing_is_reviewed_before_storage_and_rights_are_settled(self):
        self.ledger.submit(self.candidate, POLICY, AUTHOR)
        self.refused("evidence_unverified", self.ledger.review, self.candidate, POLICY, REVIEWER)  # still in quarantine
        self.blobs.approve(self.entry, decision_receipt="synthetic decision")
        with self.batch() as writer:
            writer.storage_state("run-4242", "approved")
        for kind, decision in (("storage", "granted"), ("index", "granted"), ("rag", "unknown")):
            self.refused("rights_unverified", self.ledger.review, self.candidate, POLICY, REVIEWER)
            self.decide(kind, decision)
        self.refused("rights_unverified", self.ledger.review, self.candidate, POLICY, REVIEWER)
        self.decide("rag", "granted")
        self.ledger.review(self.candidate, POLICY, REVIEWER)

    def test_a_right_that_was_denied_and_granted_again_needs_a_new_review(self):
        self.serve()
        self.decide("index", "denied")
        self.decide("index", "granted", "new licence")
        self.refused("review_stale", self.release, 2)
        self.ledger.review(self.candidate, POLICY, REVIEWER)
        self.ledger.admit(self.candidate, POLICY, REVIEWER)
        self.release(2)

    def test_a_right_that_knowledge_does_not_use_changes_nothing(self):
        self.serve()
        self.decide("training", "denied")
        self.release(2)

    def test_the_commit_and_the_bytes_come_from_the_store(self):
        self.approve()
        reference = self.candidate.evidence[0]
        wrong = {"claim commit": replace(self.candidate, revision=source.OTHER),
                 "artifact commit": replace(self.candidate, evidence=(replace(reference, source_revision=source.OTHER),)),
                 "bytes": replace(self.candidate, evidence=(replace(reference, sha256="0" * 64),)),
                 "text": replace(self.candidate, content_sha256="0" * 64)}
        for number, (name, candidate) in enumerate(wrong.items()):
            with self.subTest(name):
                ledger = self.open_ledger(f"{number}.sqlite")
                ledger.submit(candidate, POLICY, AUTHOR)
                self.refused("evidence_binding_mismatch", ledger.review, candidate, POLICY, REVIEWER)

    def test_changed_or_lost_bytes_stop_a_release(self):
        self.serve()
        (key,) = [key for key in self.bucket.objects if "/approved/" in key]
        self.bucket.corrupt_on_read.add(key)
        self.refused("evidence_unverified", self.release, 2)
        self.bucket.corrupt_on_read.clear()
        self.release(2)
        del self.bucket.objects[key]
        self.refused("evidence_unverified", self.release, 3)

    def test_conflicting_provenance_waits_for_a_person(self):
        self.serve()
        with self.batch() as writer:  # the same run at the same commit, with other bytes
            record_artifact(writer, self.blobs, b'{"other": 1}\n', "run-4242-b", "application/x-ndjson")
            dedup.record_source(writer, "run-4242-b", URL, self.revision)
        self.refused("evidence_unverified", self.release, 2)
        with self.batch() as writer:
            dedup.resolve(writer, "run-4242", "run-4242-b", "distinct", decided_by="fixture-person")
        self.release(2)
        with self.batch() as writer:
            writer.evidence("counter-1", "claim-1", "run-4242-b", "line 1", "contradicts")
        self.refused("evidence_unverified", self.release, 3)

    def test_a_source_conflict_counts_when_the_pair_was_already_a_candidate(self):
        self.serve()
        for name, first in (("similar", lambda w, n: dedup.propose_similar(w, n, "a b c d", {"run-4242": "a b c d"})),
                            ("revision", lambda w, n: dedup.record_source(w, n, URL, source.OTHER))):
            with self.subTest(name), self.batch() as writer:
                record_artifact(writer, self.blobs, name.encode(), name, "text/plain")
                first(writer, name)
                dedup.record_source(writer, name, URL, self.revision)
            self.assertNotEqual([row[2] for row in dedup.pending(self.store)], ["same_revision_conflict"])
            self.refused("evidence_unverified", self.release, 2)
            with self.batch() as writer:
                dedup.resolve(writer, "run-4242", name, "distinct", decided_by="fixture-person")
            self.release(2)

    def test_only_the_same_revision_is_a_conflict_with_or_without_a_candidate(self):
        self.serve()
        with self.batch() as writer:
            record_artifact(writer, self.blobs, b"newer", "newer", "text/plain")
            dedup.record_source(writer, "newer", URL, source.OTHER)
        self.release(2)  # another revision of the same page waits for a person, but does not dispute this one
        with self.batch() as writer:  # an import that recorded the source and proposed no candidate
            record_artifact(writer, self.blobs, b"imported", "imported", "text/plain")
            writer.execute("INSERT INTO artifact_sources VALUES ('gefi', 'imported', ?, ?)", (dedup.canonical_url(URL), self.revision))
        self.refused("evidence_unverified", self.release, 3)

    def test_an_artifact_seen_only_at_another_commit_is_not_evidence_for_this_one(self):
        self.approve()
        with self.batch() as writer:
            record_artifact(writer, self.blobs, b"other", "elsewhere", "text/plain")
            dedup.record_source(writer, "elsewhere", URL + "/z", source.OTHER)
            writer.evidence("proof-z", "claim-1", "elsewhere", "line 1", "supports")
            for kind in ("storage", "index", "rag"):
                rights.decide(writer, "elsewhere", kind, "granted", basis="synthetic", decided_by="fixture-rights-owner")
        entry = ManifestEntry("gefi", "quarantine", sha(b"other"), 5)
        self.blobs.approve(entry, decision_receipt="synthetic decision")
        with self.batch() as writer:
            writer.storage_state("elsewhere", "approved")
        self.assertIsNone(self.ledger.evidence("gefi", "proof-z"))
        with self.batch() as writer:  # the same bytes were also served at this commit
            dedup.record_source(writer, "elsewhere", URL + "/z", self.revision)
        self.assertTrue(self.ledger.evidence("gefi", "proof-z").verified)

    def test_a_wrong_signer_does_not_list_good_releases_for_revocation(self):
        self.serve()
        self.refused("role_not_authorized", releases_to_revoke, self.ledger, (self.candidate,), POLICY, "nobody")

    def test_only_an_asserted_claim_and_supporting_evidence_count(self):
        self.approve()
        with self.batch() as writer:
            writer.claim("claim-2", "A retracted statement.", "retracted")
            writer.evidence("proof-2", "claim-2", "run-4242", "line 1", "supports")
            writer.claim("claim-3", "A statement with background only.")
            writer.evidence("proof-3", "claim-3", "run-4242", "line 1", "context")
        resolver = self.ledger.evidence
        self.assertTrue(resolver("gefi", "proof-1").verified)
        for project, reference in (("gefi", "proof-2"), ("gefi", "proof-3"), ("gefi", "absent"), ("studio", "proof-1")):
            self.assertIsNone(resolver(project, reference), (project, reference))

    def restored(self, take):
        """A second store, restored from a snapshot taken before `take` changed the live one."""
        cipher = TestOnlyCipher(b"k" * 32)
        snapshot = backup.snapshot(self.conn, self.bucket, cipher, created_at=DAY)
        take()
        conn, bucket = migrate.connect(), MemoryBucket()
        self.addCleanup(conn.close)
        backup.restore(snapshot, cipher, conn, bucket, expected_manifest_sha256=snapshot.manifest_sha256)
        return metadata.ProjectStore(conn, "gefi"), BlobStore(bucket, "gefi")

    def test_a_restored_store_cannot_bring_a_denied_right_back(self):
        self.serve()
        store, blobs = self.restored(lambda: self.decide("rag", "denied", "licence ended"))
        heads = decision_heads(self.store)
        # Without the recorded heads the old grant looks current. That is the fault.
        self.release(2, ledger=self.open_ledger(store=store, blobs=blobs))
        guarded = self.open_ledger(store=store, blobs=blobs, heads=heads)
        self.refused("rights_history_rollback", self.release, 2, ledger=guarded)
        # Another decision on the same right does not stand in for the lost one.
        self.decide("training", "denied", store=store)
        self.refused("rights_history_rollback", self.release, 2, ledger=guarded)
        # Replaying it completes the store, which then gives the same answer as the live one.
        self.decide("rag", "denied", "licence ended", store=store)
        self.refused("rights_unverified", self.release, 2, ledger=guarded)

    def test_a_different_decision_in_place_of_the_lost_one_is_refused(self):
        self.serve()
        store, blobs = self.restored(lambda: self.decide("rag", "denied", "licence ended"))
        guarded = self.open_ledger(store=store, blobs=blobs, heads=decision_heads(self.store))
        self.decide("rag", "granted", "granted again after the restore", store=store)
        self.refused("rights_history_rollback", self.release, 2, ledger=guarded)

    def test_a_restored_store_cannot_bring_a_withdrawn_artifact_back(self):
        self.serve()

        def withdraw(store=None):
            with self.batch(store) as writer:
                writer.storage_state("run-4242", "withdrawn")

        store, blobs = self.restored(withdraw)
        guarded = self.open_ledger(store=store, blobs=blobs, heads=decision_heads(self.store))
        self.refused("rights_history_rollback", self.release, 2, ledger=guarded)
        withdraw(store)
        self.refused("evidence_unverified", self.release, 2, ledger=guarded)

    def test_a_restored_store_cannot_forget_what_speaks_against_a_claim(self):
        def contradict(store=None):
            with self.batch(store) as writer:
                writer.evidence("counter-1", "claim-1", "run-4242", "line 1", "contradicts")

        def retract(store=None):
            with self.batch(store) as writer:
                writer.execute("UPDATE claims SET status = 'retracted' WHERE claim_id = 'claim-1'")

        def conflict(store=None):
            with self.batch(store) as writer:
                writer.artifact("run-b", "7" * 64, 1, "text/plain")
                dedup.record_source(writer, "run-b", URL, self.revision)

        self.serve()
        for change in (contradict, retract, conflict):
            with self.subTest(change.__name__):
                store, blobs = self.restored(change)
                guarded = self.open_ledger(store=store, blobs=blobs, heads=decision_heads(self.store))
                self.refused("decision_history_rollback", self.release, 2, ledger=guarded)
                change(store)
                self.refused("evidence_unverified", self.release, 2, ledger=guarded)

    def test_the_same_bytes_under_a_new_id_do_not_escape_a_lost_decision(self):
        self.approve()
        heads = decision_heads(self.store)
        heads["bytes"][self.entry.sha256] = "first-id"  # the live store knows these bytes under another id
        resolver = StoreEvidence(self.store, self.blobs, heads=heads)
        self.refused("decision_history_rollback", resolver, "gefi", "proof-1")

    def test_a_restored_ledger_cannot_readmit_revoked_text(self):
        self.serve()
        shutil.copy(self.root / "ledger.sqlite", self.root / "old.sqlite")
        self.ledger.retire(self.candidate, POLICY, REVIEWER)
        with self.batch() as writer:  # the same text under a new id, so the revocation feed does not know it
            writer.claim("claim-9", CLAIM)
            writer.evidence("proof-9", "claim-9", "run-4242", "line 1", "supports")
        renamed = replace(self.candidate, id="claim-9", evidence=(replace(self.candidate.evidence[0], id="proof-9"),))
        self.refused("content_revoked", self.ledger.submit, renamed, POLICY, AUTHOR)
        self.admit(self.open_ledger("old.sqlite"), renamed)  # without the recorded head the old copy accepts it
        shutil.copy(self.root / "ledger.sqlite", self.root / "current.sqlite")
        head = self.ledger.head()
        self.refused("ledger_rollback", self.open_ledger, "old.sqlite", minimum_head=head)
        self.refused("ledger_rollback", self.open_ledger, "empty.sqlite", minimum_head=head)
        current = self.open_ledger("current.sqlite", minimum_head=head)
        self.refused("content_revoked", current.submit, renamed, POLICY, AUTHOR)
        # The head stays valid while the ledger grows.
        current.submit(replace(self.candidate, revision=source.OTHER, content_sha256="1" * 64), POLICY, AUTHOR)
        self.open_ledger("current.sqlite", minimum_head=head)

    def test_heads_are_required_and_belong_to_the_project(self):
        heads = decision_heads(self.store)
        for changed in ({}, {**heads, "project": "studio"}, {**heads, "contract": "other"}, None):
            self.refused("decision_heads_invalid", StoreEvidence, self.store, self.blobs, heads=changed)
        self.refused("project_mismatch", StoreEvidence, self.store, BlobStore(self.bucket, "studio"), heads=heads)


if __name__ == "__main__":
    unittest.main()
