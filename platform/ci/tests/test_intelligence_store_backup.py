"""Fixtures for intelligence store snapshots and the restore drill (GEFI-INT-04.05, #1624). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_store_backup

A synthetic store, made of two projects with blobs, rights history, aliases and a deduplication decision, is
snapshotted and restored into an empty SQLite database and an empty mock bucket. No Cloudflare resource, network or
real key is used. `TestOnlyCipher` is an authenticated stand-in for CI, which lacks the `cryptography` package. It is
defined only in this test file and is not a production cipher. The AES-256-GCM adapter is checked separately by
`tests/manual_intelligence_store_aes.py`, because the hosted lane refuses skipped tests and has no `cryptography`.
"""
import hashlib
import hmac
import json
import sqlite3
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intelligence.store import backup as bk  # noqa: E402
from intelligence.store import blobstore as bs  # noqa: E402
from intelligence.store import dedup  # noqa: E402
from intelligence.store import metadata as md  # noqa: E402
from intelligence.store import migrate as mg  # noqa: E402
from intelligence.store import rights  # noqa: E402
from intelligence.store import register  # noqa: E402

NOW = "2026-12-19T00:00:00Z"
KEY = b"k" * 32  # test value, not a secret
EXPECTED_ROWS = {"projects": 2, "batches": 6, "artifacts": 3, "claims": 2, "evidence": 3, "rights_history": 3,
                 "rights": 2, "aliases": 2, "receipts": 6, "artifact_sources": 2, "dedup_candidates": 1,
                 "register_resources": 2, "register_evidence": 1, "register_versions": 2, "register_crosswalk": 1,
                 "register_staging": 1, "register_merge_proposals": 1,
                 "ingest_deliveries": 1, "ingest_nonces": 1, "ingest_dead_letters": 1}


class TestOnlyCipher:
    """Authenticated test cipher: SHA-256 counter keystream plus HMAC-SHA256 tag. For tests only."""
    name = "test-only-hmac-stream"

    def __init__(self, key: bytes):
        self._key = key

    def _stream(self, n):
        out, i = b"", 0
        while len(out) < n:
            out += hashlib.sha256(self._key + i.to_bytes(8, "big")).digest()
            i += 1
        return out[:n]

    def seal(self, plaintext):
        body = bytes(a ^ b for a, b in zip(plaintext, self._stream(len(plaintext))))
        return hmac.new(self._key, body, hashlib.sha256).digest() + body

    def open(self, sealed):
        tag, body = sealed[:32], sealed[32:]
        if not hmac.compare_digest(tag, hmac.new(self._key, body, hashlib.sha256).digest()):
            raise bk.BackupError("payload_unauthenticated")
        return bytes(a ^ b for a, b in zip(body, self._stream(len(body))))


def _register_rows(store):
    # The synthetic fixture contract keeps a historical-ID column and a resource reference, so the drill covers the
    # crosswalk table too. The live contract has neither.
    contract = register.load_contract(Path(__file__).resolve().parent / "fixtures"
                                      / "intelligence_register_synthetic_contract.json")
    heads = {t: [c["header"] for c in contract["tabs"][t]["columns"]] for t in ("resources", "evidence")}

    def row(tab, **values):
        return [values.get(c["field"], "") for c in contract["tabs"][tab]["columns"]]

    register.import_register(
        store, batch_id="a3", source_revision="sheet-1", now=NOW, contract=contract,
        resources=[heads["resources"], row("resources", resource_id="RES-1", title="Report", historical_ids="R-1",
                                        licence="Unverified", rights_status="unknown", status="inconclusive"),
                   row("resources", resource_id="RES-2", title="=cmd")],
        evidence=[heads["evidence"], row("evidence", evidence_id="EV-1", resource_id="R-1")])
    # One pending merge proposal, so the drill also restores register_merge_proposals.
    with store.batch("a4", source="master-register:reconciliation", source_revision="sheet-1", input_sha256="5" * 64,
                     now=NOW) as w:
        w.execute("INSERT INTO register_resources VALUES (?, 'RES-3', '{}', ?, 'a4', 'a4')", (w.project_id, "0" * 64))
        w.execute("INSERT INTO register_merge_proposals (project_id, from_id, to_id, disposition, source_row, batch_id, "
                  "status) VALUES (?, 'RES-3', 'RES-1', 'Exact metadata match — review before merge', 2, 'a4', "
                  "'pending')", (w.project_id,))


def build_store():
    conn = mg.connect()
    mg.migrate(conn, now=NOW)
    bucket = bs.MemoryBucket()
    alpha, beta = md.ProjectStore(conn, "alpha"), md.ProjectStore(conn, "beta")
    alpha.ensure_project(NOW)
    beta.ensure_project(NOW)
    ablobs, bblobs = bs.BlobStore(bucket, "alpha"), bs.BlobStore(bucket, "beta")
    with alpha.batch("a1", source="register", source_revision="r1", input_sha256="1" * 64, now=NOW) as w:
        bs.record_artifact(w, ablobs, b"report v1", "art-v1", "text/html")
        bs.record_artifact(w, ablobs, b"report v2", "art-v2", "text/html")
        dedup.record_source(w, "art-v1", "https://example.com/report", "2025-01")
        dedup.record_source(w, "art-v2", "https://example.com/report", "2026-03")
        w.claim("claim-1", "Revenue grew.")
        w.claim("claim-2", "Revenue fell.")
        w.evidence("ev-1", "claim-1", "art-v1", "p.2", "supports")
        w.evidence("ev-2", "claim-1", "art-v2", "p.5", "contradicts")
        w.evidence("ev-3", "claim-2", "art-v2", "p.5", "supports")
        w.alias("register", "R-0001", "artifact", "art-v1")
        w.alias("register", "R-0002", "artifact", "art-v2")
    with alpha.batch("a2", source="review", source_revision="r1", input_sha256="2" * 64, now=NOW) as w:
        rights.decide(w, "art-v1", "storage", "unknown", basis="pending licence", decided_by="reviewer-a")
        rights.decide(w, "art-v1", "storage", "granted", basis="CC-BY-4.0", decided_by="reviewer-a")
        rights.decide(w, "art-v1", "index", "denied", basis="no index clause", decided_by="reviewer-a")
        dedup.resolve(w, "art-v1", "art-v2", "newer_revision", decided_by="reviewer-b")
    ablobs.approve(bs.ManifestEntry("alpha", "quarantine", hashlib.sha256(b"report v1").hexdigest(), 9),
                   decision_receipt="adm-1")
    with beta.batch("b1", source="register", source_revision="r1", input_sha256="3" * 64, now=NOW) as w:
        bs.record_artifact(w, bblobs, b"beta only", "art-b", "text/plain")
    with beta.batch("b2", source="register", source_revision="r2", input_sha256="4" * 64, now=NOW):
        pass
    _register_rows(alpha)
    message = "intake:" + "6" * 64
    conn.execute("INSERT INTO ingest_deliveries VALUES ('alpha', ?, 'a/b', ?, 7, ?, 9, 'k', 1798329600)", (message, "a" * 40, "7" * 64))
    conn.execute("INSERT INTO ingest_nonces VALUES ('alpha', ?, ?, 'k', 1798329900)", ("n" * 22, message))
    conn.execute("INSERT INTO ingest_dead_letters VALUES ('m1', 'replay', 1, ?, 1798329600)", ("8" * 64,))
    return conn, bucket


class Base(unittest.TestCase):
    cipher = TestOnlyCipher(KEY)

    def setUp(self):
        self.conn, self.bucket = build_store()
        self.addCleanup(self.conn.close)
        self.snap = bk.snapshot(self.conn, self.bucket, self.cipher, created_at=NOW)
        self.target = mg.connect()
        self.addCleanup(self.target.close)
        self.target_bucket = bs.MemoryBucket()

    def restore(self, snap=None, identity=None, target=None, bucket=None):
        snap = snap or self.snap
        return bk.restore(snap, self.cipher, target or self.target, bucket or self.target_bucket,
                          expected_manifest_sha256=identity or self.snap.manifest_sha256)

    def forged(self, **changes):
        manifest = json.loads(json.dumps(self.snap.manifest))
        manifest.update(changes)
        return bk.Snapshot(manifest, bk._sha(bk._canonical(manifest)), self.snap.sealed)


class Drill(Base):
    def test_restore_reproduces_every_row_count_digest_and_blob(self):
        record = self.restore()
        self.assertEqual(record["tables"], EXPECTED_ROWS)
        self.assertEqual(record["snapshot_created_at"], self.snap.manifest["created_at"])
        self.assertEqual(record["blobs"], 4)  # alpha v1 quarantine + approved, alpha v2, beta
        self.assertEqual(mg.schema_digest(self.target), mg.schema_digest(self.conn))
        for table in bk.TABLES:
            self.assertEqual(bk._rows(self.target, table), bk._rows(self.conn, table), table)
        self.assertEqual(self.target_bucket.objects, self.bucket.objects)

    def test_restored_store_keeps_history_triggers_and_project_isolation(self):
        self.restore()
        alpha = md.ProjectStore(self.target, "alpha")
        self.assertEqual([d for _, d, _, _ in rights.history(alpha, "art-v1", "storage")], ["unknown", "granted"])
        self.assertEqual(rights.admission(alpha, "art-v1", "index").reasons,
                         ("artifact_not_approved:quarantine", "right_denied:index"))
        self.assertEqual(alpha.resolve_alias("register", "R-0002"), ("artifact", "art-v2"))
        self.assertEqual(register.resolve(alpha, "resources", "R-1"), "RES-1")
        (body,), = alpha.select("SELECT fields_json FROM register_resources WHERE project_id = ? AND resource_id = 'RES-1'")
        register_fields = json.loads(body)
        self.assertEqual((register_fields["licence"], register_fields["rights_status"], register_fields["status"]),
                         ("Unverified", "unknown", "inconclusive"))
        with self.assertRaises(sqlite3.IntegrityError):
            self.target.execute("UPDATE aliases SET entity_id = 'x'")
        with self.assertRaises(sqlite3.IntegrityError):
            self.target.execute("DELETE FROM receipts")
        self.assertIsNone(md.ProjectStore(self.target, "beta").artifact("art-v1"))
        entry = bs.ManifestEntry("alpha", "approved", hashlib.sha256(b"report v1").hexdigest(), 9)
        self.assertEqual(bs.BlobStore(self.target_bucket, "alpha").read(entry), b"report v1")
        with self.assertRaises(bs.BlobError):
            bs.BlobStore(self.target_bucket, "beta").read(entry)

    def test_recovery_time_is_measured(self):
        record = self.restore()
        self.assertGreater(record["recovery_seconds"], 0)
        self.assertLess(record["recovery_seconds"], 10)

    def test_the_manifest_carries_no_row_data_and_the_archive_no_plaintext(self):
        text = json.dumps(self.snap.manifest)
        for secret_ish in ("Revenue grew", "report v1", "R-0001", "CC-BY-4.0"):
            self.assertNotIn(secret_ish, text)
            self.assertNotIn(secret_ish.encode(), self.snap.sealed)

    def test_two_snapshots_of_the_same_store_have_identical_payload_digests(self):
        again = bk.snapshot(self.conn, self.bucket, self.cipher, created_at=NOW)
        self.assertEqual(again.manifest["payload_sha256"], self.snap.manifest["payload_sha256"])
        self.assertEqual(again.manifest["tables"], self.snap.manifest["tables"])


class Corruption(Base):
    def assertRefused(self, code, **kwargs):
        with self.assertRaises(bk.BackupError) as caught:
            self.restore(**kwargs)
        self.assertEqual(caught.exception.code, code)
        for table in bk.TABLES:
            exists = self.target.execute("SELECT 1 FROM sqlite_master WHERE name = ?", (table,)).fetchone()
            if exists:
                self.assertEqual(self.target.execute(f"SELECT count(*) FROM {table}").fetchone()[0], 0, table)
        self.assertEqual(self.target_bucket.objects, {})

    def test_a_flipped_archive_byte_fails(self):
        sealed = bytearray(self.snap.sealed)
        sealed[len(sealed) // 2] ^= 1
        self.assertRefused("sealed_digest_mismatch", snap=bk.Snapshot(self.snap.manifest, self.snap.manifest_sha256,
                                                                      bytes(sealed)))

    def test_a_truncated_archive_fails(self):
        self.assertRefused("sealed_digest_mismatch", snap=bk.Snapshot(self.snap.manifest, self.snap.manifest_sha256,
                                                                      self.snap.sealed[:-1]))

    def test_an_edited_manifest_fails_against_the_recorded_identity(self):
        tables = dict(self.snap.manifest["tables"], claims={"rows": 1, "sha256": "0" * 64})
        self.assertRefused("manifest_mismatch", snap=self.forged(tables=tables))

    def test_altered_bytes_with_a_consistent_new_manifest_fail_authentication(self):
        sealed = bytearray(self.snap.sealed)
        sealed[-1] ^= 1
        sealed = bytes(sealed)
        manifest = dict(self.snap.manifest, sealed_sha256=bk._sha(sealed))
        snap = bk.Snapshot(manifest, bk._sha(bk._canonical(manifest)), sealed)
        self.assertRefused("payload_unauthenticated", snap=snap, identity=snap.manifest_sha256)

    def test_a_resealed_payload_with_a_changed_row_fails_the_table_digest(self):
        # Someone holding the key changes a row and reseals, but the manifest's table digests are unchanged.
        payload = json.loads(self.cipher.open(self.snap.sealed))
        payload["tables"]["claims"]["rows"][0][2] = "Revenue doubled."
        raw = bk._canonical(payload)
        sealed = self.cipher.seal(raw)
        manifest = dict(self.snap.manifest, payload_sha256=bk._sha(raw), sealed_sha256=bk._sha(sealed),
                        sealed_bytes=len(sealed))
        snap = bk.Snapshot(manifest, bk._sha(bk._canonical(manifest)), sealed)
        self.assertRefused("table_digest_mismatch", snap=snap, identity=snap.manifest_sha256)

    def test_a_resealed_payload_with_a_changed_blob_fails_the_blob_digest(self):
        payload = json.loads(self.cipher.open(self.snap.sealed))
        key = sorted(payload["blobs"])[0]
        payload["blobs"][key] = "QUFB"  # base64 of "AAA"
        raw = bk._canonical(payload)
        sealed = self.cipher.seal(raw)
        manifest = dict(self.snap.manifest, payload_sha256=bk._sha(raw), sealed_sha256=bk._sha(sealed),
                        sealed_bytes=len(sealed))
        snap = bk.Snapshot(manifest, bk._sha(bk._canonical(manifest)), sealed)
        self.assertRefused("blob_digest_mismatch", snap=snap, identity=snap.manifest_sha256)

    def test_the_wrong_key_fails(self):
        self.cipher = TestOnlyCipher(b"w" * 32)
        self.assertRefused("payload_unauthenticated")

    def test_a_snapshot_from_another_schema_version_is_refused(self):
        snap = self.forged(migrations=self.snap.manifest["migrations"][:1])
        self.assertRefused("schema_version_mismatch", snap=snap, identity=snap.manifest_sha256)

    def test_restore_never_writes_into_a_non_empty_database_or_bucket(self):
        with self.assertRaises(bk.BackupError) as caught:
            self.restore(target=self.conn)
        self.assertEqual(caught.exception.code, "target_not_empty")
        key = self.snap.manifest["blobs"][-1]["key"]
        occupied = bs.MemoryBucket()
        occupied.objects[key] = self.bucket.objects[key]
        with self.assertRaises(bk.BackupError) as caught:
            self.restore(bucket=occupied)
        self.assertEqual(caught.exception.code, "target_not_empty")
        self.assertEqual(occupied.objects, {key: self.bucket.objects[key]})
        self.assertFalse(any(action == "put" for action, _ in occupied.log))
        self.assertEqual(self.target.execute("SELECT name FROM sqlite_master").fetchall(), [])

    def test_a_failed_blob_readback_rolls_back_schema_and_rows_before_retry(self):
        last_key = self.snap.manifest["blobs"][-1]["key"]
        self.target_bucket.corrupt_on_read.add(last_key)
        with self.assertRaises(bk.BackupError) as caught:
            self.restore()
        self.assertEqual(caught.exception.code, "restore_blob_readback_mismatch")
        self.assertEqual(self.target.execute("SELECT name FROM sqlite_master").fetchall(), [])
        self.assertIn(last_key, self.target_bucket.objects)
        fresh_bucket = bs.MemoryBucket()
        self.assertEqual(self.restore(bucket=fresh_bucket)["tables"], EXPECTED_ROWS)
        self.assertEqual(fresh_bucket.objects, self.bucket.objects)

    def test_approved_metadata_cannot_fall_back_to_quarantined_bytes(self):
        key = next(key for key in self.bucket.objects if "/approved/" in key)
        self.conn.execute("UPDATE artifacts SET storage_state = 'approved' WHERE artifact_id = 'art-v1'")
        approved = self.bucket.objects.pop(key)
        with self.assertRaises(bk.BackupError) as caught:
            bk.snapshot(self.conn, self.bucket, self.cipher, created_at=NOW)
        self.assertEqual(caught.exception.code, "source_blob_missing")
        self.bucket.objects[key] = approved
        snapshot = bk.snapshot(self.conn, self.bucket, self.cipher, created_at=NOW)
        self.assertEqual(self.restore(snap=snapshot, identity=snapshot.manifest_sha256)["blobs"], 4)

    def test_a_snapshot_refuses_a_store_with_missing_or_corrupt_blobs(self):
        key = sorted(self.bucket.objects)[0]
        self.bucket.corrupt_on_read.add(key)
        with self.assertRaises(bk.BackupError) as caught:
            bk.snapshot(self.conn, self.bucket, self.cipher, created_at=NOW)
        self.assertEqual(caught.exception.code, "source_blob_corrupt")
        self.bucket.corrupt_on_read.clear()
        beta_key = [k for k in self.bucket.objects if k.startswith("v1/beta/")][0]
        del self.bucket.objects[beta_key]
        with self.assertRaises(bk.BackupError) as caught:
            bk.snapshot(self.conn, self.bucket, self.cipher, created_at=NOW)
        self.assertEqual(caught.exception.code, "source_blob_missing")


if __name__ == "__main__":
    unittest.main()
