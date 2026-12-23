"""GF-M43 (#155): financing, concession and return scenario sensitivity of infrastructure-1.0.0.

The registered GF-M43 protocol reports NPV deltas for completion delay, tariff cap, maintenance
spike and early termination. It has no financing scenario, no hand-back or compensation
sensitivity and no IRR check. These tests add them on the retained reference case
``reference-capped-toll-handback`` of ``infrastructure-2026-12-04`` (loaded from its
digest-pinned inputs), with every expected value derived by hand below.

Reference case: 100 capex in 2026 funded by 30 equity and an 80 loan at 0%, reserve target 10.
Two operating years of 30 trips at min(tariff 3, cap 2) = 2 give revenue 60 each; the final
year carries the hand-back cost 10, so CFADS is 60 then 50. Principal 40 + 40. Project cash
flows (dated at each period end) are -100, 60, 50; project NPV at 0% is 10.

These are arithmetic sensitivity checks only. They are not predictive evidence and do not
change the experiment status, which stays ``not_run``.
"""
import copy
import hashlib
import json
import math
import unittest
from fractions import Fraction
from pathlib import Path

from gefi_quant.infrastructure import infrastructure

STUDIES = Path(__file__).with_name("reference_studies")
INPUTS = STUDIES / "infrastructure-2026-12-04-inputs.json"
OBSERVED = json.loads((STUDIES / "infrastructure-2026-12-04-observed.json").read_text())
assert hashlib.sha256(INPUTS.read_bytes()).hexdigest() == OBSERVED["inputSha256"]
REFERENCE = {c["id"]: c for c in json.loads(INPUTS.read_text())["cases"]}[
    "reference-capped-toll-handback"
]["input"]


def scenario(mutate=None):
    config = copy.deepcopy(REFERENCE)
    if mutate:
        mutate(config)
    return config


def run(mutate=None):
    return infrastructure(scenario(mutate))


def npv(result):
    value = result["projectNpvMinor"]
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def flows(result, key):
    return [int(x["amountMinor"]) for x in result["projectFinance"][key]]


def periods(result, field):
    return [p[field] for p in result["projectFinance"]["periods"]]


def lower_leverage(c):
    # 60 debt and 50 equity instead of 80 and 30; principal 30 + 30.
    project = c["project"]
    project["facilities"][0]["commitmentMinor"] = "60"
    project["periods"][0]["debtActions"][0]["drawMinor"] = "60"
    project["periods"][0]["equityContributionMinor"] = "50"
    for p in project["periods"][1:]:
        p["debtActions"][0]["scheduledPrincipalMinor"] = "30"


def priced_debt(equity):
    def mutate(c):
        # 4.5% spread, ACT/360. Interest is rounded half-even per period:
        #   2026 (365 days, 80 drawn): 80 x 0.045 x 365/360 = 3.65 -> 4
        #   2027 (365 days, 80):       3.65 -> 4
        #   2028 (2028-01-01..2028-12-31, 365 days, 40): 1.825 -> 2
        c["project"]["facilities"][0]["spreadPpm"] = 45_000
        c["project"]["periods"][0]["equityContributionMinor"] = equity
    return mutate


def terminate(compensation):
    def mutate(c):
        # Termination at the 2028-01-01 boundary with the outstanding 80 due then.
        c["terminationDate"] = "2028-01-01"
        c["terminationCompensationMinor"] = compensation
        c["project"]["periods"][1]["debtActions"][0]["scheduledPrincipalMinor"] = "80"
    return mutate


class FinancingScenarios(unittest.TestCase):
    def test_project_economics_do_not_depend_on_financing(self):
        base = run()
        for name, mutate in [("leverage-60", lower_leverage), ("priced-4.5pct", priced_debt("34"))]:
            with self.subTest(name):
                r = run(mutate)
                self.assertEqual(r["computationStatus"], "computed")
                self.assertEqual(flows(r, "projectCashFlows"), [-100, 60, 50])
                self.assertEqual(npv(r), npv(base))
                self.assertEqual(r["projectFinance"]["projectIrr"], base["projectFinance"]["projectIrr"])
                self.assertEqual(periods(r, "cfadsMinor"), ["0", "60", "50"])

    def test_lower_leverage_moves_only_sponsor_cash(self):
        # Construction: -100 + 50 + 60 = 10 (the reserve). 2027: 10 + 60 - 30 = 40, distribute 30.
        # 2028: 10 + 50 - 30 = 30, distribute 20. DSCR 60/30 and 50/30, both compliant.
        r = run(lower_leverage)
        self.assertEqual(flows(r, "sponsorCashFlows"), [-50, 0, 30, 20])
        self.assertEqual(periods(r, "debtServiceDueMinor"), ["0", "30", "30"])
        self.assertEqual(r["projectFinance"]["breachDates"], [])

    def test_priced_debt_breaches_the_final_dscr_with_unchanged_project_npv(self):
        # 34 equity funds construction interest: -100 + 34 + 80 - 4 = 10.
        # 2027: service 4 + 40 = 44, DSCR 60/44 compliant; 10 + 60 - 44 = 26, distribute 16.
        # 2028: service 2 + 40 = 42, DSCR 50/42 = 25/21 < 6/5 -> breach, cash trapped at 18.
        r = run(priced_debt("34"))
        pf = r["projectFinance"]
        self.assertEqual(periods(r, "debtServiceDueMinor"), ["4", "44", "42"])
        self.assertEqual(pf["breachDates"], ["2028-12-31"])
        self.assertEqual(Fraction(int(pf["minimumOperationDscr"]["numerator"]),
                                  int(pf["minimumOperationDscr"]["denominator"])), Fraction(25, 21))
        self.assertEqual(flows(r, "sponsorCashFlows"), [-34, 0, 16, 0])
        self.assertEqual(periods(r, "closingCashMinor"), ["10", "10", "18"])
        self.assertEqual(npv(r), 10)

    def test_unfunded_construction_interest_is_a_funding_gap(self):
        # Same pricing with the original 30 equity: -100 + 30 + 80 - 4 = 6, 4 short of the
        # reserve. 2027: 6 + 60 - 44 = 22 refills it, distribute 12. 2028 breaches as above.
        r = run(priced_debt("30"))
        self.assertEqual(periods(r, "fundingShortfallMinor"), ["4", "0", "0"])
        self.assertEqual(periods(r, "reserveShortfallMinor"), ["4", "0", "0"])
        self.assertEqual(flows(r, "sponsorCashFlows"), [-30, 0, 12, 0])
        self.assertEqual(r["computationStatus"], "computed")


class ConcessionScenarios(unittest.TestCase):
    def test_handback_cost_moves_npv_one_for_one_at_zero_discount(self):
        # Final-year CFADS is 60 - handback, so NPV is -100 + 60 + 60 - handback = 20 - handback.
        # At handback 20 the final DSCR is 40/40 = 1 < 1.2: breach and no final distribution.
        for handback, expected_npv, breaches in [("0", 20, []), ("10", 10, []), ("20", 0, ["2028-12-31"])]:
            with self.subTest(handback=handback):
                r = run(lambda c: c.update(handbackCostMinor=handback))
                self.assertEqual(npv(r), expected_npv)
                self.assertEqual(r["operatingTimeline"][-1]["handbackCostMinor"], handback)
                self.assertEqual(r["projectFinance"]["breachDates"], breaches)

    def test_termination_compensation_moves_npv_one_for_one(self):
        # Termination at 2028-01-01: last CFADS = 60 + compensation - 10 handback, so project
        # cash is -100, 50 + compensation and NPV is compensation - 50. +20 compensation -> +20 NPV.
        low, high = run(terminate("40")), run(terminate("60"))
        self.assertEqual((npv(low), npv(high)), (-10, 10))
        self.assertEqual(flows(low, "projectCashFlows"), [-100, 90])
        self.assertEqual(flows(high, "projectCashFlows"), [-100, 110])
        self.assertEqual(len(high["projectFinance"]["periods"]), 2)

    def test_discount_rate_per_period(self):
        # Cash vector [0 at the 2026-01-01 origin, -100, 60, 50 at the period ends], 10% per period:
        # -100/1.1 + 60/1.21 + 50/1.331 = (-121 + 66 + 50)/1.331 = -5000/1331.
        r = run(lambda c: c.update(discountRatePpmPerPeriod=100_000))
        self.assertEqual(npv(r), Fraction(-5000, 1331))
        self.assertEqual(r["discountingBasis"], "equal_period_input_rate_not_annual_rate")


class ReturnMeasures(unittest.TestCase):
    def test_project_irr_matches_the_closed_form_root(self):
        # Flows -100, 60, 50 exactly 365 days apart (ACT/365F): with x = 1/(1+r),
        # 50x^2 + 60x - 100 = 0 -> x = (sqrt(23600) - 60)/100. Without hand-back:
        # 60x^2 + 60x - 100 = 0 -> x = (sqrt(27600) - 60)/120.
        for mutate, x in [(None, (math.sqrt(23600) - 60) / 100),
                          (lambda c: c.update(handbackCostMinor="0"), (math.sqrt(27600) - 60) / 120)]:
            irr = run(mutate)["projectFinance"]["projectIrr"]
            self.assertEqual(irr["status"], "unique")
            self.assertAlmostEqual(irr["annualRate"], 1 / x - 1, places=9)

    def test_terminal_closing_cash_reconciles_project_lender_and_sponsor_cash(self):
        # End-of-life conservation over every scenario:
        #   final closing cash - opening cash
        #     = sum(project cash) - sum(sponsor cash) + sum(draws) - sum(lender payments).
        # In infrastructure-1.0.0 the final closing cash (at least the reserve) is not paid to
        # the sponsor, so it is the reconciling item that sponsorIrr omits: 10 in the reference
        # case, 18 when priced debt traps the final year, 40 when terminated with compensation 60.
        cases = {
            "reference": (None, 10),
            "leverage-60": (lower_leverage, 10),
            "priced-4.5pct": (priced_debt("34"), 18),
            "handback-20": (lambda c: c.update(handbackCostMinor="20"), 10),
            "terminated-40": (terminate("40"), 20),
            "terminated-60": (terminate("60"), 40),
        }
        for name, (mutate, terminal) in cases.items():
            with self.subTest(name):
                r = run(mutate)
                config = scenario(mutate)
                loans = [f for p in r["projectFinance"]["periods"] for f in p["debt"]["facilities"]]
                draws = sum(int(f["drawMinor"]) for f in loans)
                paid = sum(int(f[k]) for f in loans for k in (
                    "feesPaidMinor", "interestPaidMinor",
                    "mandatoryPrincipalPaidMinor", "sweepPrincipalPaidMinor"))
                closing = int(r["projectFinance"]["periods"][-1]["closingCashMinor"])
                self.assertEqual(closing, terminal)
                self.assertEqual(
                    closing - int(config["project"]["openingCashMinor"]),
                    sum(flows(r, "projectCashFlows")) - sum(flows(r, "sponsorCashFlows")) + draws - paid,
                )
                self.assertEqual(r["projectFinance"]["debtTailMinor"], "0")

    def test_terminated_sponsor_receives_nothing_so_its_irr_is_undefined(self):
        # Terminated at 2028-01-01 with compensation 60: project IRR is exactly 10%
        # (-100 then 110 one year later), but the loan life is now incomplete (maturity
        # 2028-12-31 is after the last period), so the LLCR is unavailable and the final cash
        # of 40 is trapped. The sponsor has only the -30 outflow: no IRR is reported.
        r = run(terminate("60"))
        pf = r["projectFinance"]
        self.assertAlmostEqual(pf["projectIrr"]["annualRate"], 0.1, places=9)
        self.assertEqual(pf["periods"][-1]["covenantStatus"], "unavailable")
        self.assertEqual(flows(r, "sponsorCashFlows"), [-30, 0, 0])
        self.assertEqual(pf["sponsorIrr"]["status"], "undefined")


if __name__ == "__main__":
    unittest.main()
