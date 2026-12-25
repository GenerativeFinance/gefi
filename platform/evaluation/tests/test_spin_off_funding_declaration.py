"""GF-M25 spin-off-1.2.0 declaration held to its producer and to the unchanged 1.1.0 contract (#138)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.spin_off_funding import spin_off_separation_funding

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"


def read(name):
    return json.loads((DECLARATIONS / name).read_text())


class SpinOffFundingDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration, cls.parent = read("spin-off-1.2.0.json"), read("spin-off-1.1.0.json")
        cls.example = read("spin-off-1.2.0-example.json")
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))

    def test_every_pin_and_the_import_closure_are_current(self):
        producer, historical = self.declaration["producer"], self.declaration["evidence"]["historical"]
        pins = [producer, *producer["dependencies"],
                *(historical[k] for k in ("declaration", "protocol", "inputs", "observations"))]
        for pin in pins:
            with self.subTest(path=pin["path"]):
                self.assertEqual(sha256((PLATFORM / pin["path"]).read_bytes()).hexdigest(), pin["sha256"])
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"),
                                 str(PLATFORM / "services/quant-engine"), relative],
                                check=True, capture_output=True, text=True).stdout
        self.assertEqual({d["path"] for d in producer["dependencies"]},
                         {f"services/quant-engine/{p}" for p in json.loads(report)[relative]})
        pinned = {d["path"]: d["sha256"] for d in producer["dependencies"]}
        self.assertEqual(pinned[self.parent["producer"]["path"]], self.parent["producer"]["sha256"])

    def test_the_1_1_0_contract_is_embedded_unchanged(self):
        self.assertEqual(self.declaration["inputSchema"], self.parent["inputSchema"])
        old = self.parent["outputSchema"]
        self.assertEqual(self.declaration["outputSchema"]["$defs"]["perimeter110"],
                         {k: v for k, v in old.items() if k not in ("$schema", "$defs")})
        for key, schema in old["$defs"].items():
            self.assertEqual(self.declaration["outputSchema"]["$defs"][key], schema)

    def test_the_example_replays_and_conforms(self):
        self.inputs.validate(self.example["input"])
        self.outputs.validate(self.example["output"])
        self.assertEqual(spin_off_separation_funding(deepcopy(self.example["input"])), self.example["output"])
        self.assertEqual(self.example["output"]["spinOffPerimeter"]["spinOff"]["computationStatus"], "computed")
        # The worked perimeter: 82 allocated cash + 100 borrowed - 212 distributed.
        self.assertEqual(self.example["output"]["separationFunding"]["spin"]["openingFundingGapMinor"], str(212 - 82 - 100))

    def test_a_status_that_hides_the_gap_fails_the_schema(self):
        for change in (lambda o: o.update(computationStatus="computed"),
                       lambda o: o.update(computationStatus="blocked_funding"),
                       lambda o: o["separationFunding"]["spin"].update(openingFundingGapMinor="0"),
                       lambda o: o.update(experimentStatus="passed"),
                       lambda o: o["separationFunding"].pop("openingCashBasis")):
            forged = deepcopy(self.example["output"])
            change(forged)
            self.assertFalse(self.outputs.is_valid(forged))

    def test_an_unmapped_balance_reaches_the_top_level_status(self):
        c = deepcopy(self.example["input"])
        c["separation"]["spinOpeningCashMinor"] = "0"
        c["balanceSheet"]["lines"][0].update(method="unmapped", basis=None, parentDriver=None, spinDriver=None, parentMinor=None, spinMinor=None)
        self.inputs.validate(c)
        output = spin_off_separation_funding(c)
        self.outputs.validate(output)
        self.assertEqual(output["computationStatus"], "blocked_unmapped_balance")
        self.assertFalse(self.outputs.is_valid({**output, "computationStatus": "computed"}))
        # The status needs an unmapped line behind it.
        c["balanceSheet"] = None
        output = spin_off_separation_funding(c)
        self.outputs.validate(output)
        self.assertEqual(output["computationStatus"], "computed")
        self.assertFalse(self.outputs.is_valid({**output, "computationStatus": "blocked_unmapped_balance"}))


if __name__ == "__main__":
    unittest.main()
