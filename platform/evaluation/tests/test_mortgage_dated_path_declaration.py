"""GF-M08 mortgage-hazard-1.1.0 declaration held to its producer and the failed 1.0.0 study (#121)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.mortgage_dated_path import project_mortgage_path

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


class MortgageDatedPathDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration, cls.example = read("mortgage-hazard-1.1.0.json"), read("mortgage-hazard-1.1.0-example.json")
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
        self.assertEqual(project_mortgage_path(deepcopy(self.example["input"])), self.example["output"])

    def test_forged_outputs_fail_the_schema(self):
        for change in (lambda o: o.update(modelVersion="mortgage-hazard-1.0.0"),
                       lambda o: o.update(experimentStatus="passed"),
                       lambda o: o["terminal"].update(massConserved=False),
                       lambda o: o["periods"][0].pop("calendarMonth"),
                       lambda o: o.update(servicingActions="foreclose")):
            forged = deepcopy(self.example["output"])
            change(forged)
            self.assertFalse(self.outputs.is_valid(forged))

    def test_the_failed_predecessor_study_stays_failed(self):
        predecessor = self.declaration["evidence"]["predecessor"]
        self.assertEqual(predecessor["finalOutcome"], "failed")
        self.assertEqual(predecessor["finalOutcome"], read("mortgage-hazard-1.0.0.json")["evidence"]["finalOutcome"])
        self.assertEqual(self.declaration["evidence"]["experimentStatus"], "not_run")


if __name__ == "__main__":
    unittest.main()
