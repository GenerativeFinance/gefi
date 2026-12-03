import hashlib
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]


class ComponentNoticeTests(unittest.TestCase):
    def test_pinned_source_texts_and_inventory_are_preserved_exactly(self):
        report = json.loads((ROOT / "compliance/fzkml-source.inventory.json").read_text())
        self.assertEqual(report["source"]["revision"], "1a8192fb1552ae4e124ef305841e81f540079d43")
        for record in report["retainedSourceRecords"]:
            content = (ROOT.parent / record["retainedPath"]).read_bytes()
            self.assertEqual(hashlib.sha256(content).hexdigest(), record["sha256"])
            self.assertEqual(len(content), record["bytes"])
        license_record = report["retainedSourceRecords"][0]
        self.assertEqual(license_record["sha256"], "c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4")

    def test_reported_wheel_provenance_is_not_local_distribution_approval(self):
        report = json.loads((ROOT / "compliance/fzkml-source.inventory.json").read_text())
        self.assertFalse(report["ownerEvidence"]["locallyInspectedWheelBytes"])
        self.assertEqual(report["distributionStatus"], "blocked")
        self.assertEqual(report["lockedRustDependencyRecordCount"], 123)
