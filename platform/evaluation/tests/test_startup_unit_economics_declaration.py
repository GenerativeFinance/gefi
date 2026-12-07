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
