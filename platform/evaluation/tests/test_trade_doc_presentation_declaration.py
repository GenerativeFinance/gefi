"""GF-M13 trade-doc-presentation-1.0.0 declaration held to its producer (#126)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.trade_doc_presentation import check_presentation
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


class TradeDocPresentationDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration, cls.example = read("trade-doc-presentation-1.0.0.json"), read("trade-doc-presentation-1.0.0-example.json")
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
        self.assertEqual(check_presentation(deepcopy(self.example["input"])), self.example["output"])

    def test_forged_outputs_fail_the_schema(self):
        for change in (lambda o: o.update(modelVersion="trade-doc-recon-1.0.0"),
                       lambda o: o.update(presentationStatus="no_discrepancy_detected"),
                       lambda o: o.update(presentationStatus="review_required"),
                       lambda o: o.update(discrepancies=[]),
                       lambda o: o.update(complianceDetermination="compliant"),
                       lambda o: o.update(exportStatus="approved"),
                       lambda o: next(f for f in o["fields"] if f["status"] == "review").update(status="accepted"),
                       lambda o: next(c for c in o["checks"] if c["check"] == "aggregateAmount").update(status="consistent"),
                       lambda o: next(c for c in o["checks"] if c["status"] == "review_required").update(status="consistent")):
            forged = deepcopy(self.example["output"])
            change(forged)
            self.assertFalse(self.outputs.is_valid(forged))

    def change(self, *edits):
        value = deepcopy(self.example["input"])
        for path, new in edits:
            target = value
            for key in path[:-1]:
                target = target[key]
            target[path[-1]] = new
        return value

    def raw(self, document, field, text):
        value = deepcopy(self.example["input"])
        row = next(d for d in value["documents"] if d["documentId"] == document)
        next(f for f in row["fields"] if f["field"] == field).update(rawValue=text, confidence="1")
        return value

    def test_every_outcome_conforms(self):
        clean = self.raw("inv-2", "amount", "USD 44,000.00")
        for document in clean["documents"]:
            for field in document["fields"]:
                field["confidence"] = "1"
        unread = deepcopy(clean)
        unread["documents"][1]["fields"][0]["rawValue"] = "sixty thousand"
        gap = deepcopy(clean)
        gap["calendar"]["coverageEnd"] = "2026-03-20"
        found = "discrepancies_found"
        cases = (("clean", clean, "no_discrepancy_detected"), ("unread", unread, "review_required"),
                 ("calendar gap", gap, "review_required"),
                 ("currencies", self.raw("inv-2", "amount", "EUR 44,000.00"), found),
                 ("late shipment", self.raw("bl-2", "shipmentDate", "2026-03-17"), found),
                 ("no shipments", self.change((("informationCutoff",), "2026-02-15")), found),
                 ("nothing received", self.change((("informationCutoff",), "2026-01-15")), found),
                 ("zero credit", self.raw("lc-1", "amount", "USD 0"), found),
                 ("partial", self.change((("credit", "presentationType"), "partial")), found),
                 ("one shipment only", self.change((("credit", "partialShipments"), "prohibited")), found),
                 ("business days", self.change((("credit", "presentationPeriod"), {"days": 0, "basis": "business"})), found))
        for name, value, status in cases:
            with self.subTest(name):
                self.inputs.validate(value)
                result = check_presentation(value)
                self.outputs.validate(result)
                self.assertEqual(result["presentationStatus"], status)
        proof = check_presentation(self.change((("requestedAssurance",), "proof_required")))
        self.outputs.validate(proof)
        self.assertEqual(proof["computationStatus"], "blocked")

    def test_the_schema_requires_one_credit_and_a_shipment_for_every_other_document(self):
        second = deepcopy(self.example["input"])
        second["documents"].append({**deepcopy(second["documents"][0]), "documentId": "lc-2"})
        absent = deepcopy(self.example["input"])
        absent["documents"].pop(0)
        for value in (second, absent, self.change((("documents", 0, "shipmentId"), "S1")),
                      self.change((("documents", 1, "shipmentId"), None))):
            self.assertFalse(self.inputs.is_valid(value))
            with self.assertRaises(NumericalError):
                check_presentation(value)

    def test_the_schema_stops_the_inputs_that_crash_the_producer(self):
        def crash(value, error):
            self.assertFalse(self.inputs.is_valid(value))
            with self.assertRaises(error):
                check_presentation(value)
        crash(self.change((("documents", 1, "shipmentId"), [])), TypeError)
        crash(self.change((("documents", 1, "fields", 0, "field"), {})), TypeError)
        for text in ("9999-12-20", "99991220", "20 DEC 9999"):
            crash(self.raw("bl-1", "shipmentDate", text), OverflowError)
        edge = self.raw("bl-1", "shipmentDate", "9998-12-31")
        edge["credit"]["presentationPeriod"]["days"] = 366
        crash(edge, OverflowError)
        business = self.raw("bl-1", "shipmentDate", "9999-12-31")
        business["credit"]["presentationPeriod"] = {"days": 5, "basis": "business"}
        business["calendar"].update(coverageStart="9990-01-01", coverageEnd="9999-12-31", holidays=[])
        crash(business, OverflowError)

    def test_the_last_admitted_shipment_year_does_not_overflow(self):
        value = self.raw("bl-1", "shipmentDate", "9997-12-31")
        value["credit"]["presentationPeriod"]["days"] = 366
        for basis in ("calendar", "business"):
            value["credit"]["presentationPeriod"]["basis"] = basis
            value["calendar"].update(coverageStart="9990-01-01", coverageEnd="9997-12-31", holidays=[])
            self.inputs.validate(value)
            self.outputs.validate(check_presentation(value))


if __name__ == "__main__":
    unittest.main()
