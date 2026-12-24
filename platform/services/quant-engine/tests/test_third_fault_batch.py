"""Rules of GF-M08, GF-M27, GF-M31 and GF-M42 that no quant-engine test checked before (#1236).

The faults are in ci/financial-faults, in the file for each model. Amounts are in minor units and worked out by hand.
"""
from copy import deepcopy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.mortgage_hazard import evaluate_hazards, project_mortgage, schedule
from gefi_quant.project_finance import project_finance
from gefi_quant.recapitalization import recapitalization, recapitalization_funding_priority
from gefi_quant.startup import startup_model
from test_mortgage_hazard import config as mortgage, evaluation, loan


def fixture(name, index=0):
    path = Path(__file__).with_name(f"{name}-fixtures.json")
    return deepcopy(json.loads(path.read_text())["cases"][index]["input"])


def part(value):
    return F(int(value["numerator"]), int(value["denominator"]))


class Base(unittest.TestCase):
    def refused(self, code, change, run=None):
        c = self.build(); change(c)
        with self.assertRaises(NumericalError) as raised:
            (run or self.run_model)(c)
        self.assertEqual(raised.exception.code, code)
        return raised.exception.field

    def result(self, change=lambda c: None):
        c = self.build(); change(c)
        return self.run_model(c)


class ProjectFinance(Base):
    """A year of construction for 100, then two years that each bring in 60. Loans carry no interest; the reserve is 10."""
    run_model, build = staticmethod(project_finance), staticmethod(lambda: fixture("project-finance"))

    @staticmethod
    def loans(*terms, equity="30"):
        """terms: for each loan its maturity, draw, and the principal scheduled in each operating year."""
        def change(c):
            template = c["facilities"][0]
            c["facilities"] = [{**deepcopy(template), "id": f"l{i}", "priority": i, "maturityDate": t[0], "commitmentMinor": str(t[1])} for i, t in enumerate(terms)]
            c["periods"][0]["equityContributionMinor"] = equity
            for y, period in enumerate(c["periods"]):
                period["debtActions"] = [{"facilityId": f"l{i}", "drawMinor": str(t[1]) if y == 0 else "0", "fixedFeeMinor": "0",
                                          "scheduledPrincipalMinor": "0" if y == 0 else str(t[2][y - 1])} for i, t in enumerate(terms)]
        return change

    def test_ratios_cover_every_loan(self):
        # 40 falls due on the first loan and 10 on the second: 60 / 50. Both years bring 120 for a balance of 80.
        r = self.result(self.loans(("2028-01-01", 40, (40, 0)), ("2028-12-31", 40, (10, 30))))
        first, second = r["periods"][1:]
        self.assertEqual((first["debtServiceDueMinor"], part(first["dscr"]), part(first["llcr"])), ("50", F(6, 5), F(3, 2)))
        self.assertEqual((part(second["dscr"]), part(second["llcr"]), r["debtTailMinor"]), (2, 2, "0"))

    def test_a_repaid_loan_does_not_extend_the_loan_life(self):
        r = self.result(self.loans(("2030-01-01", 40, (40, 0)), ("2028-12-31", 40, (10, 30))))
        self.assertEqual(r["periods"][1]["llcr"]["reason"], "incomplete_loan_life_cashflows")
        self.assertEqual(part(r["periods"][2]["llcr"]), 2)

    def test_cash_after_the_last_maturity_does_not_count(self):
        # Only the first operating year is inside the loan life: 60 for a balance of 50.
        r = self.result(self.loans(("2028-01-01", 50, (50, 0)), equity="60"))
        self.assertEqual(part(r["periods"][1]["llcr"]), F(6, 5))

    def test_a_low_service_ratio_is_a_breach_on_its_own(self):
        # 60 for service of 60 is below 1.2, while the loan life ratio is 120 / 80 = 1.5.
        r = self.result(self.loans(("2028-12-31", 80, (60, 20))))
        self.assertEqual((part(r["periods"][1]["dscr"]), part(r["periods"][1]["llcr"]), r["periods"][1]["covenantStatus"]), (1, F(3, 2), "breach"))
        self.assertEqual((r["breachDates"], r["periods"][1]["sponsorDistributionMinor"]), (["2028-01-01"], "0"))

    def test_refusals_and_limits(self):
        self.refused("PROJECT_PERIOD_GRID", lambda c: c["periods"][2].update(endExclusive="2029-01-01"))
        self.refused("PROJECT_PERIOD_GRID", lambda c: c["periods"][2].update(startDate="2028-01-02", endExclusive="2029-01-01"))
        self.refused("PROJECT_PHASE", lambda c: c["periods"][1].update(phase="testing"))
        self.refused("PERIOD_LIMIT", lambda c: c.update(periods=(c["periods"] * 41)[:121]))
        def unused_rate(c):  # the rate is checked even when nothing is borrowed
            self.loans(("2028-12-31", 0, (0, 0)), equity="100")(c); c["loanDiscountRatePpmPerPeriod"] = -1_000_001
        self.refused("INVALID_INTEGER", unused_rate)


class Recapitalization(Base):
    """Cash of 20 and a new loan of 200 repay 100 plus 10 of interest and fees, with costs of 5."""
    run_model, build = staticmethod(recapitalization), staticmethod(lambda: fixture("recapitalization"))

    def test_every_old_loan_is_repaid(self):
        # 110 and 43 are repaid, so 220 less 153 less 5 leaves 62 of the 100 asked for.
        r = self.result(lambda c: c["oldFacilities"].append({"id": "second", "principalMinor": "40", "accruedInterestMinor": "2", "prepaymentFeeMinor": "1"}))
        self.assertEqual((r["oldPrincipalMinor"], r["payoffMinor"], r["distributionMinor"], r["unfulfilledDistributionMinor"]), ("140", "153", "62", "38"))

    def test_every_new_loan_is_a_source(self):
        def second(c):
            debt = c["proposedDebt"]
            debt["facilities"].append({**debt["facilities"][0], "id": "second", "priority": 1, "openingPrincipalMinor": "50"})
            debt["periods"][0]["actions"].append({**debt["periods"][0]["actions"][0], "facilityId": "second"})
        r = self.result(second)
        self.assertEqual((r["newPrincipalMinor"], r["sourcesMinor"]), ("250", "270"))

    def test_the_new_debt_matches_the_transaction(self):
        for values in ({"currency": "EUR"}, {"minorDigits": 0}, {"openingCashMinor": "1"}):
            self.refused("REFINANCING_DEBT_CONTEXT", lambda c: c["proposedDebt"].update(values))
        self.refused("REFINANCING_DEBT_CONTEXT", lambda c: c.update(closingDate="2025-12-31"))
        for key in ("openingUnpaidInterestMinor", "openingUnpaidFeesMinor"):
            self.refused("NEW_DEBT_ARREARS", lambda c: c["proposedDebt"]["facilities"][0].update({key: "1"}))

    def test_no_leverage_on_a_loss_and_other_limits(self):
        r = self.result(lambda c: c.update(covenantEbitdaMinor="-50"))
        self.assertEqual((r["netLeverage"], r["suppliedCovenantHeadroom"], r["netLeverageStatus"]), (None, None, "undefined_nonpositive_ebitda"))
        self.refused("NEGATIVE_DOMAIN", lambda c: c.update(requestedDistributionMinor="-1"))
        def old(count):
            return lambda c: c.update(oldFacilities=[{"id": f"o{i}", "principalMinor": "1", "accruedInterestMinor": "0", "prepaymentFeeMinor": "0"} for i in range(count)])
        self.assertEqual(self.result(old(50))["payoffMinor"], "50")
        self.refused("OLD_FACILITY_LIMIT", old(51))

    def test_nothing_is_withheld_when_nothing_was_proposed(self):
        c = self.build(); c["requestedDistributionMinor"] = "0"
        c["proposedDebt"]["periods"][0]["operatingCashFlowMinor"] = "-200"  # cash of 105 cannot pay for this
        r = recapitalization_funding_priority(c)
        self.assertEqual((r["computationStatus"], r["distributionWithheldForDebtFunding"]), ("blocked_debt_funding", False))


class Startup(Base):
    """Ten customers at 100 a month, two new ones a month, bills collected after 15 days."""
    run_model, build = staticmethod(startup_model), staticmethod(lambda: fixture("startup"))

    def test_an_opening_invoice_is_collected_after_the_delay(self):
        # 20 January plus 15 days is 4 February, so 300 joins the 1,200 of the second month.
        r = self.result(lambda c: c.update(openingInvoices=[{"id": "old", "dueDate": "2026-01-20", "unpaidMinor": "300", "currency": "USD"}]))
        self.assertEqual([p["receiptsMinor"] for p in r["periods"]], ["0", "1500"])
        self.assertEqual([p["closingCashMinor"] for p in r["periods"]], ["940", "1705"])

    def test_the_first_of_a_month_belongs_to_that_month(self):
        def change(c):
            c.update(collectionDelayDays=1); c["funding"][0]["date"] = "2026-02-01"
        r = self.result(change)  # 31 January plus one day
        self.assertEqual([(p["receiptsMinor"], p["equityFundingMinor"]) for p in r["periods"]], [("0", "0"), ("1200", "500")])

    def test_customers_and_costs_round_half_to_even(self):
        def change(c):
            c.update(openingCustomers=0, monthlyPriceMinor="3")
            c["periods"][0]["leads"] = 3  # 1.5 new customers
        first = self.result(change)["periods"][0]
        # Two customers at 3 bring in 6; a quarter of that is 1.5.
        self.assertEqual((first["newCustomers"], first["costOfRevenueMinor"]), (2, "2"))

    def test_no_burn_has_no_end(self):
        def change(c):
            c.update(openingCustomers=0, hires=[])
            for period in c["periods"]:
                period.update(leads=0, operatingExpenseMinor="0")
        r = self.result(change)
        self.assertEqual((r["projection"]["currentNetBurnMinor"], r["projection"]["staticRunway"]["status"]), ("0", "unbounded"))

    def test_the_stale_warning_is_passed_on(self):
        r = self.result(lambda c: c.update(sourceObservedOn="2025-12-31", stalePolicy="allow_with_warning"))
        self.assertEqual((r["dataFreshness"]["status"], r["warnings"]), ("stale", ["stale_source_observation"]))

    def test_refusals_and_limits(self):
        self.refused("UNSUPPORTED_STARTUP_POLICY", lambda c: c.update(contractPolicy="annual_prepaid"))
        self.refused("PERIOD_START_REQUIRED", lambda c: c.update(startDate="2026-01-02"))
        self.refused("PERIOD_LIMIT", lambda c: c.update(periods=c["periods"][:1] * 121))
        for key in ("churnPpm", "grossMarginPpm"):
            self.refused("INVALID_INTEGER", lambda c: c.update({key: 1_000_001}))


class MortgageHazard(Base):
    run_model, build = staticmethod(project_mortgage), staticmethod(mortgage)

    def test_a_zero_rate_schedule_ends_at_zero(self):
        self.assertEqual(schedule(100, F(0), 3), (33, [100, 67, 34, 0], [0, 0, 0]))  # the last instalment is 34
        self.assertEqual(schedule(5, F(0), 8)[1], [5, 4, 3, 2, 1, 0, 0, 0, 0])      # 0.625 rounds to 1, so it ends early

    def test_house_prices_drift_from_the_second_month(self):
        r = self.result(lambda c: c["scenario"].update(hpiMonthlyChangePercent="1"))
        # 120,000 / 200,000, then 80,397 / 202,000.
        self.assertEqual([p["ltv"] for p in r["periods"][:2]], ["0.600000000000", "0.398004950495"])

    def test_the_current_month_counts_in_the_loan_age(self):
        # The loan is 10 months old, so the first projected month is its 11th: exp(11 - 11) = 1, and 1 / 3.
        r = self.result(lambda c: c["model"]["default"].update(intercept="-11", age="1"))
        self.assertEqual(r["periods"][0]["defaultHazard"], "0.333333333333")

    def test_recoveries_are_investor_cash(self):
        self.assertEqual(self.result()["periods"][0]["investorCashMinor"], "84001")  # 800 + 13,201 + 40,000 + 30,000

    def test_the_property_value_is_positive(self):
        self.assertEqual(self.refused("NONPOSITIVE_DOMAIN", lambda c: c["loan"].update(propertyValueMinor="0")), "loan.balanceMinor/propertyValueMinor")


class MortgageEvaluation(Base):
    run_model, build = staticmethod(evaluate_hazards), staticmethod(evaluation)

    def test_an_event_in_the_horizon_month_has_happened(self):
        # Loan B prepays in month 1. Squared errors are 0.1, 0.4 - 1, 0.1 and 0.1: 0.39 / 4.
        r = self.result(lambda c: c["loans"][2]["predicted"]["1"].update(prepay="0.4"))["byHorizon"]["1"]
        self.assertEqual((r["observedPrepay"], r["brierPrepay"]), ("0.250000000000", "0.097500000000"))

    def test_training_history_ends_before_the_test_period(self):
        def history(start):
            return lambda c: c["loans"].__setitem__(0, loan("train", ["current"] * 3, {}, "sv-a", "2020", "train", start))
        self.result(history(2022 * 12 + 9))                              # October to December 2022
        self.refused("SPLIT_LEAKAGE", history(2022 * 12 + 10))           # January 2023 is the first test month

    def test_refusals(self):
        self.refused("HORIZON_ORDER", lambda c: c.update(horizons=[3, 1]))
        self.refused("DUPLICATE_LOAN", lambda c: c["loans"].append(c["loans"][1]))
        self.refused("CUMULATIVE_DECREASE", lambda c: c["loans"][1]["predicted"]["3"].update(prepay="0.05"))


if __name__ == "__main__":
    unittest.main()
