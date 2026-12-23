"""Manual check of the production AES-256-GCM cipher for intelligence store backups (GEFI-INT-04.05, #1624).

Not collected by the hosted Python lane, which discovers only `test_*.py` and refuses skipped tests. That lane's
`ci/requirements.lock` does not pin `cryptography`, and adding it is the CI owner's decision. Run it by hand from
`platform/ci` wherever `cryptography` is installed:

    python3 -m unittest tests.manual_intelligence_store_aes

Without `cryptography` it fails with an import error. It never skips, so a run that passes means the cipher really ran.
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import cryptography  # noqa: E402,F401  (fail loudly rather than skip)

from intelligence.store import backup as bk  # noqa: E402
from intelligence.store import blobstore as bs  # noqa: E402
from intelligence.store import migrate as mg  # noqa: E402
from tests.test_intelligence_store_backup import EXPECTED_ROWS, KEY, NOW, build_store  # noqa: E402


class AesGcm(unittest.TestCase):
    def test_round_trip_and_tamper_detection(self):
        cipher = bk.AesGcmCipher(KEY)
        sealed = cipher.seal(b"payload")
        self.assertEqual(cipher.open(sealed), b"payload")
        self.assertNotEqual(cipher.seal(b"payload"), sealed)  # fresh nonce
        with self.assertRaises(bk.BackupError) as caught:
            cipher.open(sealed[:-1] + bytes([sealed[-1] ^ 1]))
        self.assertEqual(caught.exception.code, "payload_unauthenticated")
        with self.assertRaises(bk.BackupError):
            bk.AesGcmCipher(b"short")

    def test_full_drill_with_aes(self):
        conn, bucket = build_store()
        self.addCleanup(conn.close)
        cipher = bk.AesGcmCipher(KEY)
        snap = bk.snapshot(conn, bucket, cipher, created_at=NOW)
        target = mg.connect()
        self.addCleanup(target.close)
        record = bk.restore(snap, cipher, target, bs.MemoryBucket(), expected_manifest_sha256=snap.manifest_sha256)
        self.assertEqual(record["tables"], EXPECTED_ROWS)


if __name__ == "__main__":
    unittest.main()
