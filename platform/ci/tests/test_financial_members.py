import hashlib
import json
from pathlib import Path
import shutil
import tempfile
import unittest

import financial_members as members


class FinancialMembersTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.src = Path(folder.name) / "src"
        self.dst = Path(folder.name) / "dst"
        (self.src / "gfm-admissions").mkdir(parents=True)
        for name in members.FIXED:
            (self.src / name).write_bytes(b"{}")
        (self.src / "provenance.json").write_text(json.dumps({"source_sha": "a" * 40}))

        def receipt(stem):
            (self.src / (stem + ".json")).write_bytes(b"{}")
            return {"artifact": {"id": stem, "bytes": 2, "sha256": hashlib.sha256(b"{}").hexdigest()}}

        summary = {
            "status": "passed", "sourceRevision": "a" * 40,
            "modelReferenceStudies": [{"profile": "demo", "receipt": receipt("owner-model-study-demo")}],
            "ownerStudies": [{"profile": profile, "receipt": receipt(stem)} for profile, stem in members.QUEUES.items()],
            "gfmExperiments": [{"experimentId": "GF-M17", "receipt": receipt("gfm-experiment-GF-M17")}],
            "gfmAdmissions": [{"experimentId": "GF-M17", "file": "gfm-admissions/GF-M17.json",
                               **receipt("gfm-admissions/GF-M17")["artifact"]}],
        }
        (self.src / "summary.json").write_text(json.dumps(summary))
        shutil.copytree(self.src, self.dst)
        (self.src / "local-only.tmp").write_bytes(b"temporary")
        self.expected = members.snapshot(self.src)

    def test_exact_delivery_excludes_producer_scratch(self):
        self.assertEqual(len(self.expected), 12)
        members.verify(self.dst, self.expected)
        (self.dst / "extra.json").write_bytes(b"{}")
        with self.assertRaisesRegex(ValueError, "unexpected"):
            members.verify(self.dst, self.expected)

    def test_projection_change_and_missing_study(self):
        projection = self.dst / "receipt-status-projection.json"
        projection.write_bytes(b"[]")
        with self.assertRaisesRegex(ValueError, "changed member"):
            members.verify(self.dst, self.expected)
        projection.write_bytes(b"{}")
        (self.dst / "owner-model-study-demo.json").unlink()
        with self.assertRaisesRegex(ValueError, "missing"):
            members.verify(self.dst, self.expected)

    def test_preupload_receipt_and_undeclared_profile(self):
        (self.src / "owner-queue.json").write_bytes(b"[]")
        with self.assertRaisesRegex(ValueError, "receipt mismatch"):
            members.snapshot(self.src)
        (self.src / "owner-queue.json").write_bytes(b"{}")
        (self.src / "owner-model-study-old.json").write_bytes(b"{}")
        with self.assertRaisesRegex(ValueError, "unexpected"):
            members.snapshot(self.src)
