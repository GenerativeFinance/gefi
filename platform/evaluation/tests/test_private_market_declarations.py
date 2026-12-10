"""Verify versioned GF-M31 and GF-M32 declarations against their retained studies."""

from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from frozen_owner_study import STUDIES, replay
from gefi_quant.startup import startup_model
from gefi_quant.vc_valuation import vc_valuation


PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
FORMAT = FormatChecker()


def contract(version):
    return json.loads((DECLARATIONS / f"{version}.json").read_text())


class PrivateMarketDeclarationTests(unittest.TestCase):
    def assert_reference(self, version, function, count, malformed_inputs):
        declaration = contract(version)
        producer, evidence = declaration["producer"], declaration["evidence"]
        self.assertEqual(producer["entry"], f"{function.__module__}.{function.__name__}")
        for entry in [producer, *producer["dependencies"]]:
            self.assertEqual(sha256((PLATFORM / entry["path"]).read_bytes()).hexdigest(), entry["sha256"])
        protocol = PLATFORM / evidence["protocol"]
        self.assertEqual(sha256(protocol.read_bytes()).hexdigest(), evidence["protocolSha256"])
        self.assertEqual(json.loads(protocol.read_bytes())["modelDefinitionId"], declaration["modelDefinitionId"])
        study = evidence["referenceStudy"]
        for kind, key in (("inputs", "referenceStudyInputSha256"), ("observed", "referenceStudyObservedSha256")):
            self.assertEqual(sha256((STUDIES / f"{study}-{kind}.json").read_bytes()).hexdigest(), evidence[key])
        ins, outs = (Draft202012Validator(declaration[f"{side}Schema"], format_checker=FORMAT) for side in ("input", "output"))
        Draft202012Validator.check_schema(ins.schema)
        Draft202012Validator.check_schema(outs.schema)
        rows = replay(study)
        self.assertEqual(len(rows), count)
        for row in rows:
            with self.subTest(case=row["id"]):
                # Date order and freshness are domain checks after schema validation.
                self.assertEqual(ins.is_valid(row["input"]), row["id"] not in malformed_inputs)
                outs.validate(row["observed"])

    def test_startup_declaration(self):
        self.assert_reference("startup-1.0.0", startup_model, 6, {"debt-policy-unsupported"})

    def test_vc_valuation_declaration(self):
        self.assert_reference("vc-valuation-1.0.0", vc_valuation, 7, {"moic-with-day-count"})

    def test_startup_does_not_serialize_missing_accuracy_or_a_fabricated_crossing(self):
        declaration = contract("startup-1.0.0")
        cases = replay(declaration["evidence"]["referenceStudy"])
        row = next(case for case in cases if case["id"] == "reference-cohorts-hire-equity")
        ins = Draft202012Validator(declaration["inputSchema"], format_checker=FORMAT)
        outs = Draft202012Validator(declaration["outputSchema"], format_checker=FORMAT)
        inp = deepcopy(row["input"])
        inp["periods"][0]["operatingExpenseMinor"] = 10
        self.assertFalse(ins.is_valid(inp))
        out = deepcopy(row["observed"])
        out["forecastError"] = {"status": "unavailable", "reason": "no_actual_observations", "value": 0}
        self.assertFalse(outs.is_valid(out))
        out = deepcopy(row["observed"])
        out["projection"]["zeroCashCrossing"] = {"status": "not_reached", "date": "2026-01-01", "pointIndex": None}
        self.assertFalse(outs.is_valid(out))

    def test_vc_valuation_preserves_undefined_and_infeasible_as_distinct_results(self):
        declaration = contract("vc-valuation-1.0.0")
        outs = Draft202012Validator(declaration["outputSchema"], format_checker=FORMAT)
        cases = {row["id"]: row["observed"] for row in replay(declaration["evidence"]["referenceStudy"])}
        undefined = deepcopy(cases["full-future-dilution"])
        outs.validate(undefined)
        undefined["impliedPostMoneyMinor"] = "0"
        self.assertFalse(outs.is_valid(undefined))
        infeasible = cases["ownership-above-one"]
        outs.validate(infeasible)
        self.assertEqual(infeasible["feasibility"], "infeasible_ownership_above_one")
        self.assertLess(int(infeasible["impliedPreMoneyMinor"]), 0)
