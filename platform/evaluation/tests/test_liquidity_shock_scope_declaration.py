"""GF-M07 liquidity-stress-1.1.0 declaration held to its producer and the unchanged 1.0.0 ladder (#120)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.liquidity_shock_scope import scoped_liquidity_stress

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


class LiquidityShockScopeDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration, cls.example = read("liquidity-stress-1.1.0.json"), read("liquidity-stress-1.1.0-example.json")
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
        self.assertEqual(scoped_liquidity_stress(deepcopy(self.example["input"])), self.example["output"])

    def test_forged_outputs_fail_the_schema(self):
        for change in (lambda o: o.update(modelVersion="liquidity-stress-1.0.0"),
                       lambda o: o.update(scope="regional"),
                       lambda o: o["scopeComparison"].pop(),
                       lambda o: o["scopeComparison"].reverse(),
                       lambda o: o["regulatory"].update(LCR="1.2")):
            forged = deepcopy(self.example["output"])
            change(forged)
            self.assertFalse(self.outputs.is_valid(forged))

    def test_the_example_separates_the_scopes(self):
        output = self.example["output"]
        self.assertEqual([(r["scope"], r["daysCovered"], r["closingFreeMinor"]) for r in output["scopeComparison"]],
                         [("unstressed", 4, "110"), ("idiosyncratic", 4, "46"), ("market_wide", 4, "55"), ("combined", 1, "100")])

    def test_predecessor_evidence_is_unchanged(self):
        kept, old = self.declaration["evidence"]["predecessor"], read("liquidity-stress-1.0.0.json")
        self.assertEqual({k: v for k, v in kept.items() if k != "version"}, {k: old["evidence"][k] for k in kept if k != "version"})
        pinned = {d["path"]: d["sha256"] for d in self.declaration["producer"]["dependencies"]}
        self.assertEqual(pinned[old["producer"]["path"]], old["producer"]["sha256"])


if __name__ == "__main__":
    unittest.main()
