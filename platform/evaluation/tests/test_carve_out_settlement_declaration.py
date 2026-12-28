"""GF-M26 carve-out-1.2.0 declaration held to its producer and its two unchanged components (#139)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.carve_out_settlement import carve_out_settlement_path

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


class CarveOutSettlementDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration, cls.example = read("carve-out-1.2.0.json"), read("carve-out-1.2.0-example.json")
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
        self.assertEqual(carve_out_settlement_path(deepcopy(self.example["input"])), self.example["output"])

    def test_forged_outputs_fail_the_schema(self):
        for change in (lambda o: o.update(computationStatus="computed"),
                       lambda o: o.update(computationStatus="blocked_funding"),
                       lambda o: o.update(accrualBasis=None),
                       lambda o: o.update(experimentStatus="passed"),
                       lambda o: o["monthlyBridge"]["months"][0].update(accrualToCashResidualMinor="1")):
            forged = deepcopy(self.example["output"])
            change(forged)
            self.assertFalse(self.outputs.is_valid(forged))

    def test_component_contracts_are_embedded_unchanged(self):
        definitions = self.declaration["outputSchema"]["$defs"]
        for name, key in (("carve-out-1.1.0", "bridge110"), ("carve-out-intercompany-1.0.0", "intercompany100")):
            component = read(f"{name}.json")
            self.assertEqual(definitions[key], {k: v for k, v in component["outputSchema"].items()
                                                if k not in ("$schema", "$defs")})
            for definition, schema in component["outputSchema"]["$defs"].items():
                self.assertEqual(definitions[definition], schema)
            pinned = {d["path"]: d["sha256"] for d in self.declaration["producer"]["dependencies"]}
            self.assertEqual(pinned[component["producer"]["path"]], component["producer"]["sha256"])

    def test_every_status_conforms(self):
        value = deepcopy(self.example["input"])
        seen = set()
        for change in (lambda c: None,
                       lambda c: c.update(intercompany=None),
                       lambda c: c["separation"].update(spinOpeningCashMinor="1"),
                       lambda c: c.update(dependencies=[]),
                       lambda c: c.update(intercompany={**self.example["input"]["intercompany"], "balances": [
                           {**self.example["input"]["intercompany"]["balances"][0], "treatment": "unresolved"}]}),
                       lambda c: c["monthlyBridge"]["periods"][1]["closingBalances"].update(inventoryMinor=None),
                       lambda c: c.update(monthlyBridge=None),
                       lambda c: c["ledgerLines"][0].update(perimeter="unmapped")):
            change(value)
            self.inputs.validate(value)
            result = carve_out_settlement_path(deepcopy(value))
            self.outputs.validate(result)
            if result["computationStatus"] in ("blocked_missing_balance", "computed_with_unresolved_intercompany"):
                self.assertFalse(self.outputs.is_valid({**result, "computationStatus": "computed"}))
            else:
                for status in ("blocked_missing_balance", "computed_with_unresolved_intercompany"):
                    self.assertFalse(self.outputs.is_valid({**result, "computationStatus": status}))
            seen.add(result["computationStatus"])
        self.assertEqual(seen, set(self.declaration["outputSchema"]["properties"]["computationStatus"]["enum"]))


if __name__ == "__main__":
    unittest.main()
