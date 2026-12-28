"""Termination compensation taken out of GF-M43 coverage, with deficits first (#155). Hand-worked amounts."""
from copy import deepcopy
from fractions import Fraction as F
import json
from pathlib import Path
import random
import unittest

from gefi_quant.infrastructure import infrastructure
from gefi_quant.infrastructure_operating_coverage import infrastructure_operating_coverage as coverage

CASES = {c["id"]: c["input"] for c in json.loads(Path(__file__).with_name("infrastructure-fixtures.json").read_text())["cases"]}


def terminated(compensation, *, rate=0, second_principal="40", units="30"):
    """100 of construction, 80 borrowed, 60 a year of tariff cash for two years, ended on the loan's maturity."""
    c = deepcopy(CASES["capped-concession-handback"])
    c.update(terminationDate="2028-12-31", terminationCompensationMinor=compensation, handbackCostMinor="0")
    c["project"]["loanDiscountRatePpmPerPeriod"] = rate
    c["project"]["periods"][2]["debtActions"][0]["scheduledPrincipalMinor"] = second_principal
    c["operatingDrivers"][2]["fullPeriodUnits"] = units
    return c


def number(value):
    return F(int(value["numerator"]), int(value["denominator"]))


class OperatingCoverageTests(unittest.TestCase):
    def test_a_last_period_passes_only_because_of_the_payment(self):
        # Final year: 10 trips at 2 is 20 of revenue against 40 of principal. With 40 of compensation, 60/40.
        result = coverage(terminated("40", units="10"))
        row = result["coverage"]["periods"][2]
        self.assertEqual((number(row["reported"]["dscr"]), number(row["operating"]["dscr"])), (F(3, 2), F(1, 2)))
        self.assertEqual((row["reported"]["covenantStatus"], row["operating"]["covenantStatus"]), ("compliant_with_declared_definitions", "breach"))
        self.assertTrue(row["breachHiddenByCompensation"])
        self.assertEqual(result["fundingDeficits"], [])
        self.assertFalse(result["coverage"]["decisionReady"])
        self.assertEqual(result["coverage"]["notReadyReasons"], ["covenant_breach_hidden_by_termination_compensation"])

    def test_the_payment_also_lifts_an_earlier_loan_life_ratio(self):
        # At the end of 2027, 80 is outstanding. Reported: 60 + 20 + 40 = 120 over 80. Operating: 80 over 80, under 1.2.
        row = coverage(terminated("40", units="10"))["coverage"]["periods"][1]
        self.assertEqual((number(row["reported"]["llcr"]), number(row["operating"]["llcr"])), (F(3, 2), F(1)))
        self.assertEqual(number(row["reported"]["dscr"]), number(row["operating"]["dscr"]))
        self.assertTrue(row["breachHiddenByCompensation"])

    def test_discounting_of_the_removed_payment(self):
        # At 25% a period: (20 + 40) / 1.25 over 40 falls to 20 / 1.25 over 40 in the last period.
        rows = coverage(terminated("40", rate=250_000, units="10"))["coverage"]["periods"]
        self.assertEqual((number(rows[2]["reported"]["llcr"]), number(rows[2]["operating"]["llcr"])), (F(6, 5), F(2, 5)))
        self.assertEqual(number(rows[1]["operating"]["llcr"]), (60 / F(5, 4) + 20 / F(25, 16)) / 80)

    def test_without_compensation_nothing_moves(self):
        for c in (CASES["capped-concession-handback"], terminated("0")):
            result = coverage(c)
            self.assertTrue(result["coverage"]["decisionReady"])
            for row in result["coverage"]["periods"]:
                self.assertEqual(row["reported"], row["operating"])

    def test_a_deficit_comes_before_good_ratios(self):
        # A reserve the project cannot fill leaves both covenants met.
        c = terminated("0")
        c["project"]["reserveCashMinor"] = "25"
        result = coverage(c)
        self.assertEqual(result["fundingDeficits"], [{"date": "2027-01-01", "unpaidMandatoryMinor": "0", "reserveShortfallMinor": "15"}])
        self.assertEqual(result["coverage"]["breachDates"], [])
        self.assertEqual(result["coverage"]["notReadyReasons"], ["funding_deficit"])
        self.assertLess(list(result).index("fundingDeficits"), list(result).index("coverage"))

    def test_loan_maturing_before_the_end_keeps_its_ratio(self):
        c = terminated("40", second_principal="0", units="10")
        c["project"]["facilities"][0]["maturityDate"] = "2028-01-01"
        c["project"]["periods"][1]["debtActions"][0]["scheduledPrincipalMinor"] = "0"
        result = coverage(c)
        self.assertEqual(result["coverage"]["periods"][1]["reported"], result["coverage"]["periods"][1]["operating"])

    def test_a_concession_ended_before_operation_keeps_its_loan_life_ratio_at_zero(self):
        # Completed on the day it ends, so every period is construction and none counts toward loan-life cash flow. The
        # 40 of compensation was never in that ratio. It is in the last period's DSCR: 40/40, and 0/40 without it.
        c = terminated("40")
        c["completionDate"], c["concessionEndExclusive"] = "2028-12-31", "2029-12-31"
        c["project"]["openingCashMinor"] = "200"
        rows = coverage(c)["coverage"]["periods"]
        self.assertEqual([row["phase"] for row in rows], ["construction"] * 3)
        for row in rows:
            self.assertEqual((number(row["reported"]["llcr"]), number(row["operating"]["llcr"])), (0, 0))
        self.assertEqual((number(rows[2]["reported"]["dscr"]), number(rows[2]["operating"]["dscr"])), (1, 0))
        self.assertEqual({row["operating"]["covenantStatus"] for row in rows}, {"not_tested_construction"})

    def test_breach_shows_when_the_other_ratio_is_unavailable(self):
        # Ended a year before the loan's maturity: 60 of revenue and 40 of compensation against 80 repaid, no LLCR.
        c = deepcopy(CASES["early-termination-compensation"])
        c["project"]["facilities"][0]["maturityDate"] = "2028-12-31"
        row = coverage(c)["coverage"]["periods"][1]
        self.assertEqual((number(row["reported"]["dscr"]), number(row["operating"]["dscr"])), (F(5, 4), F(3, 4)))
        self.assertEqual(row["operating"]["llcr"]["status"], "unavailable")
        self.assertEqual((row["reported"]["covenantStatus"], row["operating"]["covenantStatus"]), ("unavailable", "breach"))
        self.assertEqual(coverage(c)["coverage"]["notReadyReasons"], ["covenant_breach_hidden_by_termination_compensation", "coverage_unavailable"])

    def test_stopped_schedule_and_remaining_debt_are_not_ready(self):
        c = terminated("0")
        c["operatingDrivers"][1]["utilizationPpm"] = 0
        stopped = coverage(c)
        self.assertEqual(stopped["computationStatus"], "blocked_default_terms_required")
        self.assertEqual(stopped["coverage"]["notReadyReasons"], ["funding_deficit", "debt_outstanding_at_concession_end", "schedule_stopped_before_concession_end"])

    def test_operating_ratios_match_a_run_without_the_payment(self):
        rng, dependent = random.Random(155), 0
        for _ in range(200):
            c = terminated(str(rng.randint(1, 60)), rate=rng.choice([0, 50_000, 100_000]), units=str(rng.randint(10, 40)))
            c["project"]["periods"][1]["permittedDistributionMinorMax"] = "0"
            without = deepcopy(c)
            without["terminationCompensationMinor"] = "0"
            before = deepcopy(c)
            rows, plain = coverage(c)["coverage"]["periods"], infrastructure(without)["projectFinance"]["periods"]
            self.assertEqual(c, before)
            self.assertEqual(len(rows), len(plain))
            for row, other in zip(rows, plain):
                self.assertEqual(row["operating"], {key: other[key] for key in ("dscr", "llcr", "covenantStatus")})
                dependent += row["breachHiddenByCompensation"]
        self.assertGreater(dependent, 20)


if __name__ == "__main__":
    unittest.main()
