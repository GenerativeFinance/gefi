"""GF-M25 spin-off-statements-1.0.0: a two-year roll-forward worked by hand from the 1.1.0 separation balance sheet."""
from copy import deepcopy
from fractions import Fraction
import json
from pathlib import Path
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.spin_off import spin_off
from gefi_quant.spin_off_statements import ITEMS, spin_off_statements

DECLARATIONS = Path(__file__).resolve().parents[1] / "declarations"


def items(*values):
    return dict(zip(ITEMS, map(str, values), strict=True))


ZERO = items(*[0] * len(ITEMS))


def case():
    """The 1.1.0 worked example with a second year, after the transition services have ended."""
    perimeter = json.loads((DECLARATIONS / "spin-off-1.1.0-example.json").read_text())["input"]
    first = perimeter["separation"]["periods"][0]
    perimeter["separation"]["periods"].append({
        **deepcopy(first), "startDate": "2027-01-01", "endExclusive": "2028-01-01", "parentRevenueMinor": "500",
        "spinRevenueMinor": "420", "parentDirectCostMinor": "260", "spinDirectCostMinor": "210", "parentOneTimeCostMinor": "0",
        "spinOneTimeCostMinor": "0", "poolOutcomes": [{"poolId": "it", "unseparatedCostMinor": "90", "parentCostMinor": "60",
                                                       "spinCostMinor": "20", "eliminatedMinor": "10",
                                                       "parentStrandedSubsetMinor": "0"}]})
    return {"perimeter": perimeter, "periodItems": [
        # capital spending, depreciation, asset change, liability change, interest due/paid, tax due/paid, drawn, repaid, paid out
        {"parent": items(40, 30, 12, 5, 9, 7, 40, 35, 0, 25, 60), "spin": items(90, 35, -7, 3, 8, 8, 15, 10, 20, 0, 0)},
        {"parent": items(20, 32, -5, -8, 6, 8, 30, 35, 0, 125, 90), "spin": items(250, 40, 30, 10, 9, 9, 20, 25, 0, 40, 0)}]}


def sheet(row):
    return tuple(int(row[k]) for k in ("cashMinor", "operatingAssetsMinor", "operatingLiabilitiesMinor", "debtMinor",
                                       "equityMinor", "balanceResidualMinor"))


class SpinOffStatements(unittest.TestCase):
    def refused(self, code, value):
        with self.assertRaises(NumericalError) as caught:
            spin_off_statements(value)
        self.assertEqual(caught.exception.code, code)

    def test_two_years_match_the_hand_worked_statements(self):
        value = case()
        before = deepcopy(value)
        r = spin_off_statements(value)
        self.assertEqual(value, before)
        # Opening: 193 + (33 + 150) - 50 - (120 + 30) = 176, and 32 + (67 + 300) - 40 - (20 + 100) = 239.
        self.assertEqual((sheet(r["opening"]["parent"]), sheet(r["opening"]["spin"])),
                         ((193, 183, 50, 150, 176, 0), (32, 367, 40, 120, 239, 0)))
        flows = ("contributionMinor", "netIncomeMinor", "operatingCashFlowMinor", "investingCashFlowMinor",
                 "financingCashFlowMinor", "fundingGapMinor")
        expected = {
            # contribution 600-300-70-5+20 = 245; income 245-30-9-40 = 166; operating cash 245-12+5-7-35 = 196
            (0, "parent"): ((245, 166, 196, -40, -85, 0), (264, 205, 62, 125, 282, 0)),
            # contribution 400-200-20-30-15-20 = 115; income 115-35-8-15 = 57; operating cash 115+7+3-8-10 = 107
            (0, "spin"): ((115, 57, 107, -90, 20, 0), (69, 415, 48, 140, 296, 0)),
            # contribution 500-260-60 = 180; income 180-32-6-30 = 112; operating cash 180+5-8-8-35 = 134
            (1, "parent"): ((180, 112, 134, -20, -215, 0), (163, 188, 47, 0, 304, 0)),
            # contribution 420-210-20-30 = 160; income 160-40-9-20 = 91; operating cash 160-30+10-9-25 = 106
            (1, "spin"): ((160, 91, 106, -250, -40, 115), (-115, 655, 53, 100, 387, 0)),
        }
        for (i, side), (flow, closing) in expected.items():
            row = r["periods"][i][side]
            self.assertEqual((tuple(int(row[k]) for k in flows), sheet(row["closing"])), (flow, closing), (i, side))
        self.assertEqual(r["statementStatus"], "blocked_funding")
        self.assertEqual(r["funding"], {"parent": {"maximumFundingGapMinor": "0", "firstFundingGapDate": None},
                                        "spin": {"maximumFundingGapMinor": "115", "firstFundingGapDate": "2028-01-01"}})

    def test_with_no_items_cash_is_the_100_cash_path(self):
        value = case()
        value["periodItems"] = [{"parent": ZERO, "spin": ZERO}] * 2
        r = spin_off_statements(value)
        self.assertEqual(r["statementStatus"], "computed")
        for row, base in zip(r["periods"], spin_off(value["perimeter"]["separation"])["periods"], strict=True):
            for side in ("parent", "spin"):
                self.assertEqual(row[side]["closing"]["cashMinor"], base[f"{side}ClosingCashMinor"])
                self.assertEqual(row[side]["netIncomeMinor"], base[f"{side}OperatingCashMinor"])

    def test_a_missing_item_stops_both_entities_and_is_never_zero(self):
        value = case()
        value["periodItems"][1]["spin"]["taxPaidMinor"] = None
        value["periodItems"][1]["parent"]["depreciationMinor"] = None
        r = spin_off_statements(value)
        self.assertEqual((r["statementStatus"], len(r["periods"])), ("blocked_missing_item", 1))
        self.assertEqual(r["missingItems"], [{"periodIndex": 1, "entity": "parent", "item": "depreciationMinor"},
                                             {"periodIndex": 1, "entity": "spin", "item": "taxPaidMinor"}])
        self.assertEqual(r["periods"], spin_off_statements(case())["periods"][:1])
        # A funding gap in the first year stays in the figures, and the missing item still decides the status.
        value["periodItems"][0]["spin"]["capitalSpendingMinor"] = "200"
        r = spin_off_statements(value)
        self.assertEqual((r["statementStatus"], r["funding"]["spin"]["maximumFundingGapMinor"]), ("blocked_missing_item", "41"))
        value["periodItems"][0]["spin"]["debtDrawnMinor"] = None
        r = spin_off_statements(value)
        self.assertEqual((r["periods"], len(r["missingItems"])), ([], 3))
        self.assertEqual(sheet(r["opening"]["spin"]), (32, 367, 40, 120, 239, 0))

    def test_a_short_entity_on_the_separation_date_is_a_funding_gap(self):
        value = case()
        value["perimeter"]["balanceSheet"]["spinDistributionToParentMinor"] = "200"  # 50 more than the example
        value["perimeter"]["separation"].update(parentOpeningCashMinor="243", spinOpeningCashMinor="-18")
        value["periodItems"] = [{"parent": ZERO, "spin": ZERO}] * 2
        r = spin_off_statements(value)
        self.assertEqual(r["statementStatus"], "blocked_funding")
        self.assertEqual(r["funding"]["spin"], {"maximumFundingGapMinor": "18", "firstFundingGapDate": "2026-01-01"})
        self.assertEqual(r["periods"][0]["spin"]["fundingGapMinor"], "0")

    def test_an_unmapped_balance_line_gives_no_statement(self):
        value = case()
        value["perimeter"]["balanceSheet"]["lines"][3]["method"] = "unmapped"
        r = spin_off_statements(value)
        self.assertEqual((r["statementStatus"], r["opening"], r["periods"], r["funding"]),
                         ("blocked_unmapped_balance", None, [], None))

    def test_refusals(self):
        def edit(change):
            value = case()
            change(value)
            return value
        self.refused("BALANCE_SHEET_REQUIRED", edit(lambda v: v["perimeter"].update(balanceSheet=None)))
        self.refused("PERIOD_ITEM_COUNT", edit(lambda v: v["periodItems"].pop()))
        self.refused("PERIOD_ITEM_COUNT", edit(lambda v: v["periodItems"].append(v["periodItems"][0])))
        self.refused("PERIOD_ITEM_COUNT", edit(lambda v: v.update(periodItems=None)))
        self.refused("INPUT_FIELDS", edit(lambda v: v.update(extra=None)))
        self.refused("ROLL_FORWARD_GAP", edit(lambda v: v["perimeter"]["separation"]["periods"][0].update(startDate="2026-01-02")))
        # More repaid than owed, more depreciated than held, and more settled than due.
        self.refused("NEGATIVE_BALANCE", edit(lambda v: v["periodItems"][0]["parent"].update(debtRepaidMinor="151")))
        self.refused("NEGATIVE_BALANCE", edit(lambda v: v["periodItems"][0]["parent"].update(depreciationMinor="236")))
        self.refused("NEGATIVE_BALANCE", edit(lambda v: v["periodItems"][0]["parent"].update(taxPaidMinor="98")))
        # Each amount fits in 64 bits, and the balance after the second year does not.
        self.refused("AMOUNT_RANGE", edit(lambda v: [row["spin"].update(capitalSpendingMinor=str(5 * 10**18))
                                                     for row in v["periodItems"]]))
        for row in (None, {}, {"parent": ZERO}, {"parent": ZERO, "spin": []}, {"parent": ZERO, "spin": {**ZERO, "x": "0"}}):
            with self.assertRaises(NumericalError):
                spin_off_statements(edit(lambda v, row=row: v["periodItems"].__setitem__(0, row)))
        for name in ITEMS:
            for bad in ("-1", "1.5", 1, "x", str(10**19)):
                if bad == "-1" and name in ("operatingAssetChangeMinor", "operatingLiabilityChangeMinor"):
                    continue
                with self.assertRaises(NumericalError, msg=(name, bad)):
                    spin_off_statements(edit(lambda v, name=name, bad=bad: v["periodItems"][0]["parent"].update({name: bad})))

    def test_balances_to_zero_are_admitted(self):
        value = case()
        value["periodItems"][0]["parent"].update(debtRepaidMinor="150", depreciationMinor="235", taxPaidMinor="97")
        closing = spin_off_statements({**value, "periodItems": [value["periodItems"][0], {"parent": ZERO, "spin": ZERO}]})
        self.assertEqual(sheet(closing["periods"][0]["parent"]["closing"])[1:4], (0, 0, 0))

    def test_random_statements_match_a_double_entry_ledger(self):
        # An independent check: post each item as a debit and a credit, then read the balances from the accounts.
        rng, postings = random.Random(25), {
            "depreciationMinor": ("expense", "assets"), "capitalSpendingMinor": ("assets", "cash"),
            "operatingAssetChangeMinor": ("assets", "cash"), "operatingLiabilityChangeMinor": ("cash", "liabilities"),
            "interestExpenseMinor": ("expense", "liabilities"), "interestPaidMinor": ("liabilities", "cash"),
            "taxExpenseMinor": ("expense", "liabilities"), "taxPaidMinor": ("liabilities", "cash"),
            "debtDrawnMinor": ("cash", "debt"), "debtRepaidMinor": ("debt", "cash"), "distributionMinor": ("payout", "cash")}
        self.assertEqual(set(postings), set(ITEMS))
        contributions = [{"parent": 245, "spin": 115}, {"parent": 180, "spin": 160}]
        opening = {"parent": (193, 183, 50, 150, 176), "spin": (32, 367, 40, 120, 239)}
        for _ in range(200):
            value = case()
            for row in value["periodItems"]:
                for side in row:
                    row[side] = items(*(rng.randint(-20 if "Change" in k else 0, 40) for k in ITEMS))
            try:
                r = spin_off_statements(value)
            except NumericalError as error:
                self.assertEqual(error.code, "NEGATIVE_BALANCE")
                continue
            for side in ("parent", "spin"):
                cash, assets, liabilities, debt, equity = opening[side]
                debit = {"cash": cash, "assets": assets, "liabilities": -liabilities, "debt": -debt, "expense": 0, "payout": 0}
                contributed = Fraction(0)
                for i in range(2):
                    debit["cash"] += contributions[i][side]
                    contributed += contributions[i][side]
                    for name, (to, of) in postings.items():
                        moved = int(value["periodItems"][i][side][name])
                        debit[to] += moved
                        debit[of] -= moved
                    held = equity + contributed - debit["expense"] - debit["payout"]
                    self.assertEqual(sheet(r["periods"][i][side]["closing"]),
                                     (debit["cash"], debit["assets"], -debit["liabilities"], -debit["debt"], held, 0))


if __name__ == "__main__":
    unittest.main()
