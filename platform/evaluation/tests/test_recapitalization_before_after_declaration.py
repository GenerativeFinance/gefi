"""GF-M27 recapitalization-before-after-1.0.0 declaration held to its producer (#140)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.recapitalization_before_after import recapitalization_before_after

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


class RecapitalizationBeforeAfterDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration, cls.example = read("recapitalization-before-after-1.0.0.json"), read("recapitalization-before-after-1.0.0-example.json")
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
        self.assertEqual(recapitalization_before_after(deepcopy(self.example["input"])), self.example["output"])

    def test_forged_outputs_fail_the_schema(self):
        for change in (lambda o: o.update(modelVersion="recapitalization-1.1.0"),
                       lambda o: o.update(comparison=None),
                       lambda o: o["comparison"]["netDebtBridge"].update(residualMinor="1"),
                       lambda o: o.update(unfundedSides=["before"]),
                       lambda o: o.update(coverageDefinition="covenant")):
            forged = deepcopy(self.example["output"])
            change(forged)
            self.assertFalse(self.outputs.is_valid(forged))

    def test_the_unchanged_refinancing_and_debt_producers_are_pinned(self):
        old = read("recapitalization-1.1.0.json")["producer"]
        pinned = self.declaration["producer"]["dependencies"]
        for path, digest in [(old["path"], old["sha256"])] + [(d["path"], d["sha256"]) for d in old["dependencies"]]:
            self.assertIn({"path": path, "sha256": digest}, pinned)


if __name__ == "__main__":
    unittest.main()
