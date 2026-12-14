"""GF-M48 draw contract beyond test_debt_boundaries.py: refusal after maturity and exact minor units on every path.

test_debt_boundaries.py already pins the recipients, priorities, resets, fee rounding and maturity fee of the payment
rules. Mutation replays showed two gaps it and the older debt tests leave open: a draw requested once a facility has
matured could be silently reported as denied instead of refused with the declared DRAW_NOT_PERMITTED code, and a
double in the interest or cash path loses minor units above 2**53 while the draw itself stays exact. Every expected
amount is derived by hand in the adjacent comment. Standard library only, like the rest of this folder.
"""

from fractions import Fraction
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.debt import debt_schedule

# Both periods are 30 actual days, so ACT/360 accrues exactly one twelfth of the annual rate in each.
JANUARY = ("2026-01-01", "2026-01-31")
FEBRUARY = ("2026-01-31", "2026-03-02")


def revolver(**terms):
    base = {
        "id": "line", "kind": "revolver", "priority": 0, "commitmentMinor": "1000", "openingPrincipalMinor": "0",
        "openingUnpaidInterestMinor": "0", "openingUnpaidFeesMinor": "0", "drawPolicy": "up_to_commitment",
        "prepayAllowed": True, "maturityDate": "2030-01-01", "referenceFloorPpm": 0, "spreadPpm": 0,
        "undrawnFeePpm": 0, "dayCount": "ACT/360", "ratePath": [{"effectiveDate": "2020-01-01", "referenceRatePpm": 0}],
        "prepaymentFeePolicy": "none", "interestCapitalization": "none", "arrearsPolicy": "stop_on_missed_mandatory",
    }
    assert set(terms) <= set(base), sorted(set(terms) - set(base))
    return {**base, **terms}


def period(dates, draw=0):
    action = {"facilityId": "line", "drawMinor": str(draw), "scheduledPrincipalMinor": "0", "fixedFeeMinor": "0"}
    return {"startDate": dates[0], "endExclusive": dates[1], "operatingCashFlowMinor": "0", "actions": [action]}


def schedule(line, periods, cash):
    return debt_schedule({
        "currency": "USD", "minorDigits": 2, "openingCashMinor": str(cash), "reserveCashMinor": "0", "sweepPpm": 0,
        "waterfall": "facility_priority_fees_interest_principal_then_sweep", "facilities": [line], "periods": periods,
    })


class DebtDrawTests(unittest.TestCase):
    def money(self, container, **expected):
        for key, value in expected.items():
            self.assertEqual(container[key], str(value), key)

    def test_draw_requested_after_maturity_is_refused(self):
        # A revolver with 400 drawn matures on 31 January, the first day of the second period. Without a draw the
        # schedule computes: the 400 balloon is repaid in January and February is empty. Requesting even one unit in
        # February is a refusal, not a denied draw that would let a caller book an exhausted line as a funded one.
        line = revolver(openingPrincipalMinor="400", maturityDate="2026-01-31")
        result = schedule(line, [period(JANUARY), period(FEBRUARY)], cash=1_000)
        self.assertEqual((result["computationStatus"], result["fundingStatus"]), ("computed", "covered"))
        self.money(result["periods"][1], drawsMinor=0, cashPaidMinor=0, closingCashMinor=600)
        with self.assertRaises(NumericalError) as refused:
            schedule(line, [period(JANUARY), period(FEBRUARY, draw=1)], cash=1_000)
        self.assertEqual(refused.exception.code, "DRAW_NOT_PERMITTED")

    def test_large_draws_keep_every_minor_unit_in_interest_cash_and_cost(self):
        # 2**53 + 1 and 2**62 + 1 are not representable as binary doubles, and 2**63 - 1 is the largest amount.
        for principal in (9_007_199_254_740_993, 4_611_686_018_427_387_905, 9_223_372_036_854_775_807):
            with self.subTest(principal=principal, rate="0%"):
                # Interest-free: the whole draw is cash at the close and principal outstanding.
                line = revolver(commitmentMinor=str(principal))
                only, = schedule(line, [period(JANUARY, draw=principal)], cash=0)["periods"]
                self.money(only["facilities"][0], drawMinor=principal, deniedDrawMinor=0,
                           principalBeforePaymentMinor=principal, closingPrincipalMinor=principal,
                           undrawnCapacityMinor=0)
                self.money(only, drawsMinor=principal, cashPaidMinor=0, closingCashMinor=principal)
        for principal in (9_007_199_254_740_993, 4_611_686_018_427_387_905):
            with self.subTest(principal=principal, rate="100%"):
                # 100% for 360 days on ACT/360 is exactly one year: interest equals the principal to the unit, the
                # draw pays it and nothing is left. Two units requested above the commitment are denied.
                line = revolver(commitmentMinor=str(principal),
                                ratePath=[{"effectiveDate": "2020-01-01", "referenceRatePpm": 1_000_000}])
                only, = schedule(line, [period(("2026-01-01", "2026-12-27"), draw=principal + 2)], cash=0)["periods"]
                drawn = only["facilities"][0]
                self.money(drawn, drawMinor=principal, deniedDrawMinor=2, accruedInterestMinor=principal,
                           interestPaidMinor=principal, closingPrincipalMinor=principal)
                cost = drawn["annualizedAccrualCost"]
                self.assertEqual(Fraction(int(cost["numerator"]), int(cost["denominator"])), 1)
                self.money(only, drawsMinor=principal, cashPaidMinor=principal, closingCashMinor=0,
                           fundingShortfallMinor=0)


if __name__ == "__main__":
    unittest.main()
