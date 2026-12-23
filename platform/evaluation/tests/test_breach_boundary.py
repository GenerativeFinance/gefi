"""Exact breach boundary by horizon (#1544). Synthetic. Expected values are worked by hand from the plan in test_scenario_set."""
from copy import deepcopy
import random
import unittest

from breach_boundary import find
from gefi_quant.cash import NumericalError
from scenario_set import PPM, cash_path
from test_scenario_set import PERIODS, SPEC, changed

LENDER = {"id": "lender-minimum", "minimumCashMinor": "120000", "testedPeriods": ["2027-06"]}


def lowest(spec, decline, share, delay, months):
    """Independent count by invoice: closing cash by month, without `cash_path`."""
    cash, closings = int(spec["openingCashMinor"]), []
    bills = [round(int(base) * (PPM - decline) / PPM) for base in spec["receiptsMinor"]]
    late = [round(bill * share / PPM) for bill in bills]
    for month in range(months):
        cash += bills[month] - late[month] + (late[month - delay] if month >= delay else 0)
        cash -= sum(int(o["amountMinor"]) for o in spec["obligations"] if o["period"] == spec["periods"][month])
        closings.append(cash)
    return min(closings)


class BreachBoundary(unittest.TestCase):
    def refused(self, code, *args, spec=SPEC):
        with self.assertRaises(NumericalError) as caught:
            find(spec, *args)
        self.assertEqual(caught.exception.code, code)

    def test_worked_boundary_at_each_horizon(self):
        result = find(SPEC, "reference", [], PPM)
        rows = result["cases"][0]["horizons"]
        # One month: 120,000 less the loss is under 50,000 once billing rounds to 29,999. Two: 45,001 lost twice. Three, with the loan: 16,667 lost three times.
        self.assertEqual([row["smallestDeclinePpm"] for row in rows], [700_006, 450_006, 166_666, 166_666, 166_666, 166_666])
        self.assertEqual([row["largestSafeDeclinePpm"] for row in rows], [700_005, 450_005, 166_665, 166_665, 166_665, 166_665])
        self.assertEqual(rows[2]["breach"], {"limit": "reserve", "period": "2027-03", "closingMinor": "49999", "minimumMinor": "50000", "shortfallMinor": "1"})
        self.assertEqual(result["threshold"], {"status": "unique", "declinePpm": 166_666})

    def test_both_sides_by_an_independent_count(self):
        for share, delay in ((0, 1), (300_000, 1), (300_000, 2), (450_000, 1)):
            spec = changed((("scenarios", 0, "delayPeriods"), delay))
            for row in find(spec, "reference", [], PPM, [share])["cases"][0]["horizons"]:
                with self.subTest(share=share, delay=delay, months=row["horizonPeriods"]):
                    if row["status"] == "breached_without_shock":
                        self.assertLess(lowest(spec, 0, share, delay, row["horizonPeriods"]), 50_000)
                        continue
                    self.assertGreaterEqual(lowest(spec, row["largestSafeDeclinePpm"], share, delay, row["horizonPeriods"]), 50_000)
                    self.assertLess(lowest(spec, row["smallestDeclinePpm"], share, delay, row["horizonPeriods"]), 50_000)

    def test_a_covenant_counts_only_in_the_months_it_is_tested(self):
        rows = find(SPEC, "reference", [LENDER], PPM)["cases"][0]["horizons"]
        # June: 160,000 less six losses is under 120,000 once 6,667 is lost each month. May is not a test month.
        self.assertEqual([row["smallestDeclinePpm"] for row in rows[-2:]], [166_666, 66_666])
        self.assertEqual((rows[-1]["breach"]["limit"], rows[-1]["breach"]["period"]), ("lender-minimum", "2027-06"))

    def test_a_longer_horizon_never_raises_the_boundary(self):
        generator = random.Random(1544)
        for _ in range(25):
            spec = changed((("receiptsMinor",), [str(generator.randrange(60_000, 160_000)) for _ in PERIODS]))
            found = [row["smallestDeclinePpm"] or (0 if row["status"] == "breached_without_shock" else PPM + 1)
                     for row in find(spec, "reference", [], PPM, [generator.randrange(0, 400_000)])["cases"][0]["horizons"]]
            self.assertEqual(found, sorted(found, reverse=True))

    def test_more_decline_never_leaves_more_cash_even_where_rounding_ties(self):
        spec = changed((("receiptsMinor",), ["7", "13", "3", "9", "11", "5"]))
        for share in (0, 250_000, 500_000, 999_999, PPM):
            before = None
            for decline in range(0, PPM + 1, 2_500):
                rows = cash_path(spec, {"revenue_change": [-decline] * 6, "late_share": [share] * 6}, 1)["periods"]
                cash = [int(row["closingMinor"]) for row in rows]
                if before:
                    self.assertTrue(all(now <= was for now, was in zip(cash, before)), (share, decline))
                before = cash

    def test_no_single_threshold_across_late_shares(self):
        result = find(SPEC, "reference", [], PPM, [0, 500_000, 600_000])
        # Half paid a month late leaves March at exactly 50,000, so losing one minor unit of billing is enough: 6 ppm.
        self.assertEqual([case["horizons"][-1]["smallestDeclinePpm"] for case in result["cases"]], [166_666, 6, None])
        self.assertEqual(result["cases"][2]["horizons"][-1]["status"], "breached_without_shock")
        threshold = result["threshold"]
        self.assertEqual((threshold["status"], threshold["declinePpm"], threshold["lowestFoundPpm"], threshold["highestFoundPpm"], threshold["combinationsWithoutBoundary"]),
                         ("not_unique", None, 6, 166_666, 1))

    def test_no_number_when_nothing_breaches_or_the_reference_already_does(self):
        self.assertEqual(find(SPEC, "reference", [], 166_665)["threshold"], {"status": "no_breach_in_declared_range", "declinePpm": None})
        self.assertEqual(find(SPEC, "reference", [], 166_666)["threshold"], {"status": "unique", "declinePpm": 166_666})
        already = find(SPEC, "decline-and-delay", [], PPM)
        self.assertEqual(already["threshold"], {"status": "breached_without_shock", "declinePpm": None})
        self.assertEqual(already["cases"][0]["horizons"][-1]["breach"]["period"], "2027-02")

    def test_inputs_are_kept_and_the_result_repeats(self):
        before = deepcopy(SPEC)
        first = find(SPEC, "past-stress", [LENDER], PPM, [0, 100_000])
        self.assertEqual((SPEC, find(SPEC, "past-stress", [LENDER], PPM, [0, 100_000])), (before, first))

    def test_refusals(self):
        for code, *args in (("REFERENCE_NOT_DETERMINISTIC", "simulated", [], PPM), ("REFERENCE_NOT_DETERMINISTIC", "absent", [], PPM),
                            ("INVALID_COVENANTS", "reference", [LENDER, LENDER], PPM), ("INVALID_COVENANTS", "reference", [LENDER | {"id": "reserve"}], PPM),
                            ("INCOMPATIBLE_PERIODS", "reference", [LENDER | {"testedPeriods": ["2028-01"]}], PPM), ("INCOMPATIBLE_PERIODS", "reference", [LENDER | {"testedPeriods": []}], PPM),
                            ("INPUT_FIELDS", "reference", [LENDER | {"waived": True}], PPM),
                            ("INVALID_LATE_SHARES", "reference", [], PPM, []), ("INVALID_LATE_SHARES", "reference", [], PPM, [5, 5]), ("WORK_LIMIT", "reference", [], PPM, list(range(6_000)))):
            with self.subTest(code=code, args=str(args)[:60]):
                self.refused(code, *args)
        for wrong in (0, PPM + 1, True, 0.5):
            with self.subTest(wrong=wrong), self.assertRaises(NumericalError):
                find(SPEC, "reference", [], wrong)


if __name__ == "__main__":
    unittest.main()
