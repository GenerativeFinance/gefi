"""Versioned observed-flow JSON contract; existing dependency-equipped evaluation lane."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
sys.path.insert(0, str(QUANT))
from gefi_quant.commodity_flow_interface import VERSION, estimate_observed_flows


class FlowInterfaceDeclaration(unittest.TestCase):
    def test_schemas_example_pins_and_import_closure(self):
        declaration = json.loads((QUANT / "declarations" / (VERSION + ".json")).read_bytes())
        example = json.loads((QUANT / "declarations" / (VERSION + "-example.json")).read_bytes())
        for key in ("inputSchema", "outputSchema"):
            Draft202012Validator.check_schema(declaration[key])
        incoming = Draft202012Validator(declaration["inputSchema"], format_checker=FormatChecker())
        outgoing = Draft202012Validator(declaration["outputSchema"], format_checker=FormatChecker())
        incoming.validate(example["input"])
        observed = estimate_observed_flows(example["input"])
        outgoing.validate(observed)
        self.assertEqual(observed, example["output"])
        c = copy.deepcopy(example["input"])
        c["requestedAssurance"] = "proof_required"
        outgoing.validate(estimate_observed_flows(c))
        changed = copy.deepcopy(example["output"])
        changed["voyages"][0]["quantity"] = 1000.0
        with self.assertRaises(ValidationError):
            outgoing.validate(changed)
        changed = copy.deepcopy(example["output"])
        changed["experimentStatus"] = "passed"
        with self.assertRaises(ValidationError):
            outgoing.validate(changed)
        c = copy.deepcopy(example["input"])
        c["weeks"] *= 2
        with self.assertRaises(ValidationError):
            incoming.validate(c)
        producer = declaration["producer"]
        for pin in [producer, *producer["dependencies"], declaration["evidence"]["historical"]]:
            self.assertEqual(hashlib.sha256((PLATFORM / pin["path"]).read_bytes()).hexdigest(), pin["sha256"])
        spec = importlib.util.spec_from_file_location("import_closure", PLATFORM / "ci/import_closure.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        actual = module.closure(QUANT, PLATFORM / producer["path"])
        self.assertEqual(actual, sorted(p["path"].removeprefix("services/quant-engine/")
                                       for p in producer["dependencies"]))
