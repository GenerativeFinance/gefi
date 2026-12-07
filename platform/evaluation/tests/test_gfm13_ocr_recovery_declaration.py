"""JSON Schema integration runs in the existing dependency-equipped evaluation lane."""
import hashlib
import json
from pathlib import Path
import sys
import unittest
from jsonschema import Draft202012Validator

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services/quant-engine"))
from gefi_quant.trade_doc_ocr_recovery import VERSION, capture_review_packet


class OcrRecoveryDeclaration(unittest.TestCase):
    def test_declaration_example_and_original_evidence_pins(self):
        root = Path(__file__).resolve().parents[2] / "services/quant-engine"
        d = json.loads((root / "declarations" / (VERSION + ".json")).read_bytes())
        example = json.loads((root / "declarations" / (VERSION + "-example.json")).read_bytes())
        for schema in (d["inputSchema"], d["outputSchema"]):
            Draft202012Validator.check_schema(schema)
        Draft202012Validator(d["inputSchema"]).validate(example["input"])
        output = capture_review_packet(example["input"])
        self.assertEqual(output, example["output"])
        Draft202012Validator(d["outputSchema"]).validate(output)
        for pin in [d["producer"], *d["producer"]["dependencies"], d["evidence"]["historical"]]:
            self.assertEqual(hashlib.sha256((root.parents[1] / pin["path"]).read_bytes()).hexdigest(), pin["sha256"])

