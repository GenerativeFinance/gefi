"""GF-M42 (#154): reserve account, distribution lock-up and coverage accounting.

The retained study ``project-finance-2026-12-04`` already pins the DSCR boundary (equal cover is
compliant, one ppm above it breaches). These tests cover what it does not: the LLCR boundary, a
partial reserve refill that traps cash on a compliant covenant, a distribution cap that leaves
excess cash in the project, excess construction equity that is never distributed, and the
period-by-period cash, reserve and coverage identities re-derived independently over every
computed period of the retained study, replayed from its digest-pinned inputs.

The base case is ``construction-operation-linked-debt``: 0% interest, reserve target 10, a
construction year funded by 30 equity plus an 80 draw against 100 capex, then two operation
years each with 40 mandatory principal and a loan maturing at the end of the last period.
Every expected value below is derived by hand in the comments; none was read from the producer.
"""
import copy
import json
import unittest
from fractions import Fraction
from pathlib import Path

from gefi_quant.project_finance import project_finance
from reference_study import replay

BASE = json.loads(
    Path(__file__).with_name("project-finance-fixtures.json").read_text()
)["cases"][0]["input"]


def frac(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def base(**top):
    config = copy.deepcopy(BASE)
    config.update(top)
    return config


class LlcrBoundary(unittest.TestCase):
    # DSCR minimum is set to 0 so the LLCR alone decides. Zero discount rate, drawn principal 80.
    # Year 2 LLCR = (CFADS2 + CFADS3) / 80; the year-3 LLCR = CFADS3 / 40 stays far above 1.2.

    def run_with(self, year3_revenue):
        config = base(dscrMinimumPpm=0)
        config["periods"][1]["revenueMinor"] = "40"
        config["periods"][2]["revenueMinor"] = year3_revenue
        return project_finance(config)

    def test_llcr_equal_to_minimum_is_compliant(self):
        # (40 + 56) / 80 = 6/5 = 1.2 exactly. Cash: 10 + 40 - 40 = 10, nothing above the reserve.
        r = self.run_with("56")
        row = r["periods"][1]
        self.assertEqual(frac(row["llcr"]), Fraction(6, 5))
        self.assertEqual(row["covenantStatus"], "compliant_with_declared_definitions")
        self.assertFalse(row["cashTrap"])
        self.assertEqual(r["breachDates"], [])

    def test_llcr_one_minor_unit_below_minimum_breaches(self):
        # (40 + 55) / 80 = 19/16 < 6/5: breach dated at the period end, cash trapped. Year 3 is
        # LLCR 55/40 and compliant: 10 + 55 - 40 = 25, distribute 25 - 10 = 15.
        r = self.run_with("55")
        row = r["periods"][1]
        self.assertEqual(frac(row["llcr"]), Fraction(19, 16))
        self.assertEqual(row["covenantStatus"], "breach")
        self.assertTrue(row["cashTrap"])
        self.assertEqual(r["breachDates"], ["2028-01-01"])
        self.assertEqual(r["periods"][2]["sponsorDistributionMinor"], "15")
        self.assertEqual(r["periods"][2]["closingCashMinor"], "10")


class ReserveAccount(unittest.TestCase):
    def test_reserve_pays_mandatory_service_then_partial_refill_still_traps(self):
        # Ramp-up: year-2 CFADS 30 cannot pay 40, so the 10 reserve pays the rest and is empty
        # (shortfall 10). Year 3 CFADS 45: 0 + 45 - 40 = 5 refills only half the reserve.
        # Minima are lowered to 1.0 so year 3 is covenant compliant (DSCR 45/40, LLCR 45/40):
        # the trap comes from the unrefilled reserve alone, and nothing is distributed.
        config = base(dscrMinimumPpm=1_000_000, llcrMinimumPpm=1_000_000)
        config["periods"][1]["revenueMinor"] = "30"
        config["periods"][2]["revenueMinor"] = "45"
        r = project_finance(config)
        year2, year3 = r["periods"][1], r["periods"][2]
        self.assertEqual(
            [year2["debt"]["facilities"][0]["mandatoryPrincipalPaidMinor"],
             year2["closingCashMinor"], year2["closingReserveMinor"],
             year2["reserveShortfallMinor"], year2["sponsorDistributionMinor"]],
            ["40", "0", "0", "10", "0"],
        )
        self.assertEqual(year3["covenantStatus"], "compliant_with_declared_definitions")
        self.assertEqual(year3["fundingShortfallMinor"], "5")
        self.assertTrue(year3["cashTrap"])
        self.assertEqual(
            [year3["sponsorDistributionMinor"], year3["closingCashMinor"],
             year3["closingReserveMinor"], year3["reserveShortfallMinor"]],
            ["0", "5", "5", "5"],
        )
        self.assertEqual(r["debtTailMinor"], "0")

    def test_full_refill_comes_before_any_distribution(self):
        # Same ramp-up, year 3 CFADS 60: 0 + 60 - 40 = 20; the reserve takes 10 first and only
        # the remaining 10 is distributed although 100 is permitted.
        config = base()
        config["periods"][1]["revenueMinor"] = "30"
        r = project_finance(config)
        year3 = r["periods"][2]
        self.assertFalse(year3["cashTrap"])
        self.assertEqual(
            [year3["sponsorDistributionMinor"], year3["closingCashMinor"],
             year3["closingReserveMinor"], year3["reserveShortfallMinor"]],
            ["10", "10", "10", "0"],
        )

    def test_distribution_cap_leaves_excess_cash_in_the_project(self):
        # Year 2: 10 + 60 - 40 = 30; the cap of 5 leaves 25 (reserve 10 plus 15 retained).
        # Year 3: 25 + 60 - 40 = 45; distribute 45 - 10 = 35. Sponsor receives 5 + 35 = 40,
        # the same total as the uncapped case (20 + 20), only later.
        config = base()
        config["periods"][1]["permittedDistributionMinorMax"] = "5"
        r = project_finance(config)
        self.assertEqual(
            [(p["sponsorDistributionMinor"], p["closingCashMinor"], p["closingReserveMinor"])
             for p in r["periods"][1:]],
            [("5", "25", "10"), ("35", "10", "10")],
        )
        self.assertEqual(
            r["sponsorCashFlows"],
            [{"date": "2026-01-01", "amountMinor": "-30"},
             {"date": "2027-01-01", "amountMinor": "0"},
             {"date": "2028-01-01", "amountMinor": "5"},
             {"date": "2028-12-31", "amountMinor": "35"}],
        )


class ConstructionPhaseTiming(unittest.TestCase):
    def test_excess_construction_equity_is_never_distributed_during_construction(self):
        # Equity 50 instead of 30: 0 - 100 + 50 + 80 draw = 30 at the end of construction, above
        # the reserve by 20, but construction periods are not covenant tested and always trap.
        # Year 2 releases it: 30 + 60 - 40 = 50, distribute 40.
        config = base()
        config["periods"][0]["equityContributionMinor"] = "50"
        r = project_finance(config)
        build, year2 = r["periods"][0], r["periods"][1]
        self.assertEqual(build["covenantStatus"], "not_tested_construction")
        self.assertTrue(build["cashTrap"])
        self.assertEqual((build["sponsorDistributionMinor"], build["closingCashMinor"]), ("0", "30"))
        self.assertEqual((year2["sponsorDistributionMinor"], year2["closingCashMinor"]), ("40", "10"))

    def test_construction_cfads_is_excluded_from_llcr(self):
        # 25 of construction-period revenue raises construction cash but is not loan-life cash:
        # the construction LLCR stays (60 + 60) / 80 = 3/2 and project cash flow is 25 - 100.
        config = base()
        config["periods"][0]["revenueMinor"] = "25"
        r = project_finance(config)
        self.assertEqual(frac(r["periods"][0]["llcr"]), Fraction(3, 2))
        self.assertEqual(r["periods"][0]["closingCashMinor"], "35")
        self.assertEqual(r["projectCashFlows"][0], {"date": "2027-01-01", "amountMinor": "-75"})


class RetainedStudyIdentities(unittest.TestCase):
    """Re-derive cash, reserve and coverage identities over the pinned retained study."""

    def test_every_computed_period_reconciles(self):
        rows = replay("project-finance-2026-12-04")
        checked_periods = 0
        for row in rows:
            observed = row["observed"]
            if "errorCode" in observed:
                continue
            config = row["input"]
            reserve = int(config["reserveCashMinor"])
            dscr_min = Fraction(config["dscrMinimumPpm"], 1_000_000)
            cash = int(config["openingCashMinor"])
            for spec, p in zip(config["periods"], observed["periods"]):
                with self.subTest(case=row["id"], period=p["startDate"]):
                    cfads = (int(spec["revenueMinor"]) - int(spec["cashOperatingCostMinor"])
                             - int(spec["taxPaidMinor"]) - int(spec["workingCapitalIncreaseMinor"])
                             - int(spec["maintenanceCapexMinor"]))
                    self.assertEqual(int(p["cfadsMinor"]), cfads)
                    loans = p["debt"]["facilities"]
                    service = sum(int(f["interestDueMinor"]) + int(f["mandatoryPrincipalDueMinor"])
                                  for f in loans)
                    self.assertEqual(int(p["debtServiceDueMinor"]), service)
                    if service:
                        self.assertEqual(frac(p["dscr"]), Fraction(cfads, service))
                    else:
                        self.assertEqual(p["dscr"]["status"], "undefined")
                    draws = sum(int(f["drawMinor"]) for f in loans)
                    paid = sum(int(f[k]) for f in loans for k in
                               ("feesPaidMinor", "interestPaidMinor",
                                "mandatoryPrincipalPaidMinor", "sweepPrincipalPaidMinor"))
                    before = (cash + cfads - int(spec["constructionCapexMinor"])
                              + int(spec["equityContributionMinor"]) + draws - paid)
                    distribution = int(p["sponsorDistributionMinor"])
                    cash = before - distribution
                    self.assertEqual(int(p["closingCashMinor"]), cash)
                    if p["cashTrap"]:
                        self.assertEqual(distribution, 0)
                    else:
                        self.assertEqual(distribution, min(
                            int(spec["permittedDistributionMinorMax"]), max(0, before - reserve)))
                    self.assertEqual(int(p["closingReserveMinor"]), min(reserve, max(0, cash)))
                    self.assertEqual(int(p["reserveShortfallMinor"]),
                                     reserve - int(p["closingReserveMinor"]))
                    if spec["phase"] == "construction":
                        self.assertEqual(p["covenantStatus"], "not_tested_construction")
                        self.assertTrue(p["cashTrap"])
                    elif p["dscr"]["status"] == "finite" and frac(p["dscr"]) < dscr_min:
                        self.assertEqual(p["covenantStatus"], "breach")
                        self.assertIn(p["endExclusive"], observed["breachDates"])
                    checked_periods += 1
        # 5 computed cases x 3 periods; the two refusals carry no periods.
        self.assertEqual(checked_periods, 15)


if __name__ == "__main__":
    unittest.main()
