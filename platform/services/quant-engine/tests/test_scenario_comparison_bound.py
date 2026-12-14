"""scenario-comparison-1.1.0: full-term identity and preserved precision; GF-M79 v1 stays unchanged (#191).

Cases are those reviewed in #587. Its document-workflow adapter test is not re-landed: that adapter is shared.
"""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.grounding import domain_digest
from gefi_quant.scenario_comparison import scenario_comparison
from gefi_quant.scenario_comparison_bound import scenario_comparison_bound
from reference_study import replay

ROOT = Path(__file__).resolve().parents[1]
SPEC = json.loads((ROOT / "tests/reference_studies/scenario-comparison-2026-12-04-inputs.json").read_text())
BASE = SPEC["cases"][0]["input"]
V1 = json.loads((ROOT / "declarations/scenario-comparison-1.0.0.json").read_text())


def facts(result, key="scenarioPayload"):
    return {f["id"]: f for f in result[key]["facts"]}


def set_value(data, side, metric, value):
    next(r for r in data[side]["results"] if r["metric"] == metric)["value"] = value


class BoundComparisonTests(unittest.TestCase):
    def test_v1_bytes_are_unchanged(self):
        path = ROOT / "gefi_quant/scenario_comparison.py"
        self.assertEqual(sha256(path.read_bytes()).hexdigest(), V1["producer"]["sha256"])

    def test_original_registered_experiment_and_numeric_results_are_preserved(self):
        rows = replay("scenario-comparison-2026-12-04")
        self.assertEqual(len(rows), len(SPEC["cases"]))
        for row in rows:
            with self.subTest(case=row["id"]):
                data = deepcopy(row["input"])
                if "errorCode" in row["observed"]:
                    with self.assertRaises(NumericalError) as error:
                        scenario_comparison_bound(data)
                    self.assertEqual(error.exception.code, row["observed"]["errorCode"])
                    continue
                result = scenario_comparison_bound(data)
                self.assertEqual(data, row["input"])
                self.assertEqual(result["modelVersion"], "scenario-comparison-1.1.0")
                if result["computationStatus"] == "computed":
                    for key in ["deltas", "thresholds", "attribution", "baselineRunId", "scenarioRunId", "causalClaims"]:
                        self.assertEqual(result[key], row["observed"][key])
                else:
                    legacy = scenario_comparison(deepcopy(row["input"]))
                    self.assertEqual({**legacy, "modelVersion": "scenario-comparison-1.1.0"}, result)
                    self.assertNotIn("scenarioPayload", result)

    def test_threshold_contributor_and_precision_changes_cannot_reuse_comparison_digest(self):
        original = scenario_comparison_bound(deepcopy(BASE))
        changes = [lambda c: c["scenario"]["thresholds"][0].update(limit="13"),
                   lambda c: c["scenario"]["contributors"][0].update(contribution="-2"),
                   lambda c: c.update(places=0)]
        for i, change in enumerate(changes):
            with self.subTest(change=i):
                data = deepcopy(BASE)
                change(data)
                result = scenario_comparison_bound(data)
                self.assertNotEqual(result["comparisonManifestDigest"], original["comparisonManifestDigest"])
                self.assertNotEqual(result["configurationSha256"], original["configurationSha256"])
                self.assertEqual(result["comparisonManifestDigest"],
                                 domain_digest("scenario-comparison", result["comparisonManifest"]))
        manifest = original["comparisonManifest"]
        self.assertEqual(manifest["scenarioThresholds"], BASE["scenario"]["thresholds"])
        self.assertEqual(manifest["scenarioContributors"], BASE["scenario"]["contributors"])
        self.assertEqual(manifest["displayPlaces"], BASE["places"])
        self.assertEqual(manifest["algorithmVersion"], "scenario-comparison-1.1.0")
        # 1.0.0 leaves thresholds and contributors out of its digest: the same change does not move it.
        legacy = scenario_comparison(deepcopy(BASE))
        data = deepcopy(BASE)
        data["scenario"]["thresholds"][0]["limit"] = "13"
        self.assertEqual(scenario_comparison(data)["comparisonManifestDigest"], legacy["comparisonManifestDigest"])

    def test_small_positive_baseline_and_absolute_delta_are_not_rounded_to_zero(self):
        data = deepcopy(BASE)
        data["places"] = 0
        set_value(data, "baseline", "net_income", "0.125")
        set_value(data, "scenario", "net_income", "0.25")
        result = scenario_comparison_bound(data)
        self.assertEqual(facts(result, "baselinePayload")["net_income-level"]["value"], "0.125")
        self.assertEqual(facts(result)["net_income-delta-absolute"]["value"], "0.125")
        self.assertEqual(facts(result)["net_income-delta-percent"]["value"], "100")
        self.assertIn("source_precision_preserved", facts(result)["net_income-level"]["qualifiers"])
        self.assertEqual(facts(result)["contributor-credit_losses"]["value"], "-1.8")
        self.assertEqual(facts(result)["attribution-residual"]["value"], "0")

    def test_tiny_nonzero_relative_change_retains_direction_with_bounded_extension(self):
        for sign, scenario in [(1, "100000000000000000.000000000001"), (-1, "99999999999999999.999999999999")]:
            with self.subTest(sign=sign):
                data = deepcopy(BASE)
                data["places"] = 0
                set_value(data, "baseline", "net_income", "100000000000000000")
                set_value(data, "scenario", "net_income", scenario)
                relative = facts(scenario_comparison_bound(data))["net_income-delta-percent"]
                self.assertEqual(Fraction(relative["value"]), sign * Fraction(1, 10 ** 27))
                self.assertIn("precision_extended_to_preserve_direction", relative["qualifiers"])
                self.assertIn("direction_increase" if sign == 1 else "direction_decrease", relative["qualifiers"])
                self.assertLessEqual(len(relative["value"]), 128)

    def test_sign_reversal_zero_baseline_and_causality_stay_separate(self):
        selected = facts(scenario_comparison_bound(deepcopy(BASE)))
        self.assertEqual(selected["net_income-delta-absolute"]["value"], "-1500.75")
        self.assertIsNone(selected["net_income-delta-percent"]["value"])
        self.assertEqual(selected["provisions-delta-percent"]["missingReason"], "zero_baseline")
        self.assertEqual(selected["cet1_ratio-delta-percentage-point"]["value"], "-2.5")
        self.assertEqual(scenario_comparison_bound(deepcopy(BASE))["causalClaims"], "unsupported")
        data = deepcopy(BASE)
        data["scenario"]["status"] = "incomplete"
        self.assertEqual(scenario_comparison_bound(data)["code"], "INCOMPLETE_RUN")
        data = deepcopy(BASE)
        data["requestedAssurance"] = "proof_required"
        result = scenario_comparison_bound(data)
        self.assertEqual(result["code"], "UNSUPPORTED_CAPABILITY")
        self.assertNotIn("comparisonManifest", result)

    def test_cross_run_mixing_is_still_refused(self):
        data = deepcopy(BASE)
        data["scenario"]["runId"] = data["baseline"]["runId"]
        with self.assertRaises(NumericalError):
            scenario_comparison_bound(data)


if __name__ == "__main__":
    unittest.main()
