"""GF-M13 trade-doc-recon-1.0.0 declaration held to its producer (#126)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.trade_doc_recon import reconcile_documents
from gefi_quant.cash import NumericalError

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"


def read(name):
    return json.loads((QUANT / "declarations" / name).read_text())


def pins(value):
    """Every {path, sha256} object anywhere in the producer and evidence blocks."""
    if isinstance(value, dict):
        if {"path", "sha256"} <= set(value):
            yield value
        value = list(value.values())
    if isinstance(value, list):
        for item in value:
            yield from pins(item)


class TradeDocReconDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration, cls.example = read("trade-doc-recon-1.0.0.json"), read("trade-doc-recon-1.0.0-example.json")
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))

    def test_every_pin_and_the_import_closure_are_current(self):
        producer = self.declaration["producer"]
        for pin in pins([producer, self.declaration["evidence"]]):
            with self.subTest(path=pin["path"]):
                self.assertEqual(sha256((PLATFORM / pin["path"]).read_bytes()).hexdigest(), pin["sha256"])
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(QUANT), relative],
                                check=True, capture_output=True, text=True).stdout
        self.assertEqual({d["path"] for d in producer["dependencies"]},
                         {f"services/quant-engine/{p}" for p in json.loads(report)[relative]})

    def test_the_example_replays_and_conforms(self):
        self.inputs.validate(self.example["input"])
        self.outputs.validate(self.example["output"])
        self.assertEqual(reconcile_documents(deepcopy(self.example["input"])), self.example["output"])

    def test_forged_outputs_fail_the_schema(self):
        for change in (lambda o: o.update(modelVersion="trade-document-review-1.0.0"),
                       lambda o: o.update(bundleStatus="no_discrepancy_detected"),
                       lambda o: o.update(bundleStatus="review_required"),
                       lambda o: o.update(discrepancies=[]),
                       lambda o: o.update(complianceDetermination="compliant"),
                       lambda o: o.update(exportStatus="approved"),
                       lambda o: next(f for f in o["fields"] if f["status"] == "review").update(status="accepted"),
                       lambda o: next(c for c in o["checks"] if c["status"] == "review_required").update(status="consistent")):
            forged = deepcopy(self.example["output"])
            change(forged)
            self.assertFalse(self.outputs.is_valid(forged))

    def test_every_outcome_conforms(self):
        late = deepcopy(self.example["input"])
        late["informationCutoff"] = "2026-02-15"
        clean = deepcopy(self.example["input"])
        for document in clean["documents"]:
            for field in document["fields"]:
                field["confidence"] = "1"
                if field["rawValue"] == "USD 106,000.00":
                    field["rawValue"] = "USD 100,000.00"
        mixed = deepcopy(clean)
        mixed["documents"][0]["fields"][0]["rawValue"] = "EUR 100,000.00"
        unread = deepcopy(clean)
        unread["documents"][0]["fields"][0]["rawValue"] = "03/04/2026"
        for name, value, status in (("late", late, "discrepancies_found"), ("clean", clean, "no_discrepancy_detected"),
                                    ("mixed", mixed, "discrepancies_found"), ("unread", unread, "review_required")):
            with self.subTest(name):
                self.inputs.validate(value)
                result = reconcile_documents(value)
                self.outputs.validate(result)
                self.assertEqual(result["bundleStatus"], status)
        proof = reconcile_documents({**self.example["input"], "requestedAssurance": "proof_required"})
        self.outputs.validate(proof)
        self.assertEqual(proof["computationStatus"], "blocked")

    def test_a_check_must_compare_fields_of_one_kind_with_its_own_tolerance(self):
        amount, days = {"lower": "0", "upper": "0"}, {"days": 0}
        for change in ({"type": "not_after", "tolerance": days}, {"type": "equal", "tolerance": amount},
                       {"type": "within_tolerance", "tolerance": None},
                       {"right": {"documentType": "letter_of_credit", "field": "quantity"}}):
            value = deepcopy(self.example["input"])
            value["ruleSet"]["checks"][0].update(change)
            with self.subTest(change=change):
                self.assertFalse(self.inputs.is_valid(value))
                with self.assertRaises(NumericalError):
                    reconcile_documents(value)

    def test_the_schema_stops_the_input_that_crashes_the_producer(self):
        def field(c): c["documents"][0]["fields"][0]["field"] = {}
        def left(c): c["ruleSet"]["checks"][0]["left"]["field"] = []
        def kind(c): c["ruleSet"]["checks"][0]["type"] = {}
        for change in (field, left, kind):
            value = deepcopy(self.example["input"])
            change(value)
            with self.subTest(change.__name__):
                self.assertFalse(self.inputs.is_valid(value))
                with self.assertRaises(TypeError):
                    reconcile_documents(value)


if __name__ == "__main__":
    unittest.main()
