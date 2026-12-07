import copy
import hashlib
import json
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator

from gefi_quant.trade_doc_ocr_recovery import VERSION, capture_review_packet
from gefi_quant.cash import NumericalError

BOX = [0.1, 0.1, 0.8, 0.2]


def packet(score="0.95"):
    return {"lines": [{"line": "AMOUNT: USD 150", "confidence": score, "valueBox": BOX}],
            "labels": {"AMOUNT": "amount"}, "page": 1, "minConfidence": "0.9", "requestedAssurance": "none"}


class OcrRecovery(unittest.TestCase):
    def test_missing_confidence_requires_review_without_rewriting_input(self):
        c = packet()
        del c["lines"][0]["confidence"]
        original = copy.deepcopy(c)
        result = capture_review_packet(c)
        self.assertEqual(c, original)
        field, = result["fields"]
        self.assertIsNone(field["sourceConfidence"])
        self.assertIsNone(field["confidence"])
        self.assertEqual(field["reviewStatus"], "review_required")
        self.assertEqual(field["reviewReasons"], ["confidence_unavailable"])
        self.assertEqual((result["ocrExecution"], result["exportAction"]), ("not_run", "not_supported"))
        c["minConfidence"] = "0"
        self.assertEqual(capture_review_packet(c)["fields"][0]["reviewStatus"], "review_required")

    def test_missing_or_invalid_location_remains_unresolved(self):
        for box in (None, [0, 0, 2, 1], [1, 1, 0, 0], []):
            c = packet()
            c["lines"][0]["valueBox"] = box
            result = capture_review_packet(c)
            self.assertEqual(result["fields"], [])
            self.assertEqual(result["unresolved"], {"amount": "value_box_unavailable"})
        c = packet()
        del c["lines"][0]["valueBox"]
        self.assertEqual(capture_review_packet(c)["unresolved"], {"amount": "value_box_unavailable"})

    def test_confidence_comparison_uses_exact_source_not_rounded_display(self):
        field, = capture_review_packet(packet("0.899999999999"))["fields"]
        self.assertEqual(field["confidence"], "0.90000000")
        self.assertEqual(field["sourceConfidence"], "0.899999999999")
        self.assertEqual(field["reviewStatus"], "review_required")
        for score in ("0.9", "1", 1):
            self.assertEqual(capture_review_packet(packet(score))["fields"][0]["reviewStatus"], "confidence_gate_passed")
        c = packet("0")
        c["minConfidence"] = "0"
        self.assertEqual(capture_review_packet(c)["fields"][0]["reviewStatus"], "confidence_gate_passed")

    def test_invalid_confidence_never_becomes_a_pass(self):
        for score in (None, "NaN", "-0.1", "1.1", "1e-1000000000"):
            field, = capture_review_packet(packet(score))["fields"]
            self.assertIsNone(field["sourceConfidence"])
            self.assertEqual(field["reviewStatus"], "review_required")
        with self.assertRaises(NumericalError):
            capture_review_packet(packet(True))

    def test_duplicate_labels_and_erased_values_do_not_supply_evidence(self):
        c = packet()
        c["lines"].append(copy.deepcopy(c["lines"][0]))
        self.assertEqual(capture_review_packet(c)["unresolved"], {"amount": "label_ambiguous"})
        c = packet()
        c["lines"][0]["line"] = "AMOUNT: "
        self.assertEqual(capture_review_packet(c)["unresolved"], {"amount": "empty_value"})

    def test_invalid_configuration_and_page_boundaries(self):
        for key, value in (("page", 0), ("page", 1001), ("page", True), ("minConfidence", "-0.1"),
                           ("minConfidence", "1.1"), ("labels", {}), ("labels", {"AMOUNT": []}),
                           ("labels", {"AMOUNT": "amount", "TOTAL": "amount"}), ("lines", [{}])):
            c = packet()
            c[key] = value
            with self.subTest(key=key, value=value), self.assertRaises(NumericalError):
                capture_review_packet(c)
        for page in (1, 1000):
            c = packet()
            c["page"] = page
            self.assertEqual(capture_review_packet(c)["fields"][0]["source"]["page"], page)

    def test_declaration_example_and_original_evidence_pins(self):
        root = Path(__file__).resolve().parents[1]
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

    def test_proof_required_is_explicitly_blocked(self):
        c = packet()
        c["requestedAssurance"] = "proof_required"
        result = capture_review_packet(c)
        self.assertEqual((result["modelVersion"], result["computationStatus"], result["code"]),
                         (VERSION, "blocked", "UNSUPPORTED_CAPABILITY"))
        self.assertNotIn("fields", result)


if __name__ == "__main__":
    unittest.main()
