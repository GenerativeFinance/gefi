import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.vc_valuation import vc_valuation
from gefi_quant.venture_sensitivity import approved_sensitivity, input_digest, venture_sensitivity

# Also read by packages/db/tests/model-definitions.test.ts, which checks that the register returns exactly this.
REQUEST = json.loads(Path(__file__).with_name("approved-venture-request.json").read_text())["request"]
# Synthetic. 10,000 exit equity x 0.8 kept after one round / (2 x 2) for doubling yearly over two years = 2,000.
APPROVED = {"currency": "USD", "minorDigits": 2, "valuationDate": "2026-01-01", "exitDate": "2028-01-01", "investmentMinor": "100", "exitMetricMinor": "1000", "metricBasis": "revenue",
            "exitMultiplePpm": 10_000_000, "exitNetDebtMinor": "0", "equityPolicy": "enterprise_less_net_debt_floor_zero",
            "target": {"kind": "annual_rate", "valuePpm": 1_000_000, "dayCount": "ACT/365F_whole_years"}, "dilutionRounds": [{"date": "2026-07-01", "dilutionPpm": 200_000}]}
CHANGES = {"exitMultiplePpm": [5_000_000, 10_000_000, 20_000_000], "dilutionPpm": [[0], [500_000], [1_000_000]], "exitDate": ["2027-01-01", "2028-12-31", "2028-06-01"],
           "targetPpm": [0, 2_000_000, 9_000_000]}


def run(config=APPROVED, changes=CHANGES, digest=None):
    return venture_sensitivity(config, digest or input_digest(config), changes)


def column(result, driver, key="impliedPostMoneyMinor"):
    return [row[key] for row in result["tables"][driver]]


class VentureSensitivityTests(unittest.TestCase):
    def refused(self, code, work):
        with self.assertRaises(NumericalError) as caught:
            work()
        self.assertEqual(caught.exception.code, code)

    def test_each_driver_matches_values_worked_out_by_hand(self):
        result = run()
        self.assertEqual((result["base"]["impliedPostMoneyMinor"], result["base"]["impliedPreMoneyMinor"]), ("2000", "1900"))
        self.assertEqual(column(result, "exitMultiplePpm"), ["1000", "2000", "4000"])
        self.assertEqual(column(result, "exitMultiplePpm", "changeInPostMoneyMinor"), ["-1000", "0", "2000"])
        self.assertEqual(column(result, "dilutionPpm"), ["2500", "1250", None])
        self.assertEqual(column(result, "exitDate"), ["4000", "1000", None])
        self.assertEqual(column(result, "targetPpm"), ["8000", "889", "80"])

    def test_rows_without_a_usable_value_keep_their_reason(self):
        result = run()
        self.assertEqual((result["tables"]["dilutionPpm"][2]["status"], result["tables"]["dilutionPpm"][2]["reason"]), ("undefined", "full_future_dilution"))
        self.assertEqual((result["tables"]["exitDate"][2]["status"], result["tables"]["exitDate"][2]["reason"]), ("refused", "WHOLE_365_DAY_YEARS_REQUIRED"))
        self.assertEqual((result["tables"]["targetPpm"][2]["status"], result["tables"]["targetPpm"][2]["reason"]), ("infeasible", "infeasible_ownership_above_one"))
        extra = run(changes=CHANGES | {"dilutionPpm": [[0, 0]], "exitMultiplePpm": [0]})
        self.assertEqual(extra["tables"]["dilutionPpm"][0]["reason"], "DILUTION_ROUNDS_MISMATCH")
        self.assertEqual(extra["tables"]["exitMultiplePpm"][0]["status"], "refused")

    def test_only_the_approved_input_is_used_and_it_is_not_modified(self):
        config = copy.deepcopy(APPROVED)
        run(config)
        self.assertEqual(config, APPROVED)
        self.refused("INPUT_NOT_APPROVED", lambda: run(config | {"exitNetDebtMinor": "1"}, digest=input_digest(APPROVED)))

    def test_a_multiple_of_money_target_says_time_has_no_effect(self):
        config = APPROVED | {"target": {"kind": "moic", "valuePpm": 4_000_000, "dayCount": "not_applicable"}}
        result = run(config, CHANGES | {"exitDate": ["2027-01-01", "2035-03-03"], "targetPpm": [2_000_000]})
        self.assertEqual(column(result, "exitDate"), ["2000", "2000"])
        self.assertIn("does not change the value here", result["assumptions"][2])
        self.assertNotIn("does not change", run()["assumptions"][2])

    def test_limits_missing_drivers_and_an_unvalued_base(self):
        self.refused("INPUT_FIELDS", lambda: run(changes={"exitDate": ["2027-01-01"]}))
        self.refused("INPUT_FIELDS", lambda: run(changes=CHANGES | {"exitDate": []}))
        self.refused("INPUT_FIELDS", lambda: run(changes=CHANGES | {"dilutionPpm": []}))
        self.refused("SENSITIVITY_LIMIT", lambda: run(changes=CHANGES | {"targetPpm": [1] * 100}))
        self.refused("BASE_NOT_VALUED", lambda: run(APPROVED | {"exitNetDebtMinor": "10000"}))
        result = run(APPROVED | {"dilutionRounds": []}, CHANGES | {"dilutionPpm": []})
        self.assertEqual(result["tables"]["dilutionPpm"], [])
        self.assertIn("dilution is not varied", result["assumptions"][3])

    def test_a_request_from_the_definition_register_runs_and_keeps_its_approval(self):
        result = approved_sensitivity(REQUEST, CHANGES)
        self.assertEqual(result["definition"], {"projectId": "p1", "definitionId": "venture", "version": 2, "materialSha256": REQUEST["materialSha256"], "approvedOnVersion": 1, "reviewerId": REQUEST["reviewerId"]})
        self.assertEqual({key: value for key, value in result.items() if key != "definition"}, run())
        self.assertEqual(result["modelVersion"], REQUEST["modelVersion"])
        self.refused("INPUT_NOT_APPROVED", lambda: approved_sensitivity(REQUEST | {"input": APPROVED | {"exitNetDebtMinor": "1"}}, CHANGES))
        for change in ({"dependencyId": "engine"}, {"modelVersion": "vc-valuation-2.0.0"}):
            self.refused("MODEL_NOT_APPROVED", lambda: approved_sensitivity(REQUEST | change, CHANGES))
        for request in (None, REQUEST | {"extra": 1}, {key: value for key, value in REQUEST.items() if key != "reviewerId"}, REQUEST | {"schemaVersion": "gefi.approved-calculation-input.v2"}):
            self.refused("INPUT_FIELDS", lambda: approved_sensitivity(request, CHANGES))

    def test_the_base_equals_the_pinned_model_on_its_reference_cases(self):
        cases = json.loads(Path(__file__).with_name("vc-valuation-fixtures.json").read_text())["cases"]
        for case in cases:
            config, expected = case["input"], vc_valuation(case["input"])
            if expected["computationStatus"] != "computed":
                continue
            rounds = [row["dilutionPpm"] for row in config["dilutionRounds"]]
            same = {"exitMultiplePpm": [config["exitMultiplePpm"]], "dilutionPpm": [rounds] if rounds else [], "exitDate": [config["exitDate"]], "targetPpm": [config["target"]["valuePpm"]]}
            result = run(config, same)
            for rows in result["tables"].values():
                for row in rows:
                    self.assertEqual((row["impliedPostMoneyMinor"], row["changeInPostMoneyMinor"]), (expected["impliedPostMoneyMinor"], "0"), case["id"])


if __name__ == "__main__":
    unittest.main()
