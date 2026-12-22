"""#1639 GEFI-INT-08.01: the Python money kernels agree with the independent money oracle.

The oracle lives in platform/ci/intelligence/financial_oracle and imports no product code; this
lane has services/quant-engine on its import path, so the gefi_quant side of the comparison runs here.
"""

from fractions import Fraction
import unittest
from unittest import mock

from intelligence.financial_oracle import crosscheck, money as m


class PythonMoneyKernelTests(unittest.TestCase):
    def test_round_even_amount_format_and_largest_remainder_agree(self):
        result = crosscheck.python_kernels()
        self.assertEqual(result["status"], "pass", result["failures"])
        self.assertGreater(result["checks"]["round_even"], 2000)
        self.assertGreater(result["checks"]["largest_remainder"], 400)

    def test_the_comparison_detects_a_kernel_that_rounds_ties_up(self):
        from gefi_quant import cash

        def half_up(numerator, denominator):
            return m.round_rational(Fraction(numerator, denominator), "half_up")

        with mock.patch.object(cash, "round_even", half_up):
            result = crosscheck.python_kernels()
        self.assertEqual(result["status"], "fail")
        self.assertGreater(result["failureCount"], 100)


if __name__ == "__main__":
    unittest.main()
