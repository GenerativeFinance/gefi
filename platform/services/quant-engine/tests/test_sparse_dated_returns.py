import copy
from datetime import date, timedelta
from decimal import Decimal, localcontext
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.discounting import periodic_irrs
from gefi_quant.fund_performance import fund_performance
from gefi_quant.sparse_dated_returns import (
    fund_performance_with_sparse_irrs,
    sparse_dated_irrs,
)
from record_model_evidence import assert_subset

CASES = json.loads(
    Path(__file__).with_name("sparse-fund-performance-fixtures.json").read_text()
)["cases"]


def fraction(row):
    return Fraction(int(row["numerator"]), int(row["denominator"]))


class SparseDatedReturnTests(unittest.TestCase):
    def test_hand_multiple_repeated_and_unequal_date_roots(self):
        for case in CASES:
            with self.subTest(case=case["id"]):
                result = fund_performance_with_sparse_irrs(case["input"])
                assert_subset(case["expected"], result, 1e-10)
                for basis in ("gross", "net"):
                    for root in result[basis]["irr"].get("roots", []):
                        self.assertLessEqual(
                            abs(fraction(root["npvResidualExactMinor"])),
                            Fraction(1, 10**8),
                        )
                        self.assertLessEqual(
                            fraction(root["gridRateUpperExact"])
                            - fraction(root["gridRateLowerExact"]),
                            Fraction(1, 10**36),
                        )

    def test_independent_sqrt_annualization_and_large_money_residual(self):
        with localcontext() as context:
            context.prec = 70
            result = fund_performance_with_sparse_irrs(CASES[3]["input"])
            for root, factor in zip(result["gross"]["irr"]["roots"], ("1.1", "1.2")):
                reference = Decimal(factor).sqrt() - 1
                self.assertLess(
                    abs(Decimal(root["annualRateApproxDecimal"]) - reference),
                    Decimal("1e-30"),
                )
        origin = date(2026, 1, 1)
        result = sparse_dated_irrs(
            {
                origin: -(10**18),
                origin + timedelta(days=365): 230 * 10**16,
                origin + timedelta(days=730): -132 * 10**16,
            }
        )
        self.assertEqual(result["status"], "multiple")
        for root in result["roots"]:
            self.assertLessEqual(
                abs(fraction(root["npvResidualExactMinor"])), Fraction(1, 10**8)
            )

    def test_no_guess_dependent_scalar_and_gross_net_identity_preservation(self):
        config = copy.deepcopy(CASES[0]["input"])
        original = copy.deepcopy(config)
        result = fund_performance_with_sparse_irrs(config)
        self.assertIsNone(result["gross"]["irr"]["annualRate"])
        old = fund_performance(config["performance"])
        for basis in ("gross", "net"):
            for metric in (
                "dpi",
                "rvpi",
                "tvpi",
                "tvpiIdentityResidual",
                "markFreshness",
                "sourceFlowIds",
            ):
                self.assertEqual(result[basis][metric], old[basis][metric])
        self.assertEqual(config, original)
        # The existing helper and its recorded output remain unchanged by default.
        self.assertEqual(
            periodic_irrs([-100, 230, -132])["rateBracketTolerance"], "0.000000000001"
        )

    def test_date_translation_zero_flows_and_decimal_only_large_annual_rates(self):
        first = date(2026, 1, 1)
        shifted = date(2030, 2, 17)
        flows = {
            first: -100,
            first + timedelta(days=365): 230,
            first + timedelta(days=730): -132,
        }
        reference = sparse_dated_irrs(flows)
        translated = sparse_dated_irrs(
            {shifted + (d - first): v for d, v in flows.items()}
            | {shifted + timedelta(days=100): 0}
        )
        self.assertEqual(reference, translated)
        result = sparse_dated_irrs(
            {
                first: -100,
                first + timedelta(days=1): 230,
                first + timedelta(days=2): -132,
            }
        )
        self.assertEqual(result["exactDistinctRootCount"], 2)
        self.assertTrue(
            all(root["annualRateApproxDecimal"] for root in result["roots"])
        )
        self.assertTrue(
            any(
                root["rateDisplayEncoding"] == "decimal_only"
                for root in result["roots"]
            )
        )
        negative = sparse_dated_irrs(
            {
                first: -200,
                first + timedelta(days=1): 250,
                first + timedelta(days=2): -75,
            }
        )
        self.assertEqual(negative["status"], "inconclusive")
        self.assertEqual(negative["exactDistinctRootCount"], 2)
        self.assertTrue(
            any(root["annualRateApproxDecimal"] is None for root in negative["roots"])
        )
        self.assertTrue(
            all(root["logOnePlusAnnualRateApprox"] for root in negative["roots"])
        )

    def test_policy_and_precision_limits_are_explicit(self):
        config = copy.deepcopy(CASES[0]["input"])
        config["irrPolicy"] = "choose_a_guess_and_hide_other_roots"
        with self.assertRaises(NumericalError):
            fund_performance_with_sparse_irrs(config)
        for places in (11, 49, True):
            with self.assertRaises(NumericalError):
                periodic_irrs([-100, 110], rate_decimal_places=places)
        self.assertEqual(
            sparse_dated_irrs({date(2026, 1, 1): 0})["status"], "undefined"
        )
        with self.assertRaises(NumericalError):
            sparse_dated_irrs({"2026-01-01": 100})


if __name__ == "__main__":
    unittest.main()
