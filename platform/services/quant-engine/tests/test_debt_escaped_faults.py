"""GF-M48 rules that no quant-engine test checked before (#1236). Faults: ci/financial-faults/gfm48-debt.json. Amounts are USD cents."""
from copy import deepcopy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.debt import debt_schedule, year_fraction
from gefi_quant.debt_construction import construction_capitalization
from test_debt_boundaries import loan
from test_debt_construction import example

DAYS = [f"2026-01-{d:02}" for d in range(1, 32)]


class Refusals(unittest.TestCase):
    def refused(self, code, change, build=loan, run=debt_schedule):
        c = build(); change(c)
        with self.assertRaises(NumericalError) as raised:
            run(c)
        self.assertEqual(raised.exception.code, code)

    def test_facility_terms(self):
        def term(**values):
            return lambda c: c["facilities"][0].update(values)
        self.refused("FACILITY_TERMS", term(kind="bond"))
        self.refused("FACILITY_TERMS", term(drawPolicy="always"))
        self.refused("FACILITY_TERMS", term(prepayAllowed=1))
        self.refused("UNSUPPORTED_FACILITY_CLAUSE", term(interestCapitalization="pik"))
        self.refused("UNSUPPORTED_FACILITY_CLAUSE", term(arrearsPolicy="defer"))
        self.refused("COMMITMENT_EXCEEDED", term(commitmentMinor="7199"))
        self.refused("NEGATIVE_DOMAIN", term(openingUnpaidFeesMinor="-1"))
        self.refused("NEGATIVE_COUPON_TERMS_REQUIRED", term(referenceFloorPpm=-10, ratePath=[{"effectiveDate": "2025-12-01", "referenceRatePpm": -1}], spreadPpm=0))
        self.refused("RATE_PATH_ORDER", term(ratePath=[{"effectiveDate": "2025-12-01", "referenceRatePpm": r} for r in (0, 1)]))
        rates = [{"effectiveDate": f"{y}-{m:02}-01", "referenceRatePpm": 0} for y in range(1900, 2001) for m in range(1, 13)]
        debt_schedule(self.with_rates(rates[:1200]))
        self.refused("RATE_PATH_LIMIT", term(ratePath=rates[:1201]))
        self.refused("UNSUPPORTED_WATERFALL", lambda c: c.update(waterfall="interest_first"))

    @staticmethod
    def with_rates(rates):
        c = loan(); c["facilities"][0]["ratePath"] = rates
        return c

    def test_year_fraction_does_not_run_backwards(self):
        with self.assertRaisesRegex(NumericalError, "DATE_ORDER"):
            year_fraction("2026-01-02", "2026-01-01", "ACT/360")

    def many(self, facilities):
        c = loan(); f, action = c["facilities"][0], c["periods"][0]["actions"][0]
        c["facilities"] = [dict(deepcopy(f), id=f"f{i}", priority=min(i, 19)) for i in range(facilities)]
        c["periods"][0]["actions"] = [dict(action, facilityId=f"f{i}") for i in range(facilities)]
        return c

    def test_facility_and_period_limits(self):
        self.assertEqual(len(debt_schedule(self.many(20))["periods"][0]["facilities"]), 20)
        self.refused("FACILITY_LIMIT", lambda c: c.update(self.many(21)))
        def periods(n):
            def change(c):
                days = [f"2026-{m:02}-{d:02}" for m in range(1, 7) for d in range(1, 29)]
                # One period per day inside a month; month ends are joined so that the periods stay contiguous.
                c["periods"] = [dict(deepcopy(c["periods"][0]), startDate=a, endExclusive=b) for a, b in zip(days, days[1:n + 1])]
            return change
        c = loan(); periods(120)(c)
        self.assertEqual(len(debt_schedule(c)["periods"]), 120)
        self.refused("PERIOD_LIMIT", periods(121))

    def test_period_dates(self):
        def second(start, end):
            return lambda c: c["periods"].append(dict(deepcopy(c["periods"][0]), startDate=start, endExclusive=end))
        self.refused("NONCONTIGUOUS_PERIODS", second("2026-01-03", "2026-01-04"))  # a gap of one day
        self.refused("INVALID_INTEGER", lambda c: c["periods"][0].update(endExclusive="2027-01-03"))  # 367 days
        self.refused("INVALID_INTEGER", lambda c: c["periods"][0].update(endExclusive="2026-01-01"))

    def test_each_facility_is_named_and_acts_once(self):
        two = lambda: self.many(2)
        self.refused("FACILITY_ID", lambda c: c["facilities"][1].update(id="f0"), two)
        self.refused("FACILITY_ACTIONS_REQUIRED", lambda c: c["periods"][0]["actions"].pop(), two)
        self.refused("FACILITY_ACTION_ID", lambda c: c["periods"][0]["actions"][1].update(facilityId="f0"), two)

    def test_a_matured_facility_with_a_balance_needs_default_terms(self):
        # The loan matures on the day the period starts.
        nothing = dict(maturityDate="2026-01-01", openingPrincipalMinor="0", openingUnpaidInterestMinor="0", openingUnpaidFeesMinor="0")
        c = loan(); c["facilities"][0].update(nothing)
        self.assertEqual(debt_schedule(c)["computationStatus"], "computed")
        for owed in ("openingPrincipalMinor", "openingUnpaidInterestMinor", "openingUnpaidFeesMinor"):
            with self.subTest(owed=owed):
                self.refused("DEFAULT_TERMS_REQUIRED", lambda c: c["facilities"][0].update({**nothing, owed: "1"}))

    def test_a_facility_without_draws_refuses_one(self):
        def draw(c):
            c["facilities"][0].update(drawPolicy="none", commitmentMinor="7300")
            c["periods"][0]["actions"][0]["drawMinor"] = "1"
        self.refused("DRAW_NOT_PERMITTED", draw)

    def test_construction_limits(self):
        def refused(code, change):
            self.refused(code, change, example, construction_capitalization)
        refused("INVALID_INTEGER", lambda c: c.update(annualCouponPpm=1_000_001))
        refused("PERIOD_LIMIT", lambda c: c.update(periods=[]))
        refused("INVALID_INTEGER", lambda c: (c.update(maturityDate="2030-01-01"), c["periods"][1].update(endExclusive="2027-02-02")))  # 367 days
        refused("NEGATIVE_DOMAIN", lambda c: c["periods"][0].update(constructionCapexMinor="-1"))
        def periods(n):
            days = [f"2026-{m:02}-{d:02}" for m in range(1, 7) for d in range(1, 29)]
            return lambda c: c.update(annualCouponPpm=0, periods=[dict(c["periods"][0], startDate=a, endExclusive=b) for a, b in zip(days, days[1:n + 1])])
        c = example(); periods(120)(c)
        self.assertEqual(len(construction_capitalization(c)["periods"]), 120)
        refused("PERIOD_LIMIT", periods(121))


class Amounts(unittest.TestCase):
    def test_a_scheduled_payment_stops_at_the_balance(self):
        c = loan(); c.update(openingCashMinor="10000")
        c["periods"][0]["actions"][0]["scheduledPrincipalMinor"] = "9000"
        p = debt_schedule(c)["periods"][0]
        # The loan is 7,200, so 7,200 is paid and 2,800 stays in cash.
        self.assertEqual((p["facilities"][0]["mandatoryPrincipalPaidMinor"], p["facilities"][0]["closingPrincipalMinor"], p["closingCashMinor"]), ("7200", "0", "2800"))

    def test_a_shortfall_that_is_later_covered_is_still_reported(self):
        # The reserve is 100. Cash is 90 after the first period and 140 after the second.
        c = loan(); c.update(openingCashMinor="90", reserveCashMinor="100")
        c["periods"][0].update(operatingCashFlowMinor="0")
        c["periods"].append(dict(deepcopy(c["periods"][0]), startDate="2026-01-02", endExclusive="2026-01-03", operatingCashFlowMinor="50"))
        r = debt_schedule(c)
        self.assertEqual([p["fundingShortfallMinor"] for p in r["periods"]], ["10", "0"])
        self.assertEqual(r["fundingStatus"], "shortfall")

    def test_construction_uses_sponsor_cash_and_accepts_a_full_draw(self):
        c = example(); c["periods"] = c["periods"][:1]
        c["periods"][0].update(sponsorFundingMinor="700", constructionCapexMinor="1200")
        row, = construction_capitalization(c)["periods"]
        self.assertEqual((row["closingCashMinor"], row["cashResidualMinor"]), ("2500", "0"))  # 3,000 + 700 - 1,200
        c = example(); c.update(openingPrincipalMinor="400000", openingCashMinor="9000"); c["periods"] = c["periods"][:1]
        row, = construction_capitalization(c)["periods"]
        # 400,000 at 12% for 30 of 360 days is 4,000, all due in cash because the commitment is used up.
        self.assertEqual((row["capitalizedInterestMinor"], row["cashInterestPaidMinor"], row["closingCashMinor"]), ("0", "4000", "5000"))


if __name__ == "__main__":
    unittest.main()
