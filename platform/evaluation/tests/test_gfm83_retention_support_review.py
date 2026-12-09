"""Independent exact boundary cohorts for the grouped retention declaration."""

from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError


PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / "services/quant-engine"
sys.path.insert(0, str(ENGINE))

from gefi_quant.deposit_retention import VERSION, deposit_retention  # noqa: E402


def read(path):
    return json.loads(path.read_bytes())


def ratio_text(value):
    return None if value is None else f"{value['numerator']}/{value['denominator']}"


class RetentionSupportReviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixtures = read(PLATFORM / "evaluation/fixtures/gfm83-retention-support-review-v1.json")
        declaration = read(ENGINE / "declarations" / f"{VERSION}.json")
        for key in ("inputSchema", "outputSchema"):
            Draft202012Validator.check_schema(declaration[key])
        cls.inputs = Draft202012Validator(declaration["inputSchema"], format_checker=FormatChecker())
        cls.outputs = Draft202012Validator(declaration["outputSchema"])
        cls.cases = {row["id"]: row for row in cls.fixtures["cases"]}

    def worked_output(self, case):
        config = {
            "cohortId": case["id"], "sourceId": "independent-hand-cohorts",
            "informationCutoff": self.fixtures["informationCutoff"], "retentionHorizonsDays": case["horizons"],
            "segments": ["retail", "empty"], "accounts": case["accounts"],
        }
        self.inputs.validate(config)
        before = deepcopy(config)
        result = deposit_retention(config)
        self.assertEqual(config, before)
        self.outputs.validate(result)
        return result

    def test_exact_risk_sets_and_greenwood_for_all_hand_cohorts(self):
        fields = self.fixtures["horizonColumns"]
        rational_fields = {"survival", "greenwoodSum", "variance"}
        for case in self.cases.values():
            with self.subTest(case=case["id"]):
                result = self.worked_output(case)
                self.assertEqual(result["confidenceIntervals"], "not_computed")
                self.assertEqual(result["censoringAssumption"], "independent_noninformative_unverified")
                retail, empty = result["segments"]
                self.assertEqual([[row[key] for key in self.fixtures["removalColumns"]]
                                  for row in retail["removalTable"]], case["removals"])
                for curve in ("customerRetention", "migrationAsExitSensitivity"):
                    observed = [[ratio_text(row[key]) if key in rational_fields else row[key] for key in fields]
                                for row in retail[curve]["atHorizons"]]
                    self.assertEqual(observed, case[curve], curve)
                    self.assertEqual(empty[curve], {"steps": [], "atHorizons": []})
                self.assertEqual(empty["cohortStatus"], "no_cohort")

    def test_schema_refuses_missing_or_fabricated_uncertainty(self):
        result = self.worked_output(self.cases["remaining-accounts-all-close"])
        for key in ("steps", "atHorizons"):
            for field in ("variance", "greenwoodSum"):
                for replacement in ({"numerator": "0", "denominator": "1"}, None):
                    target = "unavailable_all_at_risk_events" if replacement is not None else "greenwood_plugin_unvalidated_censoring"
                    with self.subTest(key=key, field=field, target=target):
                        changed = deepcopy(result)
                        curve = changed["segments"][0]["customerRetention"]
                        row = next(row for row in curve[key] if row["uncertaintyStatus"] == target)
                        row[field] = replacement
                        with self.assertRaises(ValidationError):
                            self.outputs.validate(changed)

        censored = self.worked_output(self.cases["all-migrate-at-the-same-age"])
        row = censored["segments"][0]["customerRetention"]["atHorizons"][1]
        row["variance"] = None
        with self.assertRaises(ValidationError):
            self.outputs.validate(censored)

    def test_schema_refuses_substitution_for_unsupported_horizon_or_empty_cohort(self):
        result = self.worked_output(self.cases["tied-events-and-censors"])
        for index, status in ((0, "beyond_follow_up"), (-1, "estimated")):
            with self.subTest(status=status):
                changed = deepcopy(result)
                row = changed["segments"][0]["customerRetention"]["atHorizons"][index]
                row["status"] = status
                with self.assertRaises(ValidationError):
                    self.outputs.validate(changed)
        result["segments"][1]["customerRetention"] = result["segments"][0]["customerRetention"]
        with self.assertRaises(ValidationError):
            self.outputs.validate(result)
