"""GF-M25 (spin-off-1.1.0 perimeter) exact-reference allocation and rounding cases (#1243).

Two cases through ``spin_off_perimeter``:

* an int64-scale balance line split by usage drivers whose remainders differ
  by 1/D with D = 2**63 - 1, below binary64 resolution at 0.5, so only exact
  ranking in ``largest_remainder`` gives the spare unit to the right entity;
  and
* fractional pro-rata claims (drivers 1:1 and 1:2) on balance lines.

spin_off_perimeter.py has no rate-rounding step of its own (it imports no
``round_even``); its only rounding is the largest-remainder split at
``shares = largest_remainder(...)`` in ``_allocate``. The rounding case pins
that rule against floor, half-even and half-up per side with the residual on
the parent. (For two sides, "parent = round half up, spin = rest - parent"
is the same rule as largest remainder with the parent-first tie break, so it
is an equivalent rewrite, not a fault.)

Expected values are derived by hand below, not taken from the engine.
"""

from fractions import Fraction
import unittest

from gefi_quant.spin_off_perimeter import spin_off_perimeter

# Shared int64 construction. D = 2**63 - 1 (= I64_MAX), X = 2**61, Y = D - X,
# T = D - 2. Because 2**63 = D + 1, T*X/D = (2**61 - 1) + (2**62 - 1)/D, so the
# parent (driver X) has remainder 1/2 - 1/(2D) and the spin (driver Y)
# 1/2 + 1/(2D). Exact ranking gives the spare unit to the spin:
# parent 2**61 - 1, spin D - 1 - 2**61. In binary64 both remainders are 0.5;
# a float ranking ties and key order ("parent" < "spin") gives it to the parent.
D = 2**63 - 1
X = 2**61
Y = D - X
T = D - 2


def _separation():
    return {
        "currency": "USD",
        "minorDigits": 2,
        "historicalPeriodStart": "2025-01-01",
        "historicalPeriodEndExclusive": "2026-01-01",
        "history": {
            "parentRevenueMinor": "0",
            "spinRevenueMinor": "0",
            "parentDirectCostMinor": "0",
            "spinDirectCostMinor": "0",
            "reportedRevenueMinor": "0",
            "reportedCostMinor": "0",
        },
        "pools": [],
        "parentOpeningCashMinor": "0",
        "spinOpeningCashMinor": "0",
        "transitionStartDate": "2026-01-01",
        "transitionEndExclusive": "2026-01-01",
        "periods": [
            {
                "startDate": "2026-01-01",
                "endExclusive": "2026-02-01",
                "parentRevenueMinor": "0",
                "spinRevenueMinor": "0",
                "parentDirectCostMinor": "0",
                "spinDirectCostMinor": "0",
                "poolOutcomes": [],
                "spinNewCostMinor": "0",
                "parentOneTimeCostMinor": "0",
                "spinOneTimeCostMinor": "0",
                "fullPeriodTransitionFeeMinor": "0",
            }
        ],
    }


def _config(lines):
    return {
        "separation": _separation(),
        "balanceSheet": {
            "asOf": "2026-01-01",
            "combinedEquityMinor": str(sum(amount for _, amount, _, _ in lines)),
            "spinNewDebtMinor": "0",
            "spinDistributionToParentMinor": "0",
            "lines": [
                {
                    "id": key,
                    "category": "operating_asset",
                    "amountMinor": str(amount),
                    "method": "pro_rata_driver",
                    "basis": "usage",
                    "parentDriver": str(pa),
                    "spinDriver": str(sp),
                    "parentMinor": None,
                    "spinMinor": None,
                    "repaidAtSeparationMinor": "0",
                }
                for key, amount, pa, sp in lines
            ],
        },
    }


class SpinOffPerimeterExactAllocationTests(unittest.TestCase):
    def test_int64_line_allocation_ranks_remainders_exactly(self):
        self.assertEqual(Fraction(T * X, D) - (2**61 - 1), Fraction(D - 1, 2 * D))
        self.assertEqual(Fraction(T * Y, D) - (D - 2 - 2**61), Fraction(D + 1, 2 * D))
        self.assertEqual(float(Fraction(D - 1, 2 * D)), float(Fraction(D + 1, 2 * D)))
        result = spin_off_perimeter(_config([("plant", T, X, Y)]))
        self.assertEqual(result["perimeterStatus"], "computed")
        line = result["perimeter"]["lines"][0]
        self.assertEqual(line["parentMinor"], "2305843009213693951")
        self.assertEqual(line["spinMinor"], "6917529027641081854")
        self.assertEqual(line["parentMinor"], str(2**61 - 1))
        self.assertEqual(line["spinMinor"], str(D - 1 - 2**61))
        self.assertEqual(result["perimeter"]["parent"]["netAssetsMinor"], str(2**61 - 1))
        self.assertEqual(result["perimeter"]["spin"]["netAssetsMinor"], str(D - 1 - 2**61))
        self.assertEqual(result["perimeter"]["equityConservationResidualMinor"], "0")

    def test_fractional_pro_rata_lines_round_by_largest_remainder(self):
        # Line "even": 5 on drivers 1:1 -> 2.5 / 2.5; floors 2 + 2 = 4, the
        # tied spare unit goes to the first key: parent 3, spin 2
        # (half-up per side gives 3 + 3 = 6, residual -1 on parent -> 2 / 3).
        # Line "thirds": 10 on drivers 1:2 -> 10/3 / 20/3; floors 3 + 6 = 9,
        # spare unit to the spin (2/3 > 1/3): parent 3, spin 7
        # (floor with the residual on the parent gives 4 / 6).
        # Line "halves": 3 on drivers 1:1 -> 1.5 / 1.5; tie to the first key:
        # parent 2, spin 1 (half-even per side gives 2 + 2 = 4, residual -1 on
        # parent -> 1 / 2).
        self.assertEqual(Fraction(10 * 1, 3), Fraction(10, 3))
        result = spin_off_perimeter(
            _config([("even", 5, 1, 1), ("thirds", 10, 1, 2), ("halves", 3, 1, 1)])
        )
        lines = {row["id"]: (row["parentMinor"], row["spinMinor"]) for row in result["perimeter"]["lines"]}
        self.assertEqual(lines, {"even": ("3", "2"), "thirds": ("3", "7"), "halves": ("2", "1")})
        self.assertEqual(result["perimeter"]["parent"]["operatingAssetsMinor"], "8")
        self.assertEqual(result["perimeter"]["spin"]["operatingAssetsMinor"], "10")
        self.assertEqual(result["perimeter"]["combined"]["equityMinor"], "18")


if __name__ == "__main__":
    unittest.main()
