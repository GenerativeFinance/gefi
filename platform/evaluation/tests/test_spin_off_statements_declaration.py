"""GF-M25 spin-off-statements-1.0.0 declaration held to its producer and to seeded inputs (#138).

Synthetic arithmetic only: no perimeter mapping, accounting policy or separation plan is approved.
"""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import random
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.cash import NumericalError
from gefi_quant.spin_off_statements import ITEMS, VERSION, spin_off_statements

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"


class SpinOffStatementsDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{VERSION}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{VERSION}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)
        cls.codes = {code for key, codes in cls.declaration["errors"].items() if key.endswith("Codes") for code in codes}

    def test_pins_match_the_files_and_the_import_closure(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{spin_off_statements.__module__}.{spin_off_statements.__name__}")
        for item in (producer, *producer["dependencies"], self.declaration["evidence"]["historical"]):
            self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"], item["path"])
        engine = PLATFORM / "services/quant-engine"
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(engine), relative],
                                check=True, capture_output=True, text=True).stdout
        self.assertEqual({d["path"] for d in producer["dependencies"]},
                         {f"services/quant-engine/{p}" for p in json.loads(report)[relative]})
        self.assertEqual(self.declaration["evidence"]["experimentStatus"], "not_run")

    def test_the_separation_input_is_the_110_contract(self):
        base = json.loads((DECLARATIONS / "spin-off-1.1.0.json").read_text())["inputSchema"]
        for key, schema in base["$defs"].items():
            self.assertEqual(self.declaration["inputSchema"]["$defs"][key], schema, key)

    def test_example_replays(self):
        self.assertTrue(self.inputs.is_valid(self.example["input"]))
        self.assertTrue(self.outputs.is_valid(self.example["output"]))
        self.assertEqual(spin_off_statements(deepcopy(self.example["input"])), self.example["output"])

    def test_every_status_conforms_and_every_refusal_is_declared(self):
        rng, seen, refused = random.Random(138), set(), set()
        names = ("0", "1", "25", "400", "9" * 18, "9" * 19, None)
        for _ in range(600):
            value = deepcopy(self.example["input"])
            for row in value["periodItems"]:
                for side in row:
                    for name in rng.sample(ITEMS, rng.choice((0, 0, 1, 2))):
                        row[side][name] = rng.choice(names)
            if rng.random() < 0.1:
                value["perimeter"]["balanceSheet"]["lines"][3]["method"] = "unmapped"
            if rng.random() < 0.05:
                value["perimeter"]["separation"]["periods"][0]["startDate"] = "2026-02-01"
            if rng.random() < 0.05:
                value["periodItems"].pop()
            if rng.random() < 0.3:
                value["periodItems"][-1]["spin"]["capitalSpendingMinor"] = "0"
            self.assertEqual([f"{list(e.path)} {e.message}" for e in self.inputs.iter_errors(value)], [])
            try:
                result = spin_off_statements(value)
            except NumericalError as error:
                refused.add(error.code)
                continue
            self.assertEqual([e.message for e in self.outputs.iter_errors(result)], [])
            seen.add(result["statementStatus"])
        self.assertEqual(seen, set(self.outputs.schema["properties"]["statementStatus"]["enum"]))
        self.assertLessEqual(refused, self.codes)
        self.assertLessEqual({"NEGATIVE_BALANCE", "PERIOD_ITEM_COUNT", "ROLL_FORWARD_GAP", "AMOUNT_RANGE"}, refused)

    def test_the_schema_refuses_unknown_missing_and_unbalanced_values(self):
        for change in (lambda v: v.update(extra=1), lambda v: v.pop("periodItems"),
                       lambda v: v["perimeter"].update(balanceSheet=None),
                       lambda v: v["periodItems"][0]["spin"].update(extra="0"),
                       lambda v: v["periodItems"][0]["spin"].pop("taxPaidMinor"),
                       lambda v: v["periodItems"][0]["spin"].update(taxPaidMinor="-1"),
                       lambda v: v["periodItems"][0]["spin"].update(taxPaidMinor=1)):
            value = deepcopy(self.example["input"])
            change(value)
            self.assertFalse(self.inputs.is_valid(value))
        for change in (lambda v: v.update(statementStatus="computed"), lambda v: v.update(periods=[]),
                       lambda v: v["periods"][0]["spin"]["closing"].update(balanceResidualMinor="1"),
                       lambda v: v.update(funding=None, statementStatus="computed"), lambda v: v.update(modelVersion="x")):
            value = deepcopy(self.example["output"])
            change(value)
            self.assertFalse(self.outputs.is_valid(value))


if __name__ == "__main__":
    unittest.main()
