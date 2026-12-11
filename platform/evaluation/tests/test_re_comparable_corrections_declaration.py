"""GF-M46 re-underwriting-comparables-1.1.0 declaration held to its producer, the unchanged 1.0.0 contract and a
hand-derived correction case (#158). Synthetic comparables only; no rights, provenance or holdout are claimed."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
sys.path.insert(0, str(QUANT))
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.real_estate_comparable_corrections import (  # noqa: E402
    VERSION, underwrite_acquisition_comparable_corrections as corrected)
from gefi_quant.real_estate_comparables import underwrite_acquisition_comparables  # noqa: E402

DECLARATIONS = QUANT / "declarations"
BASE = "re-underwriting-comparables-1.0.0"


class ReComparableCorrectionsDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{VERSION}.json").read_text())
        cls.base = json.loads((DECLARATIONS / f"{BASE}.json").read_text())
        cls.base_example = json.loads((DECLARATIONS / f"{BASE}-example.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{VERSION}-example.json").read_text())
        cls.inputs = Draft202012Validator(cls.declaration["inputSchema"])
        cls.outputs = Draft202012Validator(cls.declaration["outputSchema"])
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)
        errors = cls.declaration["errors"]
        cls.codes = (set(errors["modelCodes"]) | set(errors["comparablesCodes"]) | set(errors["innerProducerCodes"])
                     | set(errors["sharedCodes"]))

    def errors(self, validator, value):
        return list(validator.iter_errors(value))

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"]),
                         ("unsupported_complete_workload", "deterministic"))
        self.assertEqual(self.declaration["evidence"]["revised"]["experimentStatus"], "not_run")
        self.assertEqual((self.declaration["experimentId"], self.declaration["modelDefinitionId"]),
                         (self.base["experimentId"], self.base["modelDefinitionId"]))

    def test_producer_and_historical_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{corrected.__module__}.{corrected.__name__}")
        self.assertEqual((producer["version"], producer["modelVersionId"]), (VERSION, VERSION.replace(".", "_")))
        self.assertNotEqual(producer["module"], self.base["producer"]["module"])
        historical = self.declaration["evidence"]["historical"]
        self.assertEqual(historical["version"], BASE)
        for item in (producer, *producer["dependencies"], historical["declaration"], historical["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])

    def test_dependencies_are_the_import_closure_and_pin_the_1_0_0_producer(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(QUANT), relative],
                                check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        pins = {d["path"]: d["sha256"] for d in producer["dependencies"]}
        self.assertEqual(set(pins), closure)
        self.assertEqual(pins[self.base["producer"]["path"]], self.base["producer"]["sha256"])

    def test_1_0_0_contract_is_embedded_verbatim(self):
        base_in, new_in = self.base["inputSchema"], self.declaration["inputSchema"]
        self.assertEqual(new_in["$defs"], base_in["$defs"])
        for key in ("acquisition", "requestedAssurance"):
            self.assertEqual(new_in["properties"][key], base_in["properties"][key])
        base_item = base_in["properties"]["market"]["properties"]["comparables"]["items"]
        new_item = new_in["properties"]["market"]["properties"]["comparables"]["items"]
        self.assertEqual({k: v for k, v in new_item["properties"].items() if k != "supersedes"},
                         base_item["properties"])
        self.assertEqual(new_item["required"], base_item["required"])
        base_out, new_out = self.base["outputSchema"], self.declaration["outputSchema"]
        self.assertEqual(new_out["$defs"]["comparables100"],
                         {k: v for k, v in base_out.items() if k not in ("$schema", "$defs")})
        for key, schema in base_out["$defs"].items():
            self.assertEqual(new_out["$defs"][key], schema, key)

    def test_1_0_0_example_through_1_1_0_embeds_the_1_0_0_output(self):
        value = deepcopy(self.base_example["input"])
        self.assertEqual(self.errors(self.inputs, value), [])
        result = corrected(deepcopy(value))
        self.assertEqual(result["comparables"], self.base_example["output"])
        self.assertEqual((result["corrections"], result["supersededComparables"]), ([], []))
        self.assertEqual(self.errors(self.outputs, result), [])

    def test_example_replays_and_retains_the_superseded_original(self):
        value, expected = self.example["input"], self.example["output"]
        self.assertEqual(self.errors(self.inputs, value), [])
        self.assertEqual(self.errors(self.outputs, expected), [])
        self.assertEqual(corrected(deepcopy(value)), expected)
        rows = {r["id"]: r for r in value["market"]["comparables"]}
        retained = expected["supersededComparables"]
        self.assertEqual([(r["id"], r["supersededBy"]) for r in retained], [("C", "C-corrected")])
        self.assertEqual(retained[0]["original"], rows["C"])
        # The embedded result is exactly 1.0.0 on the comparables left after the applied correction.
        remaining = [{k: v for k, v in r.items() if k != "supersedes"} for r in value["market"]["comparables"]
                     if r["id"] != "C"]
        direct = underwrite_acquisition_comparables(
            {**deepcopy(value), "market": {**deepcopy(value["market"]), "comparables": remaining}})
        self.assertEqual(expected["comparables"], direct)
        self.assertEqual([s["exitCapRatePpm"] for s in expected["comparables"]["exitScenarios"]],
                         [110000, 100000, 80000])

    def test_blocked_output_conforms(self):
        value = {**deepcopy(self.example["input"]), "requestedAssurance": "proof_required"}
        self.assertEqual(self.errors(self.outputs, corrected(value)), [])

    def test_declared_refusals_are_raised_by_the_producer(self):
        for code, mutate in (
            ("RE_COMPARABLE_CORRECTION_TARGET", lambda r: r[-2].update(supersedes="missing")),
            ("RE_COMPARABLE_CORRECTION_CONFLICT", lambda r: r[-1].update(supersedes="C")),
            ("RE_COMPARABLE_CORRECTION_ORDER", lambda r: r[-2].update(availableDate="2025-11-01")),
        ):
            with self.subTest(code=code):
                self.assertIn(code, self.declaration["errors"]["modelCodes"])
                value = deepcopy(self.example["input"])
                mutate(value["market"]["comparables"])
                self.assertEqual(self.errors(self.inputs, value), [])
                with self.assertRaises(NumericalError) as raised:
                    corrected(value)
                self.assertEqual(raised.exception.code, code)
                self.assertIn(code, " ".join(self.declaration["limitations"]))
        self.assertTrue(set(self.declaration["errors"]["modelCodes"]) <= self.codes)


if __name__ == "__main__":
    unittest.main()
