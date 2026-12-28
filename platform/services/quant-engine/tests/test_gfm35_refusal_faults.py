"""#1236: GF-M35 waterfall-1.0.0 refusals that no behavioural test protected.

Faults in ci/financial-faults/gfm35-waterfall.json that removed one of these refusals escaped every
test, except the missing common class, which only stored study replays noticed. The producer is unchanged. Each case starts from terms the producer accepts, so a
refusal comes from the changed term alone.
"""

import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.waterfall import distribute_waterfall


def row(identity, kind="common", **terms):
    base = {"id": identity, "kind": kind, "seniority": 0, "asConvertedShares": "1", "investedMinor": "0",
            "preferenceMultiplePpm": 0, "participationCapMultiplePpm": None,
            "conversionRight": "already_common" if kind == "common" else "never"}
    return {**base, **terms}


def distribute(classes):
    return distribute_waterfall({
        "currency": "USD", "minorDigits": 2, "proceedsMinor": "100", "classes": classes,
        "electionPolicy": "class_best_response_preference_on_tie", "roundingPolicy": "largest_remainder_id_tie",
    })


class WaterfallRefusalFaults(unittest.TestCase):
    def refused(self, code, field, classes):
        with self.assertRaises(NumericalError) as caught:
            distribute(classes)
        self.assertEqual((caught.exception.code, caught.exception.field), (code, field))

    def test_a_cap_below_the_preference_multiple_is_refused(self):
        def capped(cap):
            return [row("common"), row("p", "participating", investedMinor="10", preferenceMultiplePpm=2_000_000,
                                       participationCapMultiplePpm=cap)]
        # A cap equal to the 2x preference is allowed: p receives 20 and nothing more.
        self.assertEqual([c["payoutMinor"] for c in distribute(capped(2_000_000))["classes"]], ["80", "20"])
        self.refused("INVALID_INTEGER", "participationCapMultiplePpm", capped(1_999_999))

    def test_a_common_class_with_an_investment_is_refused(self):
        self.assertEqual(distribute([row("common")])["classes"][0]["payoutMinor"], "100")
        self.refused("COMMON_CLASS_TERMS", "common", [row("common", investedMinor="1")])

    def test_class_ids_are_unique(self):
        self.assertEqual([c["payoutMinor"] for c in distribute([row("a"), row("b")])["classes"]], ["50", "50"])
        self.refused("DUPLICATE_CLASS", "a", [row("a"), row("a")])

    def test_at_most_ten_classes_are_searched(self):
        self.assertEqual(len(distribute([row(f"c{i:02}") for i in range(10)])["classes"]), 10)
        self.refused("CLASS_LIMIT", "classes", [row(f"c{i:02}") for i in range(11)])

    def test_a_common_residual_class_is_required(self):
        # Without this check the 10 preference would be paid and the other 90 would have no recipient.
        self.refused("COMMON_RESIDUAL_CLASS_REQUIRED", "classes",
                     [row("p", "non_participating", investedMinor="10", preferenceMultiplePpm=1_000_000)])


if __name__ == "__main__":
    unittest.main()
