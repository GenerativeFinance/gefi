"""#1640 GEFI-INT-08.02: discounting, IRR, runway and working-capital kernels agree with the independent oracle."""

from fractions import Fraction
import unittest
from unittest import mock

from intelligence.financial_oracle import crosscheck_valuation


class PythonValuationKernelTests(unittest.TestCase):
    def test_kernels_agree_with_the_oracle(self):
        result = crosscheck_valuation.python_kernels()
        self.assertEqual(result["status"], "pass", result["failures"])
        self.assertGreater(result["checks"]["periodic_irrs"], 150)
        self.assertEqual(result["domainDifferences"]["negative_opening_cash_refused"], 1)

    def test_an_npv_kernel_that_discounts_one_extra_period_is_detected(self):
        from gefi_quant import discounting

        original = discounting.npv
        with mock.patch.object(discounting, "npv", lambda flows, ppm: original(flows, ppm) / (1 + Fraction(ppm, 10**6))):
            self.assertEqual(crosscheck_valuation.python_kernels()["status"], "fail")

    def test_a_ccc_that_adds_payables_days_is_detected(self):
        from gefi_quant import working_capital

        original = working_capital.working_capital_period

        def wrong(config):
            out = original(config)
            ratios = out["ratios"]
            if ratios["cashConversionCycle"]["status"] == "finite":
                ccc = Fraction(int(ratios["cashConversionCycle"]["numerator"]), int(ratios["cashConversionCycle"]["denominator"]))
                dpo = Fraction(int(ratios["dpo"]["numerator"]), int(ratios["dpo"]["denominator"]))
                wrong_ccc = ccc + 2 * dpo
                ratios["cashConversionCycle"] = {**ratios["cashConversionCycle"], "numerator": str(wrong_ccc.numerator), "denominator": str(wrong_ccc.denominator)}
            return out

        with mock.patch.object(working_capital, "working_capital_period", wrong):
            self.assertEqual(crosscheck_valuation.python_kernels()["status"], "fail")


if __name__ == "__main__":
    unittest.main()
