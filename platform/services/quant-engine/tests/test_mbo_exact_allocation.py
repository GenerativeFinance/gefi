"""GF-M24 exact-reference allocation and rounding cases (#1243).

Two cases through ``mbo``:

* an int64-scale equity exit (proceeds 2**63 - 3) whose sponsor and
  management-common remainders differ by 1/D with D = 2**63 - 1, below
  binary64 resolution at 0.5, so only exact ranking in ``largest_remainder``
  posts the spare unit to the right holder; and
* a fractional incentive rate (pool 15% x vested 75%) over an absolute
  hurdle, where the exact payouts are posted by largest remainder.

GF-M24 has no rate-rounding step of its own: the incentive is kept as an
exact Fraction (mbo.py ``incentive = Fraction(...)``) and the only rounding
is the largest-remainder posting at ``posted = largest_remainder(exact,
value)``. The rounding case therefore pins that posting rule against the
common alternatives (floor, half-up or half-even per holder with the residual
on the sponsor).

The transaction is a debt-free LBO (one undrawn facility at zero rate), so
equity proceeds are exit EV minus exit fees. Expected values are derived by
hand below, not taken from the engine.
"""

from fractions import Fraction
import unittest

from gefi_quant.mbo import mbo

# Shared int64 construction. D = 2**63 - 1 (= I64_MAX), X = 2**61, Y = D - X,
# T = D - 2. Because 2**63 = D + 1, T*X/D = (2**61 - 1) + (2**62 - 1)/D, so the
# holder with weight X has remainder 1/2 - 1/(2D) and the one with weight Y
# has 1/2 + 1/(2D). Exact ranking gives the spare unit to Y. Here
# managementCommon has weight X and sponsor weight Y; in binary64 both
# remainders are 0.5, and the key order ("managementCommon" < "sponsor")
# would hand the unit to management instead.
D = 2**63 - 1
X = 2**61
Y = D - X
T = D - 2


def _config(entry_ev, exit_ev, exit_fees, sponsor, mgmt_cash, rollover, pool, vested, hurdle):
    facility = {
        "id": "loan",
        "kind": "term",
        "priority": 0,
        "commitmentMinor": "0",
        "openingPrincipalMinor": "0",
        "openingUnpaidInterestMinor": "0",
        "openingUnpaidFeesMinor": "0",
        "drawPolicy": "none",
        "prepayAllowed": True,
        "maturityDate": "2030-01-01",
        "referenceFloorPpm": 0,
        "spreadPpm": 0,
        "undrawnFeePpm": 0,
        "dayCount": "ACT/365F",
        "ratePath": [{"effectiveDate": "2020-01-01", "referenceRatePpm": 0}],
        "prepaymentFeePolicy": "none",
        "interestCapitalization": "none",
        "arrearsPolicy": "stop_on_missed_mandatory",
    }
    transaction = {
        "debt": {
            "currency": "USD",
            "minorDigits": 2,
            "openingCashMinor": "0",
            "reserveCashMinor": "0",
            "sweepPpm": 1000000,
            "waterfall": "facility_priority_fees_interest_principal_then_sweep",
            "facilities": [facility],
            "periods": [
                {
                    "startDate": "2026-01-01",
                    "endExclusive": "2027-01-01",
                    "operatingCashFlowMinor": "0",
                    "actions": [
                        {
                            "facilityId": "loan",
                            "drawMinor": "0",
                            "scheduledPrincipalMinor": "0",
                            "fixedFeeMinor": "0",
                        }
                    ],
                }
            ],
        },
        "entryEnterpriseValueMinor": str(entry_ev),
        "entryFeesMinor": "0",
        "equityInvestmentMinor": str(sponsor + mgmt_cash + rollover),
        "exitPeriodCount": 1,
        "exitEnterpriseValueMinor": str(exit_ev),
        "exitFeesMinor": str(exit_fees),
        "exitPrepaymentFeesMinor": "0",
        "transactionPolicy": "cash_free_debt_free_no_interim_equity_flows",
    }
    return {
        "transaction": transaction,
        "sponsorCashMinor": str(sponsor),
        "managementCashMinor": str(mgmt_cash),
        "managementRolloverMinor": str(rollover),
        "incentivePoolPpm": pool,
        "vestedPpm": vested,
        "incentiveHurdleMinor": str(hurdle),
        "allocationPolicy": "equal_price_common_then_vested_share_of_excess_over_absolute_hurdle",
    }


class MBOExactAllocationTests(unittest.TestCase):
    def test_int64_exit_ranks_remainders_exactly(self):
        self.assertEqual(Fraction(T * X, D) - (2**61 - 1), Fraction(D - 1, 2 * D))
        self.assertEqual(Fraction(T * Y, D) - (D - 2 - 2**61), Fraction(D + 1, 2 * D))
        self.assertEqual(float(Fraction(D - 1, 2 * D)), float(Fraction(D + 1, 2 * D)))
        # Equity D = sponsor cash Y + management rollover X; entry EV D (no debt).
        # Exit EV D - 2 with no fees -> equity proceeds T. Incentive pool 0.
        result = mbo(_config(D, T, 0, Y, 0, X, 0, 1_000_000, 0))
        self.assertEqual(result["computationStatus"], "computed")
        self.assertEqual(result["lbo"]["equityProceedsMinor"], "9223372036854775805")
        self.assertEqual(
            result["stakeholderPayouts"],
            {
                "sponsor": "6917529027641081854",
                "managementCommon": "2305843009213693951",
                "managementIncentive": "0",
            },
        )
        self.assertEqual(result["stakeholderPayouts"]["sponsor"], str(D - 1 - 2**61))
        self.assertEqual(result["stakeholderPayouts"]["managementCommon"], str(2**61 - 1))
        self.assertEqual(
            result["exactPayoutsMinor"]["managementCommon"],
            {"numerator": str(T * X), "denominator": str(D)},
        )
        self.assertEqual(result["payoutResidualMinor"], "0")

    def test_fractional_incentive_rate_posted_by_largest_remainder(self):
        # Equity 100 = sponsor 75 + management cash 25; entry EV 100, exit EV 110,
        # exit fees 10 -> proceeds V = 100. Hurdle 50, pool 150,000 ppm, vested
        # 750,000 ppm: incentive = 50 * 0.15 * 0.75 = 45/8 = 5.625.
        # Common = 100 - 45/8 = 755/8; sponsor 3/4 of it = 2265/32 = 70.78125,
        # managementCommon 1/4 = 755/32 = 23.59375.
        # Floors 70 + 23 + 5 = 98, two spare units to the two largest remainders:
        # sponsor 0.78125 and incentive 0.625 (management common 0.59375 misses).
        # Posted: sponsor 71, managementCommon 23, managementIncentive 6.
        # (Floor-then-residual-to-sponsor gives 72/23/5; half-up or half-even per
        # holder gives 71/24/6 -> 101, residual -1 on sponsor -> 70/24/6.)
        incentive = Fraction(50 * 150_000 * 750_000, 10**12)
        self.assertEqual(incentive, Fraction(45, 8))
        self.assertEqual((100 - incentive) * Fraction(3, 4), Fraction(2265, 32))
        self.assertEqual((100 - incentive) * Fraction(1, 4), Fraction(755, 32))
        result = mbo(_config(100, 110, 10, 75, 25, 0, 150_000, 750_000, 50))
        self.assertEqual(result["lbo"]["equityProceedsMinor"], "100")
        self.assertEqual(
            result["exactPayoutsMinor"],
            {
                "sponsor": {"numerator": "2265", "denominator": "32"},
                "managementCommon": {"numerator": "755", "denominator": "32"},
                "managementIncentive": {"numerator": "45", "denominator": "8"},
            },
        )
        self.assertEqual(
            result["stakeholderPayouts"],
            {"sponsor": "71", "managementCommon": "23", "managementIncentive": "6"},
        )
        # Management total 23 + 6 = 29 of 100.
        self.assertEqual(
            result["effectiveManagementProceedsShare"],
            {"numerator": "29", "denominator": "100"},
        )


if __name__ == "__main__":
    unittest.main()
