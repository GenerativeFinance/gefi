"""GF-M28 royalty-intangible-1.0.0 declaration held to its producer (#141)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.royalty_intangible import royalty_intangible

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


class RoyaltyIntangibleDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration, cls.example = read("royalty-intangible-1.0.0.json"), read("royalty-intangible-1.0.0-example.json")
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
        self.assertEqual(royalty_intangible(deepcopy(self.example["input"])), self.example["output"])

    def test_forged_outputs_fail_the_schema(self):
        for change in (lambda o: o.update(accountingApproval="approved"),
                       lambda o: o.update(permittedUse="financial_reporting"),
                       lambda o: o["limitations"].pop(),
                       lambda o: o["cases"].pop("downside"),
                       lambda o: o["cases"]["base"].update(indicativeFairValueMinor="-1")):
            forged = deepcopy(self.example["output"])
            change(forged)
            self.assertFalse(self.outputs.is_valid(forged))

    def test_the_example_matches_the_hand_calculation(self):
        # 8000/1.1 + 9680/1.21 = 168000/11 = 15272.72..., posted once.
        base = self.example["output"]["cases"]["base"]
        self.assertEqual((base["presentValueMinorExact"], base["indicativeFairValueMinor"]),
                         ({"numerator": "168000", "denominator": "11"}, "15273"))


if __name__ == "__main__":
    unittest.main()
