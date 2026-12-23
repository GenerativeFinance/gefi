"""GF-M39 fund-cash-scenarios-1.0.0 declaration held to its producer (#151)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.fund_cash_scenarios import fund_cash_scenarios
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


class FundCashScenariosDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration, cls.example = read("fund-cash-scenarios-1.0.0.json"), read("fund-cash-scenarios-1.0.0-example.json")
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
        self.assertEqual(fund_cash_scenarios(deepcopy(self.example["input"])), self.example["output"])

    def test_forged_outputs_fail_the_schema(self):
        for change in (lambda o: o.update(modelVersion="fund-cash-1.0.0"),
                       lambda o: o.update(mode="deterministic"),
                       lambda o: o["scenarios"][0].update(status="infeasible_shifted_plan"),
                       lambda o: o["generator"].update(modulus="2^32"),
                       lambda o: o.update(callNotices="issued")):
            forged = deepcopy(self.example["output"])
            change(forged)
            self.assertFalse(self.outputs.is_valid(forged))

    def test_every_retained_study_case_conforms(self):
        study = json.loads((QUANT / "tests/reference_studies/fund-cash-scenarios-2026-12-04-inputs.json").read_text())
        computed = 0
        for case in study["cases"]:
            with self.subTest(case=case["id"]):
                try:
                    output = fund_cash_scenarios(deepcopy(case["input"]))
                except NumericalError:
                    continue
                self.inputs.validate(case["input"])
                self.outputs.validate(output)
                computed += 1
        self.assertGreaterEqual(computed, 4)

    def test_timing_belongs_to_the_seeded_mode_only(self):
        for change in ({"mode": "deterministic"}, {"timing": None}):
            self.assertFalse(self.inputs.is_valid({**self.example["input"], **change}))


if __name__ == "__main__":
    unittest.main()
