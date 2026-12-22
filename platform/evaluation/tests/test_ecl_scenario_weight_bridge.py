from fractions import Fraction
import unittest

from ecl_scenario_weight_bridge import scenario_weight_bridge
from gefi_quant.cash import NumericalError


def fixture():
    return {
        "framework": "ifrs9", "requestedAssurance": "none", "currency": "USD",
        "minorDigits": 2, "reportingDate": "2026-12-31", "periodsPerYear": 1,
        "policy": {"stageAssignment": "lifetime_pd_ratio_rule", "sicrLifetimePdRatio": "2",
                   "dpdBackstop": 30},
        "scenarios": [{"id": "base", "weight": "0.75"}, {"id": "down", "weight": "0.25"}],
        "exposures": [{
            "id": "loan", "eadMinor": ["10000", "5000"], "eirPpm": 250000,
            "marginalPd": {"base": ["0.02", "0.02"], "down": ["0.04", "0.20"]},
            "lgd": {"base": ["0.50", "0.50"], "down": ["0.50", "0.50"]},
            "stage": None, "originationLifetimePd": "0.05", "daysPastDue": 0,
            "creditImpaired": False,
        }],
        "priorAllowances": [],
    }


def rational(summary, key):
    row = summary[key]
    return Fraction(int(row["numerator"]), int(row["denominator"]))


class EclScenarioWeightBridgeTests(unittest.TestCase):
    def test_ifrs_weights_cross_stage_boundary(self):
        result = scenario_weight_bridge(fixture(), {"base": "0.25", "down": "0.75"})
        # First-year conditional allowances are 80 and 160. The added second
        # year discounts 50 and 500 by 1.25 squared, giving 32 and 320.
        self.assertEqual(result["producerVersion"], "ecl-1.0.0")
        self.assertEqual(result["reportingDate"], "2026-12-31")
        self.assertEqual(result["originalAllowanceMinor"], "100")
        self.assertEqual(result["alternateAllowanceMinor"], "388")
        self.assertEqual(rational(result, "mixDelta"), 40)
        self.assertEqual(rational(result, "horizonDelta"), 248)
        self.assertEqual(rational(result, "bridgeResidual"), 0)
        self.assertNotEqual(result["originalConfigurationSha256"], result["alternateConfigurationSha256"])
        row, = result["exposures"]
        self.assertEqual((row["originalStage"], row["alternateStage"]), (1, 2))
        self.assertEqual((row["originalHorizonPeriods"], row["alternateHorizonPeriods"]), (1, 2))

    def test_cecl_reweights_without_creating_ifrs_stages(self):
        config = fixture()
        config["framework"] = "cecl"
        config["policy"] = {"forecastPeriods": 1, "reversionPeriods": 0, "reversion": "immediate",
                            "historicalLossRate": "0.01", "discounting": "undiscounted"}
        for key in ("stage", "originationLifetimePd", "daysPastDue", "creditImpaired"):
            del config["exposures"][0][key]
        result = scenario_weight_bridge(config, {"base": "0.25", "down": "0.75"})
        self.assertEqual((result["originalAllowanceMinor"], result["alternateAllowanceMinor"]), ("175", "225"))
        self.assertEqual(rational(result, "mixDelta"), 50)
        self.assertEqual(rational(result, "horizonDelta"), 0)
        self.assertEqual(rational(result, "bridgeResidual"), 0)
        self.assertIsNone(result["exposures"][0]["alternateStage"])

    def test_half_even_exposure_posting_is_an_explicit_movement(self):
        config = fixture()
        loan = config["exposures"][0]
        loan.update(eadMinor=["5"], eirPpm=0, originationLifetimePd="1",
                    marginalPd={"base": ["0"], "down": ["1"]},
                    lgd={"base": ["1"], "down": ["1"]})
        result = scenario_weight_bridge(config, {"base": "0.50", "down": "0.50"})
        self.assertEqual((result["originalAllowanceMinor"], result["alternateAllowanceMinor"]), ("1", "2"))
        self.assertEqual(rational(result, "mixDelta"), Fraction(5, 4))
        self.assertEqual(rational(result, "postingRoundingDelta"), Fraction(-1, 4))
        self.assertEqual(rational(result, "bridgeResidual"), 0)

    def test_invalid_scenario_sets_or_weight_total_are_refused(self):
        with self.assertRaisesRegex(ValueError, "exact original scenarios"):
            scenario_weight_bridge(fixture(), {"base": "1"})
        with self.assertRaisesRegex(NumericalError, "SCENARIO_WEIGHTS_SUM"):
            scenario_weight_bridge(fixture(), {"base": "0.25", "down": "0.50"})

    def test_blocked_case_has_no_counterfactual_allowance(self):
        result = scenario_weight_bridge({**fixture(), "requestedAssurance": "proof_required"}, {})
        self.assertEqual(result["computationStatus"], "blocked")
        self.assertNotIn("alternateAllowanceMinor", result)
