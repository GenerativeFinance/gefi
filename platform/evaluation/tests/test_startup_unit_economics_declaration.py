"""Verify the publisher-facing unit economics declaration and worked artifact."""

from hashlib import sha256
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
sys.path.insert(0, str(QUANT))

from gefi_quant.startup import startup_model
from gefi_quant.startup_unit_economics import project_startup_unit_economics


class StartupUnitEconomicsDeclarationTests(unittest.TestCase):
    def test_pins_and_exact_worked_output(self):
        declaration = json.loads((QUANT / "declarations/startup-unit-economics-1.0.0.json").read_text())
        producer = declaration["producer"]
        evidence = declaration["evidence"]
        self.assertEqual(producer["entry"],
                         f"{project_startup_unit_economics.__module__}.{project_startup_unit_economics.__name__}")
        for pin in (producer, *producer["dependencies"], evidence["workedCase"]):
            self.assertEqual(sha256((PLATFORM / pin["path"]).read_bytes()).hexdigest(), pin["sha256"])
        historic = evidence["historical"]
        self.assertEqual(sha256((PLATFORM / historic["protocol"]).read_bytes()).hexdigest(), historic["protocolSha256"])
        example = json.loads((PLATFORM / evidence["workedCase"]["path"]).read_bytes())
        checker = FormatChecker()
        ins, outs = (Draft202012Validator(declaration[f"{side}Schema"], format_checker=checker)
                     for side in ("input", "output"))
        Draft202012Validator.check_schema(ins.schema)
        Draft202012Validator.check_schema(outs.schema)
        ins.validate(example["input"])
        actual = project_startup_unit_economics(example["input"])
        outs.validate(actual)
        self.assertEqual(actual, example["output"])
        proof = {**example["input"], "requestedAssurance": "proof_required"}
        outs.validate(project_startup_unit_economics(proof))

    def test_zero_active_customers_leave_lifetime_value_unavailable(self):
        # Synthetic contract probe derived from the separate unit-economics worked case.
        example = json.loads((QUANT / "declarations/startup-unit-economics-1.0.0-example.json").read_bytes())
        config = example["input"]
        config["startup"]["openingCustomers"] = 0
        for period in config["startup"]["periods"]:
            period["leads"] = 0
        result = project_startup_unit_economics(config)
        declaration = json.loads((QUANT / "declarations/startup-unit-economics-1.0.0.json").read_bytes())
        Draft202012Validator(declaration["outputSchema"], format_checker=FormatChecker()).validate(result)
        self.assertEqual(result["modelVersion"], "startup-unit-economics-1.0.0")
        self.assertEqual(result["experimentStatus"], "not_run")
        self.assertEqual(result["startup"], startup_model(config["startup"]))
        for row in result["periods"]:
            with self.subTest(period=row["startDate"]):
                self.assertEqual(row["lifetimeContributionPerCustomerMinor"], {
                    "status": "unavailable", "value": None, "reason": "no_active_customers",
                })
