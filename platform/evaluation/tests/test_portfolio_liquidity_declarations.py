"""Validate the declared GF-M02 and GF-M07 numerical boundaries against frozen evidence."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services/quant-engine/tests"))
import build_liquidity_example
from liquidity_reference import run_liquidity_reference
from portfolio_optimiser_reference import run_portfolio_reference
from gefi_quant.cash import NumericalError
from gefi_quant.liquidity_stress import liquidity_stress
from gefi_quant.portfolio_optimiser import portfolio_optimiser

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / "services/quant-engine"
PRODUCERS = (
    ("portfolio-optimiser-1.0.0", portfolio_optimiser, run_portfolio_reference),
    ("liquidity-stress-1.0.0", liquidity_stress, run_liquidity_reference),
)


def read_declaration(version):
    return json.loads((ENGINE / "declarations" / f"{version}.json").read_text())


class PortfolioAndLiquidityDeclarations(unittest.TestCase):
    def test_all_frozen_inputs_and_reexecuted_outputs_match(self):
        for version, producer, replay_study in PRODUCERS:
            with self.subTest(version=version):
                declaration = read_declaration(version)
                binding = declaration["producer"]
                evidence = declaration["evidence"]
                self.assertEqual(binding["entry"], f"{producer.__module__}.{producer.__name__}")
                for path, digest in (
                    (binding["path"], binding["sha256"]),
                    *((item["path"], item["sha256"]) for item in binding["dependencies"]),
                    (evidence["referenceInput"], evidence["referenceInputSha256"]),
                    (evidence["referenceObservations"], evidence["referenceObservationsSha256"]),
                ):
                    self.assertEqual(sha256((PLATFORM / path).read_bytes()).hexdigest(), digest)

                inputs = Draft202012Validator(declaration["inputSchema"], format_checker=FormatChecker())
                outputs = Draft202012Validator(declaration["outputSchema"], format_checker=FormatChecker())
                Draft202012Validator.check_schema(inputs.schema)
                Draft202012Validator.check_schema(outputs.schema)
                report = replay_study()
                self.assertEqual(report["profile"], evidence["referenceStudy"])
                self.assertEqual(report["experiment_status"], evidence["registeredExperimentStatus"])
                rows = report["observations"]
                self.assertEqual(len(rows), 10)
                for row in rows:
                    with self.subTest(case=row["id"]):
                        inputs.validate(row["input"])
                        outputs.validate(row["observed"])
                proof_required = {**rows[0]["input"], "requestedAssurance": "proof_required"}
                inputs.validate(proof_required)
                blocked = producer(proof_required)
                outputs.validate(blocked)
                self.assertEqual(blocked["code"], "UNSUPPORTED_CAPABILITY")

    def test_rejects_numeric_money_and_fabricated_unavailable_outputs(self):
        version, _, replay_study = PRODUCERS[0]
        declaration = read_declaration(version)
        outputs = Draft202012Validator(declaration["outputSchema"])
        rows = replay_study()["observations"]
        bad_input = {**rows[0]["input"], "capitalMinor": 100}
        with self.assertRaises(ValidationError):
            Draft202012Validator(declaration["inputSchema"]).validate(bad_input)
        infeasible = next(row["observed"] for row in rows if row["id"] == "infeasible_budget")
        with self.assertRaises(ValidationError):
            outputs.validate({**infeasible, "weights": []})

        version, _, replay_study = PRODUCERS[1]
        declaration = read_declaration(version)
        outputs = Draft202012Validator(declaration["outputSchema"])
        rows = replay_study()["observations"]
        truncated = next(row["observed"] for row in rows if row["id"] == "clustered")
        with self.assertRaises(ValidationError):
            outputs.validate({**truncated, "firstUnmetObligation": None})
        amended = deepcopy(truncated)
        amended["regulatory"]["LCR"] = {"numerator": "1", "denominator": "1"}
        with self.assertRaises(ValidationError):
            outputs.validate(amended)

    def test_liquidity_runoff_sensitivity_preserves_scenario_and_truncation(self):
        declaration = read_declaration("liquidity-stress-1.0.0")
        inputs = Draft202012Validator(declaration["inputSchema"], format_checker=FormatChecker())
        outputs = Draft202012Validator(declaration["outputSchema"], format_checker=FormatChecker())
        row = next(r for r in run_liquidity_reference()["observations"] if r["id"] == "clustered")
        base = row["input"]
        revisions = set()
        for multiplier, name, free, unmet in (
            ("1", "outflow-base", "20", ("b", "40", "20", "20")),
            ("1.5", "outflow-plus-half", "100", ("a", "120", "100", "20")),
            ("2", "outflow-double", "100", ("a", "160", "100", "60")),
        ):
            scenario = {**base["scenario"], "id": name, "outflowMultiplier": multiplier}
            supplied = {**base, "scenario": scenario}
            with self.subTest(multiplier=multiplier):
                inputs.validate(supplied)
                observed = liquidity_stress(supplied)
                outputs.validate(observed)
                self.assertEqual(observed["scenario"], scenario)
                revisions.add(observed["configurationSha256"])
                self.assertEqual((observed["daysCovered"], observed["closingFreeMinor"],
                                  observed["closingRestrictedMinor"]), (1, free, "40"))
                self.assertEqual(observed["regulatory"], {
                    "LCR": None, "NSFR": None, "reason": "approved_jurisdiction_rule_pack_required",
                })
                obligation = observed["firstUnmetObligation"]
                self.assertEqual(observed["computationStatus"], "truncated_first_unmet_obligation")
                self.assertEqual(obligation["date"], "2024-02-29")
                self.assertEqual(tuple(obligation[key] for key in ("id", "requiredMinor", "availableMinor", "gapMinor")),
                                 unmet)
                self.assertEqual(observed["unprocessedEvents"][0]["id"], obligation["id"])
        self.assertEqual(len(revisions), 3)
        relief = {**base, "scenario": {**base["scenario"], "outflowMultiplier": "0.5"}}
        with self.assertRaisesRegex(NumericalError, "STRESS_COEFFICIENT"):
            liquidity_stress(relief)

    def test_the_liquidity_example_is_current_valid_and_adds_up_by_hand(self):
        example = json.loads(build_liquidity_example.FILE.read_text())
        self.assertEqual(example, build_liquidity_example.example())
        declaration = read_declaration("liquidity-stress-1.0.0")
        for name in ("input", "output"):
            Draft202012Validator(declaration[f"{name}Schema"], format_checker=FormatChecker()).validate(example[name])
        out = example["output"]
        # 500 000 - 275 000 payroll + 320 000 customers + 152 000 bill + 100 000 escrow - 385 000 suppliers, in dollars.
        closing = {row["date"]: row["free"]["closingMinor"] for row in out["periods"]}
        self.assertEqual([closing[f"2027-01-{day:02d}"] for day in (5, 6, 7, 8, 13)], ["50000000", "22500000", "54500000", "41200000", "41200000"])
        self.assertEqual((out["computationStatus"], out["daysCovered"], out["closingRestrictedMinor"]), ("computed_provisional", 10, "0"))
