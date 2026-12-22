"""#1641 GEFI-INT-08.03: the GF-M48 debt kernel and the purchase journals agree with the independent oracles."""

import unittest
from unittest import mock

from intelligence.financial_oracle import crosscheck_debt


class PythonDebtKernelTests(unittest.TestCase):
    def test_debt_schedule_and_journals_agree_with_the_oracle(self):
        result = crosscheck_debt.python_kernels()
        self.assertEqual(result["status"], "pass", result["failures"])
        self.assertEqual(result["checks"]["debt_schedule"], 400)
        self.assertGreater(result["kernelBlockedOnArrears"], 50)  # the multi-period shortfall path is exercised
        self.assertGreater(result["checks"]["purchase_journals"], 10)

    def test_a_kernel_that_rounds_interest_half_up_is_detected(self):
        from gefi_quant import debt

        def half_up(numerator, denominator):
            q, r = divmod(numerator, denominator)
            return q + (2 * r >= denominator)

        with mock.patch.object(debt, "round_even", half_up):
            self.assertEqual(crosscheck_debt.python_kernels()["status"], "fail")

    def test_a_kernel_that_silently_continues_after_a_missed_payment_is_detected(self):
        from gefi_quant import debt

        original = debt.debt_schedule

        def no_block(config):
            out = original(config)
            if out["computationStatus"] == "blocked":
                out = {**out, "computationStatus": "computed"}
            return out

        with mock.patch.object(debt, "debt_schedule", no_block):
            self.assertEqual(crosscheck_debt.python_kernels()["status"], "fail")


if __name__ == "__main__":
    unittest.main()
