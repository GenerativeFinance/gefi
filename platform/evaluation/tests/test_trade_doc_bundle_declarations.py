"""GF-M13 trade-doc-bundle declarations, with and without confidence, held to their producer (#126)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.trade_doc_bundle import check_bundle
from gefi_quant.trade_doc_bundle import check_bundle_with_extraction_confidence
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


class TradeDocBundleDeclaration(unittest.TestCase):
    version, entry = "trade-doc-bundle-1.0.0", staticmethod(check_bundle)

    @classmethod
    def setUpClass(cls):
        cls.declaration, cls.example = read(f"{cls.version}.json"), read(f"{cls.version}-example.json")
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))

    def run_producer(self, value):
        return self.entry(value)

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
        self.assertEqual(self.run_producer(deepcopy(self.example["input"])), self.example["output"])

    def test_forged_outputs_fail_the_schema(self):
        for change in (lambda o: o.update(modelVersion="trade-doc-recon-1.0.0"),
                       lambda o: o.update(bundleStatus="no_integrity_issue_detected"),
                       lambda o: o.update(bundleStatus="review_required"),
                       lambda o: o["counts"].update(issues=0),
                       lambda o: o.update(screening="passed"),
                       lambda o: o.update(exportStatus="approved"),
                       lambda o: next(c for c in o["partyChecks"] if c["status"] == "review_required").update(status="accepted"),
                       lambda o: next(x for x in o["screeningReferences"] if x["status"] == "rejected").update(status="accepted_reference")):
            forged = deepcopy(self.example["output"])
            change(forged)
            self.assertFalse(self.outputs.is_valid(forged))

    def test_every_outcome_conforms(self):
        def base():
            """The example with its pages, names and references put right."""
            value = deepcopy(self.example["input"])
            for document in value["documents"]:
                document["receivedPages"] = list(document["pageManifest"])
            value["documents"][0]["fields"][0]["rawValue"] = "Ivanov Trading"
            value["screeningReferences"].pop()
            for document in value["documents"]:
                for field in document["fields"]:
                    if "confidence" in field:
                        field["confidence"] = "1"
            return value
        def raw(text): return lambda v: v["documents"][0]["fields"][0].update(rawValue=text)
        def pages(*order): return lambda v: v["documents"][0].update(receivedPages=[f"inv:p{n}" for n in order])
        def cite(source, version): return lambda v: v["screeningReferences"][0].update(sourceId=source, version=version)
        issue, review = "integrity_issues_found", "review_required"
        cases = ((lambda v: None, "no_integrity_issue_detected"), (raw("Petrov"), issue), (raw("Сидоров"), review),
                 (raw("Иванов Трейдинг"), review), (raw("Петров Экспорт"), review), (raw("LTD"), review),
                 (pages(1, 3, 2), issue), (pages(2, 3, 1), issue), (pages(1, 2), issue),
                 (cite("none", "x"), issue), (cite("UN-SC", "x"), issue), (cite("UN-SC", "2026-04"), issue),
                 (cite("OFAC-SDN", "v77"), issue), (lambda v: v["documents"][0]["fields"].clear(), review),
                 (lambda v: v.update(informationCutoff="2026-01-01"), issue),
                 (lambda v: v.update(informationCutoff="2026-01-01", screeningReferences=[]), review))
        for number, (change, status) in enumerate(cases):
            value = base()
            change(value)
            with self.subTest(case=number):
                self.inputs.validate(value)
                result = self.run_producer(value)
                self.outputs.validate(result)
                self.assertEqual(result["bundleStatus"], status)
        proof = self.run_producer({**base(), "requestedAssurance": "proof_required"})
        self.outputs.validate(proof)
        self.assertEqual(proof["computationStatus"], "blocked")

    def test_the_schema_stops_the_input_that_crashes_the_producer(self):
        def field(v): v["documents"][0]["fields"][0]["field"] = []
        def party(v): v["partyChecks"][0]["left"]["field"] = {}
        def document(v): v["partyChecks"][0]["left"]["documentId"] = []
        for change in (field, party, document):
            value = deepcopy(self.example["input"])
            change(value)
            with self.subTest(change.__name__):
                self.assertFalse(self.inputs.is_valid(value))
                with self.assertRaises(TypeError):
                    self.run_producer(value)

    def test_a_party_check_names_party_fields_only(self):
        value = deepcopy(self.example["input"])
        value["partyChecks"][0]["left"]["field"] = "amount"
        self.assertFalse(self.inputs.is_valid(value))
        with self.assertRaises(NumericalError):
            self.run_producer(value)


class TradeDocBundleConfidenceDeclaration(TradeDocBundleDeclaration):
    version, entry = "trade-doc-bundle-confidence-1.0.0", staticmethod(check_bundle_with_extraction_confidence)

    def test_missing_and_low_confidence_go_to_review(self):
        reasons = {(f["documentId"], f["field"]): f["reviewReasons"] for f in self.example["output"]["fields"]}
        self.assertEqual(reasons["inv-1", "applicant"], ["extraction_confidence_unavailable"])
        self.assertEqual(reasons["lc-1", "applicant"], ["extraction_confidence_below_threshold"])
        forged = deepcopy(self.example["output"])
        next(f for f in forged["fields"] if f["extractionConfidence"] is None).update(status="source_verified", reviewReasons=[])
        self.assertFalse(self.outputs.is_valid(forged))

    def test_the_two_versions_do_not_accept_each_others_input(self):
        plain = read("trade-doc-bundle-1.0.0-example.json")["input"]
        self.assertFalse(self.inputs.is_valid(plain))
        with self.assertRaises(NumericalError):
            self.run_producer(plain)
        with self.assertRaises(NumericalError):
            check_bundle(self.example["input"])


if __name__ == "__main__":
    unittest.main()
