"""UI public extracts remain complete outputs of accepted, unchanged GF-M44 code."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import sys
import unittest

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / "services/quant-engine"
WEB = PLATFORM / "apps/web"
sys.path[:0] = [str(ENGINE), str(ENGINE / "tests")]
from gefi_quant.renewable import renewable_v1_1
from gefi_quant.renewable_ppa_project import renewable_ppa_project
from jsonschema import Draft202012Validator, FormatChecker


class RenewableResultViewReferences(unittest.TestCase):
    def test_all_display_artifacts_replay_the_complete_accepted_output(self):
        manifest = json.loads((WEB / "src/lib/m8/renewable-result-manifest.json").read_bytes())
        declaration = json.loads((ENGINE / "declarations/renewable-1.1.0.json").read_bytes())
        schema = Draft202012Validator(declaration["outputSchema"], format_checker=FormatChecker())
        count = {"renewable-1.1.0": 0, "renewable-ppa-project-1.0.0": 0}
        for item in manifest["cases"]:
            with self.subTest(case=item["id"]):
                path = WEB / "public" / item["asset"].lstrip("/")
                self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), item["sha256"])
                record = json.loads(path.read_bytes())
                supplied = deepcopy(record["input"])
                producer = renewable_v1_1 if record["version"] == "renewable-1.1.0" else renewable_ppa_project
                self.assertEqual(producer(supplied), record["output"])
                self.assertEqual(supplied, record["input"])
                if record["version"] == "renewable-1.1.0":
                    schema.validate(record["output"])
                count[record["version"]] += 1
        self.assertEqual(count, {"renewable-1.1.0": 6, "renewable-ppa-project-1.0.0": 2})

    def test_PPA_copies_keep_the_separate_original_receipt_and_execution_identity(self):
        path = ENGINE / "tests/reference_studies/renewable-ppa-project-2026-12-07-observed.json"
        receipt = json.loads(path.read_bytes())
        manifest = json.loads((WEB / "src/lib/m8/renewable-result-manifest.json").read_bytes())
        self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), "f3bd35367d460440bed688dcefa65e6f429d904d3ffab5a941ecf67dd9d2f1f2")
        for case in receipt["cases"]:
            item = next(c for c in manifest["cases"] if c["id"] == "ppa-"+case["id"])
            record = json.loads((WEB / "public" / item["asset"].lstrip("/")).read_bytes())
            self.assertEqual((record["input"], record["output"]), (case["input"], case["observed"]))
            self.assertEqual(record["executionSourceRevision"], receipt["sourceRevision"])
            self.assertEqual(record["source"]["revision"], "c87e591889e6e1a9805178cbcc586143b21643bb")


if __name__ == "__main__":
    unittest.main()
