"""GF-M79 scenario-comparison-1.1.0 declaration held to its producer, the unchanged 1.0.0 contract and the #587 worked
case, re-landed on main (#191).

Numeric citation facts on public synthetic run records only: no narrative language, comprehension, causal claim or
upstream stress execution is evaluated.
"""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.grounding import domain_digest
from gefi_quant.scenario_comparison import scenario_comparison
from gefi_quant.scenario_comparison_bound import scenario_comparison_bound

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "scenario-comparison-1.1.0"


class ScenarioComparisonBoundDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.base = json.loads((DECLARATIONS / "scenario-comparison-1.0.0.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)

    def valid(self, validator, value):
        return not list(validator.iter_errors(value))

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"]),
                         ("unsupported_complete_workload", "deterministic"))
        self.assertEqual(self.declaration["evidence"]["revised"]["experimentStatus"], "not_run")

    def test_producer_and_historical_evidence_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"],
                         f"{scenario_comparison_bound.__module__}.{scenario_comparison_bound.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        historical = self.declaration["evidence"]["historical"]
        for item in (producer, *producer["dependencies"], historical["declaration"], historical["protocol"],
                     historical["inputs"], historical["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        self.assertEqual({k: historical[k] for k in ("profile", "protocol", "inputs", "observations")},
                         {k: self.base["evidence"]["registered"][k]
                          for k in ("profile", "protocol", "inputs", "observations")})
        plans = {p["id"]: p for p in json.loads((PLATFORM / "ci/financial-owner-reference-plans.json").read_text())}
        self.assertEqual(plans[historical["profile"]]["unitBinding"]["algorithmVersion"], historical["version"])
        self.assertNotEqual(producer["module"], self.base["producer"]["module"])
        protocol = json.loads((PLATFORM / historical["protocol"]["path"]).read_text())
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"]))

    def test_dependencies_are_the_producer_import_closure_and_pin_1_0_0(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"),
                                 str(PLATFORM / "services/quant-engine"), relative],
                                check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)
        pins = {d["path"]: d["sha256"] for d in producer["dependencies"]}
        self.assertEqual(pins[self.base["producer"]["path"]], self.base["producer"]["sha256"])

    def test_1_0_0_contract_is_kept_except_the_declared_manifest_terms(self):
        self.assertEqual(self.declaration["inputSchema"], self.base["inputSchema"])
        old, new = self.base["outputSchema"], self.declaration["outputSchema"]
        self.assertEqual({k: v for k, v in old.items() if k != "oneOf"}, {k: v for k, v in new.items() if k != "oneOf"})
        for i, (a, b) in enumerate(zip(old["oneOf"], new["oneOf"])):
            with self.subTest(branch=i):
                a, b = deepcopy(a), deepcopy(b)
                self.assertEqual((a["properties"].pop("modelVersion"), b["properties"].pop("modelVersion")),
                                 ({"const": "scenario-comparison-1.0.0"}, {"const": "scenario-comparison-1.1.0"}))
                if "comparisonManifest" in a["properties"]:
                    ma, mb = a["properties"].pop("comparisonManifest"), b["properties"].pop("comparisonManifest")
                    added = {"displayPlaces", "scenarioThresholds", "scenarioContributors"}
                    self.assertEqual(set(mb["required"]) - set(ma["required"]), added)
                    self.assertEqual(set(mb["properties"]) - set(ma["properties"]), added)
                    self.assertEqual(mb["properties"]["algorithmVersion"], {"const": NAME})
                self.assertEqual(a, b)

    def test_frozen_gf_m79_cases_replay_and_conform_through_1_1_0(self):
        rows = replay(self.declaration["evidence"]["historical"]["profile"])
        for row in rows:
            with self.subTest(case=row["id"]):
                data = deepcopy(row["input"])
                if "errorCode" in row["observed"]:
                    with self.assertRaises(NumericalError) as raised:
                        scenario_comparison_bound(data)
                    self.assertEqual(raised.exception.code, row["observed"]["errorCode"])
                    continue
                self.assertTrue(self.valid(self.inputs, data))
                result = scenario_comparison_bound(data)
                self.assertTrue(self.valid(self.outputs, result), list(self.outputs.iter_errors(result))[:1])
                self.assertEqual(row["observed"]["modelVersion"], "scenario-comparison-1.0.0")
                for key in ("computationStatus", "deltas", "thresholds", "attribution", "causalClaims"):
                    if key in row["observed"]:
                        self.assertEqual(result.get(key), row["observed"][key], key)

    def test_example_reconciles_with_independent_arithmetic(self):
        value, expected = self.example["input"], self.example["output"]
        self.assertTrue(self.valid(self.inputs, value))
        self.assertTrue(self.valid(self.outputs, expected), list(self.outputs.iter_errors(expected))[:1])
        self.assertEqual(scenario_comparison_bound(deepcopy(value)), expected)
        base = {r["metric"]: Fraction(r["value"]) for r in value["baseline"]["results"]}
        scen = {r["metric"]: Fraction(r["value"]) for r in value["scenario"]["results"]}
        delta = {m: scen[m] - base[m] for m in base}
        self.assertEqual(delta, {"cet1_ratio": Fraction(-5, 2), "net_income": Fraction(-6003, 4),
                                 "provisions": Fraction(450)})
        for row in expected["deltas"]:
            self.assertEqual(Fraction(int(row["delta"]["numerator"]), int(row["delta"]["denominator"])),
                             delta[row["metric"]])
        # CET1 is a percent level: its change is -2.5 percentage points, not a -2.5 percent change.
        facts = {f["id"]: f for f in expected["scenarioPayload"]["facts"]}
        self.assertEqual(facts["cet1_ratio-delta-percentage-point"]["value"], "-2.5")
        relative = delta["cet1_ratio"] / base["cet1_ratio"] * 100
        self.assertEqual(round(relative, value["places"]), Fraction(facts["cet1_ratio-delta-percent"]["value"]))
        # Net income reverses sign and provisions start at zero: no relative change, absolute change kept exactly.
        self.assertEqual(facts["net_income-delta-absolute"]["value"], "-1500.75")
        self.assertIsNone(facts["net_income-delta-percent"]["value"])
        self.assertEqual(facts["provisions-delta-percent"]["missingReason"], "zero_baseline")
        contributions = sum(Fraction(c["contribution"]) for c in value["scenario"]["contributors"])
        self.assertEqual(contributions - delta["cet1_ratio"], 0)
        self.assertEqual(expected["attribution"]["status"], "reconciled")
        floor = value["scenario"]["thresholds"][0]
        self.assertTrue(scen[floor["metric"]] < Fraction(floor["limit"]))
        self.assertEqual(expected["thresholds"], [{"id": "cet1-floor", "metric": "cet1_ratio",
                                                   "status": "breached_in_scenario"}])
        manifest = expected["comparisonManifest"]
        self.assertEqual((manifest["scenarioThresholds"], manifest["scenarioContributors"], manifest["displayPlaces"]),
                         (value["scenario"]["thresholds"], value["scenario"]["contributors"], value["places"]))
        self.assertEqual(expected["comparisonManifestDigest"], domain_digest("scenario-comparison", manifest))
        legacy = scenario_comparison(deepcopy(value))
        for key in ("deltas", "thresholds", "attribution", "baselineRunId", "scenarioRunId", "causalClaims"):
            self.assertEqual(expected[key], legacy[key], key)
        self.assertEqual(expected["causalClaims"], "unsupported")

    def test_forged_outputs_fail_the_schema(self):
        good = self.example["output"]
        forgeries = []
        for key in ("displayPlaces", "scenarioThresholds", "scenarioContributors"):
            f = deepcopy(good); del f["comparisonManifest"][key]; forgeries.append(f)
        f = deepcopy(good); f["comparisonManifest"]["algorithmVersion"] = "scenario-comparison-1.0.0"; forgeries.append(f)
        f = deepcopy(good); f["modelVersion"] = "scenario-comparison-1.0.0"; forgeries.append(f)
        f = deepcopy(good); f["causalClaims"] = "proved"; forgeries.append(f)
        f = deepcopy(good); f["comparisonManifest"]["displayPlaces"] = 13; forgeries.append(f)
        f = deepcopy(good); f["experimentStatus"] = "passed"; forgeries.append(f)
        for i, forged in enumerate(forgeries):
            with self.subTest(forgery=i):
                self.assertFalse(self.valid(self.outputs, forged))

    def test_refusals_and_blocks_are_the_1_0_0_outcomes(self):
        for change, code in ((lambda c: c["scenario"].update(runId=c["baseline"]["runId"]), "SAME_RUN"),
                             (lambda c: c["scenario"]["results"][0].update(unit="ratio"), None)):
            data = deepcopy(self.example["input"])
            change(data)
            with self.assertRaises(NumericalError) as legacy:
                scenario_comparison(deepcopy(data))
            with self.assertRaises(NumericalError) as raised:
                scenario_comparison_bound(data)
            self.assertEqual((raised.exception.code, raised.exception.field),
                             (legacy.exception.code, legacy.exception.field))
            if code:
                self.assertEqual(raised.exception.code, code)
        for change in (lambda c: c["scenario"].update(status="incomplete"),
                       lambda c: c.update(requestedAssurance="proof_required")):
            data = deepcopy(self.example["input"])
            change(data)
            result = scenario_comparison_bound(data)
            self.assertTrue(self.valid(self.outputs, result), list(self.outputs.iter_errors(result))[:1])
            self.assertNotIn("comparisonManifest", result)
            self.assertEqual({**scenario_comparison(deepcopy(data)), "modelVersion": NAME}, result)


if __name__ == "__main__":
    unittest.main()
