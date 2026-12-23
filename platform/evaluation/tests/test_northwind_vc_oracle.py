"""Independent exact reference for the frozen, fictional Northwind round pack."""

import calendar
import json
import unittest
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_EVEN, localcontext
from fractions import Fraction
from itertools import product
from pathlib import Path


FIXTURE = Path(__file__).resolve().parents[2] / "docs" / "design" / "g11-workbench" / "data"
PPM = 1_000_000


def fraction(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def expected_pricing(assumptions):
    """Solve from the investor's required exit proceeds, then work back to entry."""
    assert assumptions["target"]["kind"] == "moic"
    invested = int(assumptions["investmentMinor"])
    enterprise = Fraction(
        int(assumptions["exitMetricMinor"]) * assumptions["exitMultiplePpm"], PPM
    )
    exit_equity = max(0, enterprise - int(assumptions["exitNetDebtMinor"]))
    target_proceeds = Fraction(invested * assumptions["target"]["valuePpm"], PPM)
    retention = Fraction(1)
    for round_terms in assumptions["dilutionRounds"]:
        retention -= retention * Fraction(round_terms["dilutionPpm"], PPM)
    exit_share = target_proceeds / exit_equity
    entry_share = exit_share / retention
    post_money = invested / entry_share
    return post_money, entry_share, exit_share, retention


def northwind_cash(assumptions):
    """Build separate dated receipts and costs, then reconcile in date order."""
    cash = assumptions["cash"]
    start = date.fromisoformat(cash["startDate"])
    end = date(start.year + 2, start.month, start.day)
    assert start.month == start.day == 1 and cash["horizonMonths"] == 24
    assert not cash["events"] and not assumptions["funding"]

    inflows, outflows = defaultdict(int), defaultdict(int)
    wages = {}
    pending = 0
    with localcontext() as context:
        context.prec = 50
        collection = Decimal(cash["monthlyReceiptsMinor"])
        for year, month in product(range(start.year, end.year), range(1, 13)):
            days = calendar.monthrange(year, month)[1]
            month_end = date(year, month, days)
            outflows[month_end] = int(cash["monthlyPaymentsMinor"])
            wages[month_end] = 0
            for hire in assumptions["hires"]:
                began = date.fromisoformat(hire["startDate"])
                assert hire["endExclusive"] is None
                worked_days = sum(began <= date(year, month, day) for day in range(1, days + 1))
                pay = Decimal(hire["monthlyCostMinor"]) * worked_days / days
                wages[month_end] += int(pay.to_integral_value(rounding=ROUND_HALF_EVEN))
            outflows[month_end] += wages[month_end]
            collects_on = month_end + timedelta(days=cash["collectionDelayDays"])
            if collects_on < end:
                inflows[collects_on] += int(collection)
            else:
                pending += int(collection)
            collection *= Decimal(1) + Decimal(cash["growthPpm"]) / PPM
            collection = collection.to_integral_value(rounding=ROUND_HALF_EVEN)

    closing = int(cash["openingCashMinor"])
    postings = []
    for on in sorted(inflows.keys() | outflows.keys()):
        opening = closing
        closing += inflows[on] - outflows[on]
        postings.append((on, opening, inflows[on], outflows[on], closing))
    return postings, list(wages.values()), pending


class NorthwindIndependentOracleTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs = json.loads((FIXTURE / "northwind-vc.inputs.json").read_text())
        cls.results = json.loads((FIXTURE / "northwind-vc.json").read_text())["results"]

    def check_pricing(self, assumptions, output):
        post, entry, exit_share, retention = expected_pricing(assumptions)
        invested = int(assumptions["investmentMinor"])
        self.assertEqual(fraction(output["retention"]), retention)
        self.assertEqual(fraction(output["requiredCurrentOwnership"]), entry)
        self.assertEqual(fraction(output["requiredExitOwnership"]), exit_share)
        self.assertEqual(fraction(output["impliedPostMoneyExactMinor"]), post)
        self.assertEqual(fraction(output["impliedPreMoneyExactMinor"]), post - invested)
        self.assertEqual(int(output["impliedPostMoneyMinor"]), round(post))
        self.assertEqual(int(output["impliedPreMoneyMinor"]) + invested, round(post))
        self.assertEqual(output["feasibility"], "feasible" if entry <= 1 else "infeasible_ownership_above_one")

    def test_base_price_and_investor_entitlement(self):
        inputs = self.inputs["valuation"]["base"]
        output = self.results["valuation"]["base"]["output"]
        self.check_pricing(inputs, output)
        # USD 50m target proceeds divided by USD 148.5m exit equity.
        self.assertEqual(fraction(output["requiredExitOwnership"]), Fraction(100, 297))
        self.assertEqual(int(output["impliedPostMoneyMinor"]), 1_009_800_000)
        self.assertEqual(int(output["impliedPreMoneyMinor"]), 509_800_000)

    def test_all_twelve_grid_cells_reconcile_to_their_own_terms(self):
        grid = self.inputs["valuation"]["grid"]
        base = self.inputs["valuation"]["base"]
        cells = self.results["valuation"]["grid"]["cells"]
        coordinates = {(cell["exitMultiplePpm"], cell["roundCount"]) for cell in cells}
        self.assertEqual(len(cells), 12)
        self.assertEqual(coordinates, set(product(grid["exitMultiplePpm"], grid["roundCounts"])))
        for cell in cells:
            with self.subTest(multiple=cell["exitMultiplePpm"], round_count=cell["roundCount"]):
                expected = {
                    **base,
                    "exitMultiplePpm": cell["exitMultiplePpm"],
                    "dilutionRounds": [{"date": row["date"], "dilutionPpm": row["dilutionPpm"]}
                                       for row in grid["roundSchedule"][:cell["roundCount"]]],
                }
                self.assertEqual(cell["input"], expected)
                self.check_pricing(expected, cell["output"])

    def test_every_cash_posting_and_monthly_close_reconciles(self):
        inputs = self.inputs["runway"]["base"]
        output = self.results["runway"]["base"]["output"]
        postings, wages, pending = northwind_cash(inputs)
        projection = output["projection"]
        points = projection["points"]
        opened = int(inputs["cash"]["openingCashMinor"])
        self.assertEqual(points[0]["kind"], "opening")
        self.assertEqual(int(points[0]["closingMinor"]), opened)
        fields = ("openingMinor", "inflowsMinor", "outflowsMinor", "closingMinor")
        self.assertEqual(
            [(date.fromisoformat(point["date"]), *(int(point[field]) for field in fields)) for point in points[1:]],
            postings,
        )
        self.assertEqual(list(map(int, output["hiringCostByPeriodMinor"])), wages)
        self.assertEqual(int(projection["pendingReceiptsMinor"]), pending)
        self.assertEqual(len(projection["periods"]), 24)
        for (year, month), period in zip(product((2027, 2028), range(1, 13)), projection["periods"], strict=True):
            start = date(year, month, 1)
            end = date(year, month, calendar.monthrange(year, month)[1]) + timedelta(days=1)
            self.assertEqual((period["startDate"], period["endExclusive"]), (start.isoformat(), end.isoformat()))
            rows = [row for row in postings if start <= row[0] < end]
            self.assertEqual(
                tuple(int(period[field]) for field in fields),
                (rows[0][1], sum(row[2] for row in rows), sum(row[3] for row in rows), rows[-1][4]),
            )
        self.assertEqual(postings[-1][-1], 62_324_065)

    def test_runway_breach_date_and_round_date_are_separate(self):
        inputs = self.inputs["runway"]["base"]
        postings, _, _ = northwind_cash(inputs)
        threshold = int(inputs["cash"]["thresholdMinor"])
        breach = next(on for on, _, _, _, closing in postings if closing < threshold)
        self.assertEqual(breach.isoformat(), "2028-10-31")
        self.assertTrue(all(row[-1] > 0 for row in postings))
        comparison = self.results["runway"]["comparison"]
        next_round = self.inputs["valuation"]["base"]["dilutionRounds"][0]["date"]
        self.assertEqual(comparison["nextRoundDate"], next_round)
        self.assertEqual(comparison["thresholdCrossing"]["date"], breach.isoformat())
        self.assertEqual(comparison["zeroCashCrossing"]["status"], "not_reached")
        self.assertEqual(comparison["outcome"], "reaches_next_round")
        self.assertLess(date.fromisoformat(next_round), breach)
