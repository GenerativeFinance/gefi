from copy import deepcopy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.purchase_allocation import purchase_allocation
from gefi_quant.royalty_intangible import royalty_intangible


def royalty_example():
    return {
        "assetId": "brand-a", "currency": "USD", "minorDigits": 2, "valuationDate": "2026-01-01",
        "bookValueMinor": "13000", "requestedAssurance": "none",
        "cases": {name: {"royaltyRatePpm": rate, "cashTaxRatePpm": 200_000, "annualDiscountRatePpm": 100_000,
                        "annualEligibleRevenueMinor": ["100000", "121000"]}
                  for name, rate in (("base", 100_000), ("upside", 150_000), ("downside", 50_000))},
    }


def exact(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


class RoyaltyIntangibleTests(unittest.TestCase):
    def test_hand_calculated_royalties_tax_discount_and_range(self):
        config = royalty_example()
        original = deepcopy(config)
        result = royalty_intangible(config)
        self.assertEqual(config, original)
        base = result["cases"]["base"]
        self.assertEqual([exact(p["afterTaxSavingsMinorExact"]) for p in base["annual"]], [8000, 9680])
        self.assertEqual([exact(p["presentValueMinorExact"]) for p in base["annual"]], [Fraction(80000, 11), 8000])
        self.assertEqual(exact(base["presentValueMinorExact"]), Fraction(168000, 11))
        self.assertEqual((base["indicativeFairValueMinor"], base["indicativeBookAdjustmentMinor"]), ("15273", "2273"))
        self.assertEqual(result["indicativeRangeMinor"], {"low": "7636", "high": "22909"})
        self.assertEqual(result["accountingApproval"], "review_required")

    def test_half_even_once_and_missing_books_remain_distinct_from_zero(self):
        for revenues, expected in ((["1"], "0"), (["3"], "2"), (["1", "1"], "1")):
            config = royalty_example()
            config["bookValueMinor"] = None
            for terms in config["cases"].values():
                terms.update(royaltyRatePpm=500_000, cashTaxRatePpm=0,
                             annualDiscountRatePpm=0, annualEligibleRevenueMinor=revenues)
            base = royalty_intangible(config)["cases"]["base"]
            self.assertEqual(base["indicativeFairValueMinor"], expected)
            self.assertIsNone(base["indicativeBookAdjustmentMinor"])

    def test_reviewed_value_slot_works_with_the_original_allocation_and_amortization(self):
        # Exercise a caller explicitly supplying the indicated amount as an assumed reviewed value.
        value = royalty_intangible(royalty_example())["cases"]["base"]["indicativeFairValueMinor"]
        path = Path(__file__).with_name("purchase-allocation-fixtures.json")
        config = json.loads(path.read_text())["cases"][0]["input"]
        config.update(cashConsiderationMinor="20000", stockFairValueMinor="0", contingentFairValueMinor="0",
                      noncontrollingFairValueMinor="0", previousInterestFairValueMinor="0", deferredTaxLiabilityMinor="0",
                      horizonMonths=24, liabilities=[], assets=[{"id": "brand-a", "fairValueMinor": value,
                          "taxBaseMinor": "0", "amortizationPolicy": "straight_line_month_end", "usefulLifeMonths": 24}])
        allocated = purchase_allocation(config)
        self.assertEqual(allocated["goodwillMinor"], "4727")
        self.assertEqual(allocated["allocationResidualMinor"], "0")
        self.assertEqual(sum(map(int, allocated["amortizationByMonthMinor"])), 15273)

    def test_rejects_incomparable_cases_and_refuses_unavailable_proof(self):
        config = royalty_example()
        config["cases"]["downside"]["annualEligibleRevenueMinor"] = ["100000"]
        with self.assertRaisesRegex(NumericalError, "VALUATION_HORIZONS_DIFFER"):
            royalty_intangible(config)
        config = royalty_example()
        config["cases"]["base"]["royaltyRatePpm"] = 1_000_001
        with self.assertRaises(NumericalError):
            royalty_intangible(config)
        result = royalty_intangible({**royalty_example(), "requestedAssurance": "proof_required"})
        self.assertEqual((result["computationStatus"], result["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))


if __name__ == "__main__":
    unittest.main()
