"""GF-M25 spin-off-1.2.0: a shortfall on the separation date is never hidden by a later recovery (#138)."""
import copy
from datetime import date
from fractions import Fraction
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.spin_off_funding import spin_off_separation_funding
from gefi_quant.spin_off_perimeter import spin_off_perimeter
from test_spin_off_perimeter import INPUTS, case


def separation_only(parent, spin, spin_revenue=None):
    base = copy.deepcopy(INPUTS["cases"][0]["input"])
    base["parentOpeningCashMinor"], base["spinOpeningCashMinor"] = str(parent), str(spin)
    if spin_revenue is not None:
        base["periods"][0]["spinRevenueMinor"] = str(spin_revenue)
    return {"separation": base, "balanceSheet": None}


def overdistributed():
    """SpinCo holds 82 and borrows 100, then distributes 212: it is 30 short, and the parent gains 62 more."""
    c = case()
    c["balanceSheet"]["spinDistributionToParentMinor"] = "212"
    c["separation"]["parentOpeningCashMinor"] = "255"
    c["separation"]["spinOpeningCashMinor"] = "-30"
    return c


def expected_entity(opening, operating, dates):
    """Independent roll: opening cash plus cumulative operating cash, tested at every date."""
    balances = [opening]
    for flow in operating:
        balances.append(balances[-1] + flow)
    short = [(when, -b) for when, b in zip(dates, balances) if b < 0]
    return {"openingCashMinor": str(opening), "openingFundingGapMinor": str(-opening if opening < 0 else 0),
            "maximumFundingGapMinor": str(max((gap for _, gap in short), default=0)),
            "firstFundingGapDate": short[0][0] if short else None}


class SpinOffFundingTests(unittest.TestCase):
    def test_recovery_inside_period_one_no_longer_hides_the_shortfall(self):
        c = overdistributed()
        old = spin_off_perimeter(c)
        self.assertEqual((old["perimeterStatus"], old["spinOff"]["computationStatus"]), ("computed", "computed"))
        self.assertEqual(old["spinOff"]["periods"][0]["spinFundingGapMinor"], "0")
        r = spin_off_separation_funding(c)
        self.assertEqual(r["computationStatus"], "blocked_separation_funding")
        self.assertEqual(r["separationFunding"]["openingCashBasis"], "reconciled_to_perimeter")
        self.assertEqual(r["separationFunding"]["spin"], {
            "openingCashMinor": "-30", "openingFundingGapMinor": "30", "maximumFundingGapMinor": "30",
            "firstFundingGapDate": "2026-01-01"})
        self.assertEqual(r["separationFunding"]["parent"]["maximumFundingGapMinor"], "0")

    def test_parent_shortfall_after_debt_repayment_blocks(self):
        # Parent cash 123 repays the whole 200 loan and receives a 10 distribution: 67 short at separation.
        c = case()
        c["balanceSheet"]["lines"][5]["repaidAtSeparationMinor"] = "200"
        c["balanceSheet"]["spinDistributionToParentMinor"] = "10"
        c["separation"]["parentOpeningCashMinor"], c["separation"]["spinOpeningCashMinor"] = "-67", "172"
        r = spin_off_separation_funding(c)
        self.assertEqual(r["spinOffPerimeter"]["spinOff"]["computationStatus"], "computed")
        self.assertEqual((r["computationStatus"], r["separationFunding"]["parent"]["openingFundingGapMinor"]),
                         ("blocked_separation_funding", "67"))

    def test_zero_is_funded_and_one_unit_below_is_not(self):
        for opening, status, gap in ((0, "computed", "0"), (-1, "blocked_separation_funding", "1")):
            with self.subTest(opening=opening):
                r = spin_off_separation_funding(separation_only(193, opening, spin_revenue=5000))
                self.assertEqual((r["computationStatus"], r["separationFunding"]["spin"]["openingFundingGapMinor"]),
                                 (status, gap))

    def test_later_gap_keeps_the_1_0_0_status(self):
        r = spin_off_separation_funding(separation_only(193, 0, spin_revenue=0))
        self.assertEqual(r["computationStatus"], "blocked_funding")
        self.assertEqual(r["separationFunding"]["spin"]["openingFundingGapMinor"], "0")
        self.assertEqual(r["separationFunding"]["spin"]["firstFundingGapDate"],
                         r["spinOffPerimeter"]["spinOff"]["periods"][0]["endExclusive"])

    def test_unreconciled_opening_cash_is_labelled(self):
        c = overdistributed()
        c["balanceSheet"]["lines"][2]["method"] = "unmapped"
        for value in (c, separation_only(193, -30, spin_revenue=5000)):
            r = spin_off_separation_funding(value)
            self.assertEqual(r["separationFunding"]["openingCashBasis"], "supplied_not_reconciled")
            self.assertEqual(r["computationStatus"], "blocked_separation_funding")

    def test_an_unmapped_balance_blocks_unless_a_funding_gap_already_does(self):
        c = case()
        self.assertEqual(spin_off_separation_funding(c)["computationStatus"], "computed")
        c["balanceSheet"]["lines"][2]["method"] = "unmapped"
        r = spin_off_separation_funding(c)
        self.assertEqual((r["spinOffPerimeter"]["perimeterStatus"], r["spinOffPerimeter"]["spinOff"]["computationStatus"]),
                         ("blocked_unmapped_balance", "computed"))
        self.assertEqual(r["separationFunding"]["spin"]["maximumFundingGapMinor"], "0")
        self.assertEqual(r["computationStatus"], "blocked_unmapped_balance")
        # A shortfall at a later close is a cash block, and it keeps its own name.
        c["separation"]["periods"][0]["spinNewCostMinor"] = "100000"
        r = spin_off_separation_funding(c)
        self.assertEqual(r["separationFunding"]["spin"]["openingFundingGapMinor"], "0")
        self.assertEqual((r["spinOffPerimeter"]["perimeterStatus"], r["computationStatus"]), ("blocked_unmapped_balance", "blocked_funding"))

    def test_frozen_cases_carry_the_1_1_0_output_and_refusals_unchanged(self):
        self.assertEqual(len(INPUTS["cases"]), 6)
        for record in INPUTS["cases"]:
            c = {"separation": copy.deepcopy(record["input"]), "balanceSheet": None}
            with self.subTest(case=record["id"]):
                try:
                    expected = spin_off_perimeter(copy.deepcopy(c))
                except NumericalError as error:
                    with self.assertRaises(NumericalError) as raised:
                        spin_off_separation_funding(c)
                    self.assertEqual((raised.exception.code, raised.exception.field), (error.code, error.field))
                    continue
                original = copy.deepcopy(c)
                r = spin_off_separation_funding(c)
                self.assertEqual(r["spinOffPerimeter"], expected)
                self.assertEqual(r["computationStatus"], expected["spinOff"]["computationStatus"])
                self.assertEqual(c, original)

    def test_matches_an_independent_roll_over_seeded_openings_and_revenues(self):
        rng, hidden = random.Random(138), 0
        for _ in range(300):
            c = separation_only(rng.randint(-400, 400), rng.randint(-400, 400), rng.randint(0, 1200))
            s = c["separation"]
            r = spin_off_separation_funding(c)
            funding, status = r["separationFunding"], r["computationStatus"]
            dates = [s["historicalPeriodEndExclusive"], *(p["endExclusive"] for p in s["periods"])]
            entities = {}
            for side, sign in (("parent", 1), ("spin", -1)):
                operating = []
                for p in s["periods"]:
                    a, b = date.fromisoformat(p["startDate"]), date.fromisoformat(p["endExclusive"])
                    lo = max(a, date.fromisoformat(s["transitionStartDate"]))
                    hi = min(b, date.fromisoformat(s["transitionEndExclusive"]))
                    # round() on an exact Fraction is half-even, as declared.
                    fee = round(Fraction(int(p["fullPeriodTransitionFeeMinor"]) * max(0, (hi - lo).days), (b - a).days))
                    flow = (int(p[f"{side}RevenueMinor"]) - int(p[f"{side}DirectCostMinor"])
                            - sum(int(x[f"{side}CostMinor"]) for x in p["poolOutcomes"])
                            - int(p[f"{side}OneTimeCostMinor"]) + sign * fee)
                    operating.append(flow - (int(p["spinNewCostMinor"]) if side == "spin" else 0))
                entities[side] = expected_entity(int(s[f"{side}OpeningCashMinor"]), operating, dates)
                self.assertEqual(funding[side], entities[side])
            opening = any(e["openingFundingGapMinor"] != "0" for e in entities.values())
            later = any(e["maximumFundingGapMinor"] != "0" for e in entities.values())
            self.assertEqual(status, "blocked_separation_funding" if opening else "blocked_funding" if later else "computed")
            hidden += opening and r["spinOffPerimeter"]["spinOff"]["computationStatus"] == "computed"
        self.assertGreater(hidden, 10)  # the case 1.0.0 reports as computed is actually exercised


if __name__ == "__main__":
    unittest.main()
