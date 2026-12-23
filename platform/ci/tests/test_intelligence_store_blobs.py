"""Fixtures for private content-addressed blob storage (GEFI-INT-04.02, #1621). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_store_blobs

`MemoryBucket` mocks the private `gefi-intel-artifacts` R2 bucket. No Cloudflare resource or network is used.
Digests below are the published SHA-256 values of the literal inputs, written out by hand.
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intelligence.store import blobstore as bs  # noqa: E402
from intelligence.store import metadata as md  # noqa: E402
from intelligence.store import migrate as mg  # noqa: E402

ABC = b"abc"
ABC_SHA = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
EMPTY_SHA = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
NOW = "2026-12-19T00:00:00Z"


class Keys(unittest.TestCase):
    def test_key_layout_is_versioned_project_zone_and_digest(self):
        self.assertEqual(bs.blob_key("alpha", "quarantine", ABC_SHA),
                         f"v1/alpha/quarantine/sha256/ba/{ABC_SHA}")

    def test_invalid_key_parts_are_refused(self):
        for args, code in ((("Alpha", "approved", ABC_SHA), "project_invalid"),
                           (("../beta", "approved", ABC_SHA), "project_invalid"),
                           (("alpha\n", "approved", ABC_SHA), "project_invalid"),
                           (("alpha", "public", ABC_SHA), "zone_invalid"),
                           (("alpha", "approved", ABC_SHA.upper()), "digest_invalid"),
                           (("alpha", "approved", ABC_SHA[:-1]), "digest_invalid"),
                           (("alpha", "approved", ABC_SHA + "\n"), "digest_invalid")):
            with self.assertRaises(bs.BlobError) as caught:
                bs.blob_key(*args)
            self.assertEqual(caught.exception.code, code)


class Writes(unittest.TestCase):
    def setUp(self):
        self.bucket = bs.MemoryBucket()
        self.store = bs.BlobStore(self.bucket, "alpha")

    def test_received_bytes_go_to_quarantine_under_their_digest(self):
        stored = self.store.receive(ABC)
        self.assertEqual(stored.entry, bs.ManifestEntry("alpha", "quarantine", ABC_SHA, 3))
        self.assertTrue(stored.created)
        self.assertEqual(list(self.bucket.objects), [f"v1/alpha/quarantine/sha256/ba/{ABC_SHA}"])

    def test_duplicate_bytes_deduplicate_to_one_object(self):
        first, second = self.store.receive(ABC), self.store.receive(bytes(ABC))
        self.assertEqual((first.created, second.created), (True, False))
        self.assertEqual(first.entry, second.entry)
        self.assertEqual(len(self.bucket.objects), 1)

    def test_empty_bytes_are_a_valid_object(self):
        self.assertEqual(self.store.receive(b"").entry.sha256, EMPTY_SHA)

    def test_a_declared_digest_that_does_not_match_the_bytes_is_refused_before_writing(self):
        with self.assertRaises(bs.BlobError) as caught:
            self.store.receive(ABC, expected_sha256=EMPTY_SHA)
        self.assertEqual(caught.exception.code, "digest_mismatch")
        self.assertEqual(self.bucket.objects, {})

    def test_an_existing_object_of_a_different_length_is_reported_not_overwritten(self):
        key = bs.blob_key("alpha", "quarantine", ABC_SHA)
        self.bucket.objects[key] = b"something else"
        with self.assertRaises(bs.BlobError) as caught:
            self.store.receive(ABC)
        self.assertEqual(caught.exception.code, "existing_object_mismatch")
        self.assertEqual(self.bucket.objects[key], b"something else")

    def test_oversize_objects_are_refused(self):
        store = bs.BlobStore(self.bucket, "alpha", max_bytes=2)
        with self.assertRaises(bs.BlobError) as caught:
            store.receive(ABC)
        self.assertEqual(caught.exception.code, "object_too_large")

    def test_the_bucket_checksum_rejects_bytes_that_do_not_hash_to_the_key(self):
        with self.assertRaises(bs.BlobError) as caught:
            self.bucket.put(bs.blob_key("alpha", "quarantine", ABC_SHA), b"abd", only_if_absent=True, sha256=ABC_SHA)
        self.assertEqual(caught.exception.code, "checksum_rejected")


class Reads(unittest.TestCase):
    def setUp(self):
        self.bucket = bs.MemoryBucket()
        self.alpha = bs.BlobStore(self.bucket, "alpha")
        self.beta = bs.BlobStore(self.bucket, "beta")
        self.quarantined = self.alpha.receive(ABC).entry
        self.approved = self.alpha.approve(self.quarantined, decision_receipt="adm-1/admitted").entry

    def test_an_approved_read_returns_the_bytes_bound_by_the_manifest(self):
        self.assertEqual(self.approved, bs.ManifestEntry("alpha", "approved", ABC_SHA, 3))
        self.assertEqual(self.alpha.read(self.approved), ABC)

    def test_a_wrong_digest_or_length_in_the_manifest_fails(self):
        for entry in (bs.ManifestEntry("alpha", "approved", EMPTY_SHA, 3),
                      bs.ManifestEntry("alpha", "approved", ABC_SHA, 4)):
            with self.assertRaises(bs.BlobError) as caught:
                self.alpha.read(entry)
            self.assertIn(caught.exception.code, {"object_missing", "digest_mismatch"})

    def test_bytes_altered_in_storage_fail_the_read(self):
        self.bucket.corrupt_on_read.add(bs.blob_key("alpha", "approved", ABC_SHA))
        with self.assertRaises(bs.BlobError) as caught:
            self.alpha.read(self.approved)
        self.assertEqual(caught.exception.code, "digest_mismatch")

    def test_cross_project_reads_fail_even_for_identical_bytes(self):
        with self.assertRaises(bs.BlobError) as caught:
            self.beta.read(self.approved)
        self.assertEqual(caught.exception.code, "cross_project_read")
        with self.assertRaises(bs.BlobError) as caught:
            self.beta.exists(self.approved)
        self.assertEqual(caught.exception.code, "cross_project_read")
        # Beta naming its own project still finds nothing: alpha's bytes are under alpha's prefix only.
        with self.assertRaises(bs.BlobError) as caught:
            self.beta.read(bs.ManifestEntry("beta", "approved", ABC_SHA, 3))
        self.assertEqual(caught.exception.code, "object_missing")

    def test_quarantine_is_distinct_from_approved(self):
        with self.assertRaises(bs.BlobError) as caught:
            self.alpha.read(self.quarantined)
        self.assertEqual(caught.exception.code, "quarantined")
        self.assertEqual(self.alpha.read(self.quarantined, allow_quarantine=True), ABC)
        other = self.alpha.receive(b"not approved").entry
        with self.assertRaises(bs.BlobError) as caught:
            self.alpha.read(bs.ManifestEntry("alpha", "approved", other.sha256, other.bytes))
        self.assertEqual(caught.exception.code, "object_missing")

    def test_approval_needs_a_decision_and_quarantined_bytes_that_still_verify(self):
        other = self.alpha.receive(b"pending").entry
        with self.assertRaises(bs.BlobError) as caught:
            self.alpha.approve(other, decision_receipt="  ")
        self.assertEqual(caught.exception.code, "decision_missing")
        with self.assertRaises(bs.BlobError) as caught:
            self.alpha.approve(self.approved, decision_receipt="adm-2")
        self.assertEqual(caught.exception.code, "zone_invalid")
        self.bucket.corrupt_on_read.add(bs.blob_key("alpha", "quarantine", other.sha256))
        with self.assertRaises(bs.BlobError) as caught:
            self.alpha.approve(other, decision_receipt="adm-3")
        self.assertEqual(caught.exception.code, "digest_mismatch")
        self.assertNotIn(bs.blob_key("alpha", "approved", other.sha256), self.bucket.objects)


class NoPublicAccess(unittest.TestCase):
    def test_the_store_interface_has_no_url_or_listing_method(self):
        public = {name for name in dir(bs.BlobStore) if not name.startswith("_")}
        self.assertEqual(public, {"receive", "approve", "read", "exists"})
        for name in dir(bs.MemoryBucket):
            self.assertNotRegex(name.lower(), r"url|sign|public|list")

    def test_the_declared_bucket_policy_must_be_private(self):
        self.assertEqual(bs.check_private(dict(bs.PRIVATE_POLICY)), [])
        open_policy = {**bs.PRIVATE_POLICY, "public_access": True, "r2_dev_url": True,
                       "custom_domains": ["files.example"], "presigned_urls": True}
        self.assertEqual(bs.check_private(open_policy), ["not_private:public_access", "not_private:r2_dev_url",
                                                         "not_private:custom_domains", "not_private:presigned_urls"])
        self.assertEqual(bs.check_private({"public_access": False}),
                         ["missing_setting:cors_origins", "missing_setting:custom_domains",
                          "missing_setting:presigned_urls", "missing_setting:r2_dev_url"])
        self.assertEqual(bs.check_private({**bs.PRIVATE_POLICY, "website": True}), ["unknown_setting:website"])
        self.assertEqual(bs.check_private({**bs.PRIVATE_POLICY, "public_access": 0}), ["not_private:public_access"])


class WithMetadata(unittest.TestCase):
    def setUp(self):
        self.conn = mg.connect()
        self.addCleanup(self.conn.close)
        mg.migrate(self.conn, now=NOW)
        self.meta = md.ProjectStore(self.conn, "alpha")
        self.meta.ensure_project(NOW)
        self.bucket = bs.MemoryBucket()
        self.blobs = bs.BlobStore(self.bucket, "alpha")

    def test_a_recorded_artifact_row_matches_its_stored_bytes(self):
        with self.meta.batch("b1", source="test", source_revision="r1", input_sha256="1" * 64, now=NOW) as w:
            bs.record_artifact(w, self.blobs, ABC, "art-1", "text/plain")
        row = self.meta.artifact("art-1")
        self.assertEqual((row["sha256"], row["bytes"], row["storage_state"]), (ABC_SHA, 3, "quarantine"))
        self.assertEqual(self.blobs.read(bs.ManifestEntry("alpha", "quarantine", row["sha256"], row["bytes"]),
                                         allow_quarantine=True), ABC)

    def test_an_interrupted_batch_leaves_an_unreferenced_blob_and_a_retry_deduplicates(self):
        with self.assertRaises(RuntimeError):
            with self.meta.batch("b1", source="test", source_revision="r1", input_sha256="1" * 64, now=NOW) as w:
                bs.record_artifact(w, self.blobs, ABC, "art-1", "text/plain")
                raise RuntimeError("worker evicted")
        self.assertEqual(self.meta.count("artifacts"), 0)
        self.assertEqual(len(self.bucket.objects), 1)
        with self.meta.batch("b1", source="test", source_revision="r1", input_sha256="1" * 64, now=NOW) as w:
            stored = bs.record_artifact(w, self.blobs, ABC, "art-1", "text/plain")
        self.assertFalse(stored.created)
        self.assertEqual((self.meta.count("artifacts"), len(self.bucket.objects)), (1, 1))

    def test_a_failed_put_writes_no_metadata_row(self):
        self.bucket.fail_puts = 1
        with self.assertRaises(ConnectionError):
            with self.meta.batch("b1", source="test", source_revision="r1", input_sha256="1" * 64, now=NOW) as w:
                bs.record_artifact(w, self.blobs, ABC, "art-1", "text/plain")
        self.assertEqual((self.meta.count("artifacts"), len(self.bucket.objects)), (0, 0))

    def test_same_length_corruption_does_not_admit_a_metadata_row(self):
        key = bs.blob_key("alpha", "quarantine", ABC_SHA)
        self.bucket.objects[key] = b"xyz"
        with self.assertRaises(bs.BlobError) as caught:
            with self.meta.batch("b1", source="test", source_revision="r1", input_sha256="1" * 64, now=NOW) as w:
                bs.record_artifact(w, self.blobs, ABC, "art-1", "text/plain")
        self.assertEqual(caught.exception.code, "existing_object_mismatch")
        self.assertEqual(self.bucket.objects, {key: b"xyz"})
        self.assertEqual((self.meta.count("artifacts"), self.meta.count("receipts"), self.meta.count("batches")), (0, 0, 0))

    def test_a_writer_for_another_project_is_refused(self):
        beta = md.ProjectStore(self.conn, "beta")
        beta.ensure_project(NOW)
        with self.assertRaises(bs.BlobError) as caught:
            with beta.batch("b1", source="test", source_revision="r1", input_sha256="1" * 64, now=NOW) as w:
                bs.record_artifact(w, self.blobs, ABC, "art-1", "text/plain")
        self.assertEqual(caught.exception.code, "cross_project_write")
        self.assertEqual(self.bucket.objects, {})


if __name__ == "__main__":
    unittest.main()
