"""GF-M25 (spin-off-1.0.0) exact-reference allocation and rounding cases (#1243).

Kept in a new file because open PR #811 edits tests/test_spin_off.py.
Two cases through ``spin_off``:

* an int64-scale historical cost pool split by usage drivers whose
  remainders differ by 1/D with D = 2**63 - 1, below binary64 resolution at
  0.5, so only exact ranking in ``largest_remainder`` gives the spare unit to
  the right entity; and
* a fractional transition-fee rate (one of two days in each period) landing
  exactly on half a minor unit, pinning round-half-to-even
  (``tsa = round_even(...)``), plus fractional historical pool splits.

Expected values are derived by hand below, not taken from the engine.
"""

from fractions import Fraction
import unittest

from gefi_quant.spin_off import spin_off

# Shared int64 construction. D = 2**63 - 1 (= I64_MAX), X = 2**61, Y = D - X,
# T = D - 2. Because 2**63 = D + 1, T*X/D = (2**61 - 1) + (2**62 - 1)/D, so
# the parent (driver X) has remainder 1/2 - 1/(2D) and the spin (driver Y)
# 1/2 + 1/(2D). Exact ranking gives the spare unit to the spin:
# parent 2**61 - 1, spin D - 1 - 2**61. In binary64 both remainders are 0.5;
# a float ranking ties and key order ("parent" < "spin") gives it to the parent.
D = 2**63 - 1
X = 2**61
Y = D - X
T = D - 2


def _outcome(pool_id):
    return {
        "poolId": pool_id,
        "unseparatedCostMinor": "0",
        "parentCostMinor": "0",
        "spinCostMinor": "0",
        "eliminatedMinor": "0",
        "parentStrandedSubsetMinor": "0",
    }


def _period(start, end, pool_ids, fee):
    return {
        "startDate": start,
        "endExclusive": end,
        "parentRevenueMinor": "0",
        "spinRevenueMinor": "0",
        "parentDirectCostMinor": "0",
        "spinDirectCostMinor": "0",
        "poolOutcomes": [_outcome(p) for p in pool_ids],
        "spinNewCostMinor": "0",
        "parentOneTimeCostMinor": "0",
        "spinOneTimeCostMinor": "0",
        "fullPeriodTransitionFeeMinor": str(fee),
    }


def _config(pools, periods, transition=("2026-01-01", "2026-01-01")):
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
            "reportedCostMinor": str(sum(cost for _, cost, _, _ in pools)),
        },
        "pools": [
            {"id": key, "costMinor": str(cost), "basis": "usage", "parentDriver": str(pa), "spinDriver": str(sp)}
            for key, cost, pa, sp in pools
        ],
        "parentOpeningCashMinor": "0",
        "spinOpeningCashMinor": "0",
        "transitionStartDate": transition[0],
        "transitionEndExclusive": transition[1],
        "periods": periods,
    }


class SpinOffExactAllocationTests(unittest.TestCase):
    def test_int64_pool_allocation_ranks_remainders_exactly(self):
        self.assertEqual(Fraction(T * X, D) - (2**61 - 1), Fraction(D - 1, 2 * D))
        self.assertEqual(Fraction(T * Y, D) - (D - 2 - 2**61), Fraction(D + 1, 2 * D))
        self.assertEqual(float(Fraction(D - 1, 2 * D)), float(Fraction(D + 1, 2 * D)))
        result = spin_off(
            _config(
                [("shared", T, X, Y)],
                [_period("2026-01-01", "2026-02-01", ["shared"], 0)],
            )
        )
        self.assertEqual(
            result["historicalAllocations"],
            [
                {
                    "id": "shared",
                    "basis": "usage",
                    "parentAllocatedMinor": "2305843009213693951",
                    "spinAllocatedMinor": "6917529027641081854",
                }
            ],
        )
        allocation = result["historicalAllocations"][0]
        self.assertEqual(allocation["parentAllocatedMinor"], str(2**61 - 1))
        self.assertEqual(allocation["spinAllocatedMinor"], str(D - 1 - 2**61))

    def test_fractional_transition_fee_rounds_half_to_even(self):
        # Two 2-day periods; the transition service runs 2026-01-02 to
        # 2026-01-04, overlapping each period by 1 day, so the fee rate is 1/2.
        # Fee 5 -> 2.5 -> half-even 2 (half-up 3); fee 3 -> 1.5 -> half-even 2
        # (floor 1). The fee is a parent receipt and a spin cost.
        self.assertEqual(Fraction(5 * 1, 2), Fraction(5, 2))
        self.assertEqual(Fraction(3 * 1, 2), Fraction(3, 2))
        # Historical pools: cost 5 on drivers 1:1 -> 2.5 / 2.5, tie broken by
        # key, parent 3 / spin 2; cost 10 on drivers 1:2 -> 3.33.. / 6.66..,
        # spare unit to the spin (2/3 > 1/3): parent 3 / spin 7.
        pools = [("even", 5, 1, 1), ("thirds", 10, 1, 2)]
        result = spin_off(
            _config(
                pools,
                [
                    _period("2026-01-01", "2026-01-03", ["even", "thirds"], 5),
                    _period("2026-01-03", "2026-01-05", ["even", "thirds"], 3),
                ],
                transition=("2026-01-02", "2026-01-04"),
            )
        )
        self.assertEqual(
            [(a["parentAllocatedMinor"], a["spinAllocatedMinor"]) for a in result["historicalAllocations"]],
            [("3", "2"), ("3", "7")],
        )
        rows = result["periods"]
        self.assertEqual([r["transitionFeeMinor"] for r in rows], ["2", "2"])
        self.assertEqual([r["parentOperatingCashMinor"] for r in rows], ["2", "2"])
        self.assertEqual([r["spinOperatingCashMinor"] for r in rows], ["-2", "-2"])
        self.assertEqual([r["parentClosingCashMinor"] for r in rows], ["2", "4"])
        self.assertEqual([r["spinClosingCashMinor"] for r in rows], ["-2", "-4"])
        self.assertEqual([r["combinedResidualMinor"] for r in rows], ["0", "0"])


if __name__ == "__main__":
    unittest.main()
