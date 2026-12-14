import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.mortgage_cash_validation import evaluate_mortgage_cash
from gefi_quant.mortgage_hazard import project_mortgage

FIXTURE = Path(__file__).resolve().parents[1] / "fixtures/gfm08-mortgage-cash-validation-v1.json"


class MortgageCashValidationTests(unittest.TestCase):
    def setUp(self):
        self.fixture = json.loads(FIXTURE.read_text())
        self.config = self.fixture["input"]

    def test_competing_risks_censor_month_and_cash(self):
        result = evaluate_mortgage_cash(self.config)
        for key, expected in self.fixture["expected"].items():
            if key != "byHorizon":
                self.assertEqual(result[key], expected)
        for horizon, expected in self.fixture["expected"]["byHorizon"].items():
            actual = result["byHorizon"][horizon]
            self.assertEqual({k: actual[k] for k in expected}, expected)
        self.assertEqual(result["experimentStatus"], "not_run")

    def test_censor_is_unobserved_but_prior_current_month_is_observed(self):
        original = evaluate_mortgage_cash(self.config)
        self.config["loans"][3]["history"][1]["status"] = "current"
        self.config["loans"][3]["history"].append({"period": "2023-03", "status": "censored"})
        updated = evaluate_mortgage_cash(self.config)
        self.assertEqual(updated["byHorizon"]["1"]["included"], original["byHorizon"]["1"]["included"] + 1)
        self.assertEqual(updated["byHorizon"]["3"], original["byHorizon"]["3"])

    def test_cash_rows_cannot_escape_holdout_observation_windows(self):
        cases = [
            ({"loanId": "train"}, "CASH_FLOW_REQUIRES_TEST_LOAN"),
            ({"loanId": "C"}, "CASH_FLOW_OUTSIDE_OBSERVATION"),
            ({"loanId": "A", "period": "2023-04"}, "CASH_FLOW_OUTSIDE_OBSERVATION"),
        ]
        for updates, code in cases:
            with self.subTest(code=code), self.assertRaises(NumericalError) as caught:
                config = copy.deepcopy(self.config)
                config["cashFlows"][0].update(updates)
                evaluate_mortgage_cash(config)
            self.assertEqual(caught.exception.code, code)
        self.config["cashFlows"].append(self.config["cashFlows"][0])
        with self.assertRaises(NumericalError) as caught:
            evaluate_mortgage_cash(self.config)
        self.assertEqual(caught.exception.code, "DUPLICATE_CASH_FLOW")

    def test_removed_censor_cannot_hide_invalid_history(self):
        for previous, code in (("2023-03", "NON_CONSECUTIVE_PERIODS"), ("default", "EVENT_AFTER_TERMINAL")):
            with self.subTest(previous=previous), self.assertRaises(NumericalError) as caught:
                config = copy.deepcopy(self.config)
                history = config["loans"][3]["history"]
                if previous == "default":
                    history.insert(1, {"period": "2023-02", "status": "default"})
                    history[2]["period"] = "2023-03"
                else:
                    history[-1]["period"] = previous
                evaluate_mortgage_cash(config)
            self.assertEqual(caught.exception.code, code)

    def test_independent_installments_and_rate_shock_prepayment(self):
        config = self.fixture["projectionInput"]
        base = project_mortgage(config)
        self.assertEqual(base["scheduledPaymentMinor"], "40803")
        first = base["periods"][0]
        self.assertEqual(first["expectedSurvivingBalanceMinor"], "26799")
        self.assertEqual(first["investorCashMinor"], "84001")
        self.assertTrue(base["terminal"]["massConserved"])
        self.assertEqual(base["periods"][-1]["expectedSurvivingBalanceMinor"], "0")
        accrued = base["totalsMinor"]
        settled = sum(int(accrued[key]) for key in ("scheduledPrincipal", "prepaidPrincipal", "defaultedBalance"))
        self.assertLessEqual(abs(settled - 120000), 2)
        rally_config = copy.deepcopy(config)
        rally_config["scenario"]["rateShockBp"] = -200
        rally = project_mortgage(rally_config)
        self.assertGreater(Fraction(rally["terminal"]["cumulativePrepay"]), Fraction(base["terminal"]["cumulativePrepay"]))
