"""GF-M35 independent allocation checks for rounding, conversion and capped classes."""
from fractions import Fraction as F
from itertools import permutations, product
import unittest

from gefi_quant.waterfall import distribute_waterfall


def common(key, weight):
    return dict(id=key, kind="common", seniority=100, asConvertedShares=str(weight),
                investedMinor="0", preferenceMultiplePpm=0, participationCapMultiplePpm=None,
                conversionRight="already_common")


def preferred(key, weight, invested, multiple=1_000_000, cap=None, convert=False):
    return {**common(key, weight), "kind": "participating" if cap else "non_participating",
            "seniority": 1, "investedMinor": str(invested), "preferenceMultiplePpm": multiple,
            "participationCapMultiplePpm": cap, "conversionRight": "elect_common" if convert else "never"}


def recover(classes, total):
    result = distribute_waterfall(dict(
        currency="USD", minorDigits=2, proceedsMinor=str(total), classes=list(classes),
        electionPolicy="class_best_response_preference_on_tie", roundingPolicy="largest_remainder_id_tie"))
    rows = result["classes"]
    assert len(rows) == len(classes)
    return {row["classId"]: row for row in rows}


def exact(row):
    v = row["payoutExactMinor"]
    return F(int(v["numerator"]), int(v["denominator"]))


def nearest_allocation(weights, total):
    # Enumerate every feasible whole-cent triple. Minimize squared distance to
    # the exact proportional quotas. On a tie, prefer earlier class IDs.
    options = ((a, b, total - a - b) for a in range(total + 1) for b in range(total - a + 1))
    denominator = sum(weights)

    def rank(option):
        distance = sum((v * denominator - w * total) ** 2 for v, w in zip(option, weights))
        return distance, tuple(-v for v in option)

    return min(options, key=rank)


class WaterfallExactAllocations(unittest.TestCase):
    def test_common_allocations_by_exhaustive_distance(self):
        for weights in [*product((1, 2, 3), repeat=3), (2**54, 2**54 + 1, 1)]:
            classes = [common(key, w) for key, w in zip("abc", weights)]
            for total in range(0, 13):
                rows = recover(classes[::-1], total)
                self.assertEqual([exact(rows[k]) for k in "abc"], [F(total*w, sum(weights)) for w in weights])
                self.assertEqual(tuple(int(rows[k]["payoutMinor"]) for k in "abc"),
                                 nearest_allocation(weights, total), (weights, total))

    def test_half_even_claim_and_cap_at_setup(self):
        # 5/2 -> 2, 13/2 -> 6, 7/2 -> 4 and 21/2 -> 10. 15/2 -> 8.
        for invested, cap_ppm, claim, cap in [(5, 1_300_000, 2, 6), (7, 1_500_000, 4, 10),
                                              (5, 1_500_000, 2, 8)]:
            classes = [common("c", 1), preferred("p", 1, invested, 500_000, cap_ppm)]
            for total in (claim, claim + 1, 100):
                row = recover(classes, total)["p"]
                self.assertEqual((int(row["preferenceClaimMinor"]), int(row["participationCapMinor"])),
                                 (claim, cap))
                self.assertEqual(exact(row), min(F(total + claim, 2), cap))

    def test_election_on_exact_value_before_penny_rounding(self):
        for claim in (100, 2**53, 2**53 + 1):
            classes = [common("a", 1), preferred("b", 1, claim, convert=True)]
            for delta in (-1, 0, 1):
                total = 2 * claim + delta
                row = recover(classes, total)["b"]
                self.assertEqual(row["election"], "converted_common" if delta > 0 else "preference")
                self.assertEqual(exact(row), max(claim, F(total, 2)))
                self.assertEqual(int(row["payoutMinor"]), claim)

    def test_two_caps_and_reallocation(self):
        classes = [common("c", 1), preferred("p", 1, 10, cap=1_200_000),
                   preferred("q", 2, 12, cap=1_500_000)]
        # Claims total 22. At 30, p reaches 12. At 33, q reaches 18.
        for order in permutations(classes):
            for total in (0, 11, 21, 22, 23, 29, 30, 31, 32, 33, 34, 100):
                if total <= 22:
                    p, q = F(5*total, 11), F(6*total, 11)
                elif total <= 30:
                    p, q = 10 + F(total - 22, 4), 12 + F(total - 22, 2)
                else:
                    p, q = 12, min(18, 16 + F(2*(total - 30), 3))
                rows = recover(order, total)
                self.assertEqual([exact(rows[k]) for k in "cpq"], [total - p - q, p, q])

    def test_rank_and_weight_are_independent(self):
        classes = [common("a", 1), preferred("b", 1, 4), preferred("c", 2, 6),
                   {**preferred("d", 10, 3), "seniority": 0}]
        for total in (0, 1, 3, 4, 8, 12, 13, 100):
            rows = recover(classes, total)
            equal_rank = max(0, min(total - 3, 10))
            self.assertEqual([exact(rows[k]) for k in "abcd"],
                             [max(0, total - 13), F(2*equal_rank, 5), F(3*equal_rank, 5), min(total, 3)])
