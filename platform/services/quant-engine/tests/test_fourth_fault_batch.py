"""Rules of GF-M02, GF-M06, GF-M45 and GF-M46 that no quant-engine test checked before (#1236).

The faults are in ci/financial-faults, in the file for each producer. Amounts are in minor units and worked out by hand.
"""
from copy import deepcopy
from fractions import Fraction as F
import json
import math
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.credit_oracle import evaluate_scorecard, fit_scorecard, score_borrower
from gefi_quant.portfolio_optimiser import portfolio_optimiser
from gefi_quant.re_development import re_development
from gefi_quant.real_estate import underwrite_acquisition
from test_credit_fit import config as fit_config, loan as fit_loan, two_groups
from test_credit_oracle import config as credit, evaluation, feat
from test_portfolio_optimiser import base as portfolio, weights


def fixture(name, index=0):
    path = Path(__file__).with_name(f"{name}-fixtures.json")
    return deepcopy(json.loads(path.read_text())["cases"][index]["input"])


def part(value):
    return F(int(value["numerator"]), int(value["denominator"]))


class Base(unittest.TestCase):
    def refused(self, code, change):
        c = self.build(); change(c)
        with self.assertRaises(NumericalError) as raised:
            self.run_model(c)
        self.assertEqual(raised.exception.code, code)

    def result(self, change=lambda c: None):
        c = self.build(); change(c)
        return self.run_model(c)


class Development(Base):
    """Two phases, two months, no debt: 200 of equity, 200 of costs and 300 of sales."""
    run_model, build = staticmethod(re_development), staticmethod(lambda: fixture("re-development"))

    @staticmethod
    def fee(month, amount):
        return lambda c: c["debt"]["periods"][month]["actions"][0].update(fixedFeeMinor=str(amount))

    def test_shape_and_opening_position(self):
        self.refused("DEVELOPMENT_SALES_POLICY", lambda c: c.update(salesPolicy="presales"))
        self.refused("DEVELOPMENT_LIMIT", lambda c: c.update(phases=[]))
        self.refused("DEVELOPMENT_LIMIT", lambda c: c.update(phases=c["phases"][:1] * 101))
        self.refused("DEVELOPMENT_LIMIT", lambda c: c["months"].pop())
        def long(c):
            c["months"] = c["months"][:1] * 121; c["debt"]["periods"] = c["debt"]["periods"][:1] * 121
        self.refused("DEVELOPMENT_LIMIT", long)
        self.refused("DEVELOPMENT_OPENING_FINANCE", lambda c: c["debt"].update(openingCashMinor="1"))
        for key in ("openingPrincipalMinor", "openingUnpaidInterestMinor", "openingUnpaidFeesMinor"):
            self.refused("DEVELOPMENT_OPENING_FINANCE", lambda c: c["debt"]["facilities"][0].update({key: "1"}))
        self.refused("PHASE_ID_UNITS", lambda c: c["phases"].append(c["phases"][0]))
        self.refused("PHASE_ID_UNITS", lambda c: c["phases"][0].update(units="0"))

    def test_each_period_is_one_calendar_month(self):
        for values in ({"startDate": "2026-01-02"}, {"endExclusive": "2026-02-02"}, {"endExclusive": "2026-03-01"}, {"operatingCashFlowMinor": "5"}):
            self.refused("DEVELOPMENT_MONTH_CONTEXT", lambda c: c["debt"]["periods"][0].update(values))
        def december(c):
            for period, start, end in zip(c["debt"]["periods"], ("2025-12-01", "2026-01-01"), ("2026-01-01", "2026-02-01")):
                period.update(startDate=start, endExclusive=end)
            for phase, done in zip(c["phases"], ("2025-12-01", "2026-01-01")):
                phase["completionDate"] = done
        self.assertEqual(self.result(december)["developerProfitMinor"], "100")

    def test_monthly_records(self):
        month = lambda i, key, change: lambda c: change(c["months"][i][key])
        self.refused("MONTH_RECORD_LIMIT", month(0, "phaseCosts", lambda x: x.pop()))
        self.refused("PHASE_COST_ID", month(0, "phaseCosts", lambda x: x[1].update(phaseId="a")))
        self.refused("MONTH_RECORD_LIMIT", month(0, "contracts", lambda x: x.extend(x[:1] * 1000)))
        self.refused("MONTH_RECORD_LIMIT", month(0, "receipts", lambda x: x.extend(x[:1] * 1000)))
        for values in ({"id": "a1"}, {"units": "0"}, {"priceMinorPerUnit": "0"}):
            self.refused("CONTRACT_ID_DOMAIN", month(1, "contracts", lambda x: x[0].update(values)))
        for values in ({"id": "r1"}, {"contractId": "unknown"}):
            self.refused("RECEIPT_ID_CONTRACT", month(1, "receipts", lambda x: x[1].update(values)))
        self.refused("OVER_COLLECTION", month(1, "receipts", lambda x: x[0].update(amountMinor="51")))  # 50 of 100 was already paid
        self.refused("SALE_BEFORE_AVAILABILITY_OR_OVERSELL", lambda c: c["phases"][0].update(completionDate="2026-01-15"))

    def test_a_contract_is_units_times_price(self):
        def both(c):
            c["months"][0]["contracts"][0]["units"] = "2"; c["months"][1]["contracts"].pop(0); c["months"][1]["receipts"][1]["contractId"] = "a1"
        r = self.result(both)
        self.assertEqual([m["contractedValueToDateMinor"] for m in r["months"]], ["200", "300"])

    def test_reserve_and_fees(self):
        # Cash is 75 after the first month and 300 at the end.
        r = self.result(lambda c: c["debt"].update(reserveCashMinor="40"))
        self.assertEqual((r["finalDistributionMinor"], r["peakEquityNeedAtScheduledServiceMinor"]), ("260", "165"))  # 200 - 75 + 40
        r = self.result(self.fee(0, 10))
        self.assertEqual((r["developerProfitMinor"], r["finalDistributionMinor"]), ("90", "290"))

    def test_unpaid_amounts_are_still_owed(self):
        r = self.result(self.fee(1, 10_000))  # 300 is paid
        self.assertEqual((r["debtTailMinor"], r["peakEquityNeedAtScheduledServiceMinor"], r["equityNeedCoverage"]), ("9700", "9900", "complete_path"))
        r = self.result(self.fee(0, 1_000))
        self.assertEqual((r["equityNeedCoverage"], r["computationStatus"], r["developerProfitMinor"]), ("partial_path_before_default", "blocked_funding", None))

        def interest(c):  # 100 borrowed at 100% a year: 9 for January, which is paid, and 8 for February, when no cash is left
            f = c["debt"]["facilities"][0]
            f.update(commitmentMinor="100"); f["ratePath"][0]["referenceRatePpm"] = 1_000_000
            c["debt"]["periods"][0]["actions"][0]["drawMinor"] = "100"; c["months"][1]["otherCashCostsMinor"] = "391"
        r = self.result(interest)
        self.assertEqual([p["closingCashMinor"] for p in r["debtSchedule"]["periods"]], ["166", "0"])
        self.assertEqual((r["debtTailMinor"], r["realizationStatus"]), ("108", "incomplete_no_inventory_or_receivable_mark_assumed"))

    def test_no_multiple_without_equity(self):
        def debt_only(c):
            c["months"][0]["equityContributionMinor"] = "0"; c["debt"]["facilities"][0]["commitmentMinor"] = "200"
            c["debt"]["periods"][0]["actions"][0]["drawMinor"] = "200"; c["debt"]["periods"][1]["actions"][0]["scheduledPrincipalMinor"] = "200"
        r = self.result(debt_only)
        self.assertEqual((r["finalDistributionMinor"], r["developerMoic"]), ("100", None))


class Acquisition(Base):
    """A property for 1,000 with a loan of 600 at 10%. It earns 200 of rent and costs 100 a year, for two years."""
    run_model, build = staticmethod(underwrite_acquisition), staticmethod(lambda: fixture("real-estate"))

    def test_refusals_and_limits(self):
        lease = lambda **values: lambda c: c["periods"][0]["rentRoll"][0].update(values)
        for code, change in [
            ("POSITIVE_PURCHASE_REQUIRED", lambda c: c.update(purchasePriceMinor="0")),
            ("FACILITY_LIMIT", lambda c: c.update(facilities=c["facilities"] * 21)),
            ("PERIOD_LIMIT", lambda c: c.update(periods=c["periods"][:1] * 51)),
            ("ANNUAL_365_DAY_GRID_REQUIRED", lambda c: c["periods"][1].update(startDate="2027-01-02", endExclusive="2028-01-02")),
            ("ANNUAL_365_DAY_GRID_REQUIRED", lambda c: c["periods"][1].update(endExclusive="2028-01-02")),
            ("RENT_ROLL_LIMIT", lambda c: c["periods"][0].update(rentRoll=c["periods"][0]["rentRoll"] * 1001)),
            ("DUPLICATE_RENT_LINE", lambda c: c["periods"][0].update(rentRoll=c["periods"][0]["rentRoll"] * 2)),
            ("INVALID_INTEGER", lease(occupancyPpm=1_000_001)),
            ("CONCESSIONS_EXCEED_OCCUPIED_RENT", lease(occupancyPpm=500_000, concessionsMinor="101")),
            ("INVALID_INTEGER", lambda c: c.update(sellingCostPpm=1_000_001)),
            ("INVALID_INTEGER", lambda c: c.update(exitCapRatePpm=0)),
            ("INVALID_INTEGER", lambda c: c.update(exitCapRatePpm=1_000_001)),
            ("SENSITIVITY_LIMIT", lambda c: c.update(exitCapScenariosPpm=[100_000] * 21)),
        ]:
            with self.subTest(code=code):
                self.refused(code, change)
        for key in ("openingPrincipalMinor", "openingUnpaidInterestMinor", "openingUnpaidFeesMinor"):
            self.refused("ASSUMED_DEBT_TERMS_UNSUPPORTED", lambda c: c["facilities"][0].update({key: "1"}))
        self.assertEqual(self.result(lease(occupancyPpm=500_000, concessionsMinor="100"))["periods"][0]["effectiveRentMinor"], "0")

    def test_every_line_of_a_year(self):
        # Rent: 51.5 rounds to 52, plus 97, less concessions of 2 and 7. Income: 140 + 10 - 50. Works 5, fee 3, interest 60.
        def year(c):
            p = c["periods"][0]
            p.update(rentRoll=[{"id": "a", "annualRentMinor": "103", "occupancyPpm": 500_000, "concessionsMinor": "2"},
                               {"id": "b", "annualRentMinor": "97", "occupancyPpm": 1_000_000, "concessionsMinor": "7"}],
                     otherIncomeMinor="10", propertyOperatingExpensesMinor="50", capexMinor="5")
            p["debtActions"][0]["fixedFeeMinor"] = "3"
        r = self.result(year); p = r["periods"][0]
        self.assertEqual([p[k] for k in ("grossPotentialRentMinor", "occupiedGrossRentMinor", "concessionsMinor", "effectiveRentMinor", "noiMinor", "investorDistributionMinor")],
                         ["200", "149", "9", "140", "100", "32"])
        self.assertEqual((part(p["noiDebtServiceBreakEvenOccupancy"]), part(p["cashOnCash"])), (F(109, 200), F(32, 400)))  # 50 + 60 - 10 + 9
        self.assertEqual(r["propertyCashFlows"][1]["amountMinor"], "95")

    def test_costs_at_the_purchase_must_be_funded(self):
        # Costs of 30 leave a gap, but the first year's cash covers the year itself.
        r = self.result(lambda c: c.update(acquisitionCostsMinor="10", initialCapexMinor="20"))
        self.assertEqual((r["propertyCashFlows"][0]["amountMinor"], r["acquisitionFundingGapMinor"], r["periods"][0]["fundingShortfallMinor"]), ("-1030", "30", "0"))
        self.assertEqual((r["computationStatus"], r["investorIrr"]["status"]), ("unfunded_scenario", "unavailable"))

    def test_the_reserve_is_funded_kept_and_returned(self):
        r = self.result(lambda c: c.update(reserveCashMinor="50"))
        self.assertEqual((r["acquisitionFundingGapMinor"], r["periods"][0]["fundingShortfallMinor"]), ("50", "10"))
        self.assertEqual([(p["investorDistributionMinor"], p["closingCashMinor"]) for p in r["periods"]], [("0", "40"), ("30", "50")])
        self.assertEqual(r["exit"]["equityExitAfterPayoffRequirementMinor"], "450")  # 50 + 1,000 - 600

    def test_a_gap_in_the_first_year_is_remembered(self):
        def change(c):
            c.update(equityContributionMinor="450", reserveCashMinor="50"); c["periods"][0]["propertyOperatingExpensesMinor"] = "160"
        r = self.result(change)
        self.assertEqual((r["acquisitionFundingGapMinor"], [p["fundingShortfallMinor"] for p in r["periods"]]), ("0", ["20", "0"]))
        self.assertEqual((r["computationStatus"], r["investorIrr"]["status"]), ("unfunded_scenario", "unavailable"))

    def test_service_covers_every_loan(self):
        def two(c):
            c["facilities"] = [{**deepcopy(c["facilities"][0]), "id": i, "priority": n, "commitmentMinor": "300"} for n, i in enumerate("ab")]
            for p in c["periods"]:
                draw = "300" if p["debtActions"][0]["drawMinor"] != "0" else "0"
                p["debtActions"] = [{**p["debtActions"][0], "facilityId": i, "drawMinor": draw} for i in "ab"]
        self.assertEqual(self.result(two)["periods"][0]["debtServiceDueMinor"], "60")

    def test_unpaid_amounts_in_the_last_year_are_repaid_at_exit(self):
        # A fee of 1,000 takes the 100 of cash. 600 + 900 + 60 is owed against a sale of 1,000.
        r = self.result(lambda c: c["periods"][1]["debtActions"][0].update(fixedFeeMinor="1000"))
        self.assertEqual((r["outstandingDebtAndArrearsBeforeExitMinor"], r["exit"]["exitFundingGapMinor"]), ("1560", "560"))

    def test_loans_that_cannot_be_prepaid(self):
        # Due on the exit date: 40 of the 600 is paid from cash and the sale repays 560.
        r = self.result(lambda c: c["facilities"][0].update(prepayAllowed=False, maturityDate="2028-01-01"))
        self.assertEqual((r["outstandingDebtAndArrearsBeforeExitMinor"], r["exit"]["equityExitAfterPayoffRequirementMinor"]), ("560", "440"))
        def repaid(c):
            c["equityContributionMinor"] = "960"; c["facilities"][0].update(prepayAllowed=False, commitmentMinor="40")
            c["periods"][0]["debtActions"][0]["drawMinor"] = "40"; c["periods"][1]["debtActions"][0]["scheduledPrincipalMinor"] = "40"
        self.assertEqual(self.result(repaid)["outstandingDebtAndArrearsBeforeExitMinor"], "0")

    def test_the_sale(self):
        # 100 / 15% is 666.67. A tenth of 667 is 66.7, plus 5. 667 - 72 - 600 leaves a gap of 5.
        e = self.result(lambda c: c.update(exitCapRatePpm=150_000, sellingCostPpm=100_000, exitFixedCostMinor="5"))["exit"]
        self.assertEqual([e[k] for k in ("grossSaleMinor", "sellingCostsMinor", "netSaleMinor", "exitFundingGapMinor")], ["667", "72", "595", "5"])
        r = self.result(lambda c: c.update(exitNextYearNoiMinor="60"))  # the sale repays the loan exactly
        self.assertEqual((r["exit"]["equityExitAfterPayoffRequirementMinor"], r["computationStatus"], r["investorIrr"]["status"]), ("0", "funded_scenario", "unique"))


class Portfolio(Base):
    run_model, build = staticmethod(portfolio_optimiser), staticmethod(portfolio)

    def test_market_refusals(self):
        def period(**values):
            return lambda c: [c["market"][k].update(values) for k in ("period", "covariancePeriod")]
        market = lambda **values: lambda c: c["market"].update(values)
        for code, change in [
            ("PERIOD_CONTEXT", period(start="2025-12-31")), ("PERIOD_CONTEXT", period(endExclusive="2026-01-01")), ("PERIOD_CONTEXT", period(returnType="log")),
            ("ASSET_LIMIT", market(assetIds=list("abcde"))), ("ASSET_ALIGNMENT", market(assetIds=["a", "a"], covarianceAssetIds=["a", "a"])),
            ("RETURN_DIMENSION", market(expectedReturns=["0.1"])),
            ("COVARIANCE_NOT_PSD", market(covariance=[["0", "0"], ["0", "-1"]])),        # the leading minors are both zero
            ("COVARIANCE_NOT_PSD", market(covariance=[["0", "0.1"], ["0.1", "0"]])),     # 0 x 0 - 0.1 x 0.1
        ]:
            with self.subTest(code=code):
                self.refused(code, change)
        self.assertEqual(self.result(market(covarianceAsOfDate="2026-01-01", expectedReturns=["-1", "0.2"]))["computationStatus"], "optimal")

    def test_limit_refusals(self):
        group = lambda i="g", assets=("a",), cap="1": {"id": i, "assetIds": list(assets), "maxWeight": cap}
        for code, values in [
            ("BOUND_DIMENSION", {"upper": ["1"]}), ("WEIGHT_RANGE", {"upper": ["1.1", "1"]}), ("WEIGHT_RANGE", {"lower": ["-0.1", "0"]}),
            ("GROUP_LIMIT", {"groups": [group("x"), group("y"), group("z")]}), ("GROUP_ID", {"groups": [group(), group()]}), ("GROUP_ID", {"groups": [group(assets=())]}),
            ("GROUP_ASSETS", {"groups": [group(assets=("z",))]}), ("GROUP_ASSETS", {"groups": [group(assets=("a", "a"))]}), ("WEIGHT_RANGE", {"groups": [group(cap="1.1")]}),
            ("CURRENT_DIMENSION", {"currentWeights": ["1"]}), ("CURRENT_BUDGET", {"currentWeights": ["-0.5", "1.5"]}),
            ("TURNOVER_CONTEXT", {"maxTurnover": "0.5"}), ("TURNOVER_CONTEXT", {"currentWeights": ["0.5", "0.5"], "maxTurnover": "1.1"}),
        ]:
            with self.subTest(code=code, values=values):
                self.refused(code, lambda c: c["limits"].update(values))

    def test_objective(self):
        self.refused("OBJECTIVE_POLICY", lambda c: c.update(objective="maximum_return"))
        self.refused("OBJECTIVE_POLICY", lambda c: c.update(riskAversion="0"))
        # With an aversion of 4: 0.16 a - 0.1 = 0.36 (1 - a) - 0.2, so a = 0.26 / 0.52.
        self.assertEqual(weights(self.result(lambda c: c.update(objective="mean_variance", riskAversion="4"))), [F(1, 2), F(1, 2)])

    def test_two_limits_can_bind_at_once(self):
        def three(c):
            c["objective"] = "mean_variance"
            c["market"].update(assetIds=list("abc"), covarianceAssetIds=list("abc"), assetCurrencies=["USD"] * 3, expectedReturns=["0", "0.1", "1"],
                               covariance=[["0.04" if i == j else "0" for j in range(3)] for i in range(3)])
            c["limits"].update(lower=["0"] * 3, upper=["1", "1", "0.5"])
        self.assertEqual(weights(self.result(three)), [0, F(1, 2), F(1, 2)])  # c is at its upper limit and a at its lower one

    def test_the_ridge_is_reported_separately(self):
        # 0.05 and 0.10 with the ridge: weights 2/3 and 1/3. Without it, (0.04 x 4 + 0.09) / 9.
        r = self.result(lambda c: c["market"].update(ridge="0.01"))
        self.assertEqual((weights(r), part(r["effectiveVariance"]), part(r["variance"])), ([F(2, 3), F(1, 3)], F(1, 30), F(1, 36)))


class CreditScore(Base):
    run_model, build = staticmethod(score_borrower), staticmethod(credit)

    def test_boundaries(self):
        self.refused("DUPLICATE_FEATURE", lambda c: c["scorecard"]["features"][1].update(name="dti"))
        r = self.result(lambda c: c["applicant"]["features"].update(dti=feat("0.5", "2024-06-01"), tradelines=feat("3")))
        self.assertEqual((r["computationStatus"], r["escalations"]), ("completed", ["GREY_BAND_PD"]))  # seen on the day; 3 lines is the minimum


class CreditEvaluation(Base):
    run_model, build = staticmethod(evaluate_scorecard), staticmethod(evaluation)

    @staticmethod
    def row(i, **values):
        return lambda c: c["rows"][i].update(values)

    def test_label_window(self):
        self.refused("LABEL_WINDOW", self.row(2, featuresObservedBy="2021-01-14", defaultDate="2021-01-15"))  # the day it was granted
        self.refused("LABEL_WINDOW", self.row(3, defaultDate="2021-06-01"))                                   # it did not default
        self.assertEqual(self.result(self.row(2, defaultDate="2022-01-15"))["test"]["defaults"], 2)           # the last day of the window
        r = self.result(self.row(6, originationDate="2023-01-01", featuresObservedBy="2023-01-01"))
        self.assertEqual((r["immatureExcluded"], r["test"]["count"]), (0, 5))                                 # its window ends on the evaluation date

    def test_split_and_edges(self):
        self.refused("OUT_OF_TIME", self.row(0, originationDate="2021-01-15", featuresObservedBy="2021-01-15"))
        self.refused("DUPLICATE_LOAN", self.row(3, loanId="a"))
        for edges in (["0.1", "1"], ["0", "0.9"], ["0", "0.5", "0.5", "1"]):
            self.refused("CALIBRATION_EDGES", lambda c: c.update(calibrationEdges=edges))

    def test_scores_on_an_edge(self):
        def edge(c):
            c["rows"][2]["pd"], c["rows"][3]["pd"] = "1", "0.5"
        self.assertEqual([b["count"] for b in self.result(edge)["calibration"]], [1, 3])
        p = self.result(lambda c: c.update(approvalCutoffs=["0.7"]))["approvalPolicy"][0]  # 0.7 itself is declined
        self.assertEqual((p["approvalRate"], p["defaultsDeclinedShare"]), ("0.250000000000", "1.000000000000"))

    def test_only_the_test_part_is_reported(self):
        r = self.result()
        self.assertEqual(r["test"]["calibrationInTheLarge"], "0.150000000000")  # 2.6 / 4 - 2 / 4
        self.assertEqual({g: s["count"] for g, s in r["bySubgroup"].items()}, {"A": 1, "B": 3})


class CreditFit(Base):
    run_model, build = staticmethod(fit_scorecard), staticmethod(lambda: fit_config(two_groups()))

    def test_refusals(self):
        self.refused("DUPLICATE_LOAN", lambda c: c["rows"][1].update(loanId="L0"))
        self.refused("DUPLICATE_FEATURE", lambda c: c.update(features=c["features"] * 2))

    def test_log_loss_is_an_average(self):
        expected = -(math.log(1 / 4) + 3 * math.log(3 / 4) + 4 * math.log(1 / 2)) / 8
        self.assertAlmostEqual(float(self.result()["trainingLogLoss"]), expected, places=10)

    def test_a_very_large_coefficient_is_not_offered(self):
        # The feature is 0 or 0.001, so the coefficient is ln 3 / 0.001 = 1,099.
        def small(c):
            c["rows"] = [fit_loan(i, r["defaulted"], {"flag": 0.001 * int(r["features"]["flag"])}) for i, r in enumerate(two_groups())]
        r = self.result(small)
        self.assertEqual((r["fitStatus"], r["computationStatus"], r["unavailableReason"], r["scorecard"]), ("converged", "unavailable", "COEFFICIENT_RANGE", None))


if __name__ == "__main__":
    unittest.main()
