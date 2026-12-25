"""GF-M09 vendor-risk-1.1.0 declaration held to its producer and the retained 1.0.0 outcomes (#122)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.vendor_risk_coverage import assess_vendors_with_coverage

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


class VendorRiskCoverageDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration, cls.example = read("vendor-risk-1.1.0.json"), read("vendor-risk-1.1.0-example.json")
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
        self.assertEqual(assess_vendors_with_coverage(deepcopy(self.example["input"])), self.example["output"])

    def test_forged_outputs_fail_the_schema(self):
        for change in (lambda o: o.update(modelVersion="vendor-risk-1.0.0"),
                       lambda o: o.update(assuranceStatements="vendor assured"),
                       lambda o: o["vendors"][0].pop("incidentCoverage"),
                       lambda o: o["vendors"][0]["incidentCoverage"].update(status="clean"),
                       lambda o: o["withheld"].update(evidenceObservedAfterAsOf=0)):
            forged = deepcopy(self.example["output"])
            change(forged)
            self.assertFalse(self.outputs.is_valid(forged))

    def test_the_example_shows_a_current_an_incomplete_and_a_missing_feed(self):
        self.assertEqual([v["components"]["operational"]["status"] for v in self.example["output"]["vendors"]],
                         ["current", "incomplete", "missing"])

    def test_a_composite_below_the_known_floor_conforms_as_null(self):
        case = deepcopy(self.example["input"])
        case["ruleSet"]["weights"] = {"financial": "1", "operational": "8", "cyber": "0", "concentration": "0"}
        case["incidentCoverage"] = []
        self.inputs.validate(case)
        output = assess_vendors_with_coverage(case)
        self.outputs.validate(output)
        # V1: financial 0.4 is the only current weighted component; one material incident puts the floor at (0.4+8*0.5)/9.
        self.assertEqual((output["vendors"][0]["compositeScore"], output["vendors"][0]["compositeBounds"]["lower"]),
                         (None, {"numerator": "22", "denominator": "45"}))
        self.assertEqual(output["materialChangeCases"][0]["reasons"], ["composite_not_computable"])

    def test_predecessor_outcomes_are_unchanged(self):
        kept, old = self.declaration["evidence"]["predecessor"], read("vendor-risk-1.0.0.json")["evidence"]
        self.assertEqual(kept["incidentReplayStudy"], old["incidentReplayStudy"]["finalAttempt"])
        self.assertEqual((kept["incidentReplayStudy"]["recordedStatus"], kept["reviewerCaseFixture"]["recordedStatus"]),
                         ("inconclusive", "failed"))


if __name__ == "__main__":
    unittest.main()
