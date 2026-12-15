"""#142: what the frozen break-even IRR in growth-equity-exit-1.0.0's worked example does and does not say.

The base case invests 200 on 2026-01-01 and receives 200 on 2028-01-01, so the exact IRR is 0. The pinned shared
solver (gefi_quant/sparse_dated_returns.py) reports the lower end of its final bracket, -9.094947017725146e-13, whose
upper end is exactly "0". These tests keep that frozen value unchanged and make its meaning explicit: it is a
tolerance artifact, within the declared rateAbsoluteTolerance of the exact root, not a negative return.

Returning an exact 0 would change frozen study bytes for several models that share the solver (#142 comment of
13 Dec). That needs a new solver/producer version reviewed by S08 and the owner; it is not done here.
"""
from datetime import date
from fractions import Fraction
from decimal import Decimal
import json
from pathlib import Path
import unittest

from gefi_quant.sparse_dated_returns import sparse_dated_irrs

QE = Path(__file__).resolve().parents[1]
EXAMPLE = json.loads((QE / "declarations/growth-equity-exit-1.0.0-example.json").read_text())
FROZEN = -9.094947017725146e-13


def investor_flows(entry, transaction):
    price = int(entry["priceMinorPerUnit"])
    invested = (int(entry["primaryUnits"]) + int(entry["secondaryUnits"])) * price + int(entry["investorFeesMinor"])
    exit_date = date.fromisoformat("2028-01-01")  # the base case's single revenue step and exit date
    return {date.fromisoformat(entry["entryDate"]): -invested, exit_date: int(transaction["investorExitProceedsMinor"])}


class BreakEvenIrr(unittest.TestCase):
    def setUp(self):
        self.entry = EXAMPLE["input"]["entry"]
        self.base = EXAMPLE["output"]["cases"]["base"]["transaction"]
        self.irr = self.base["investorIrr"]

    def test_base_case_is_an_exact_break_even(self):
        flows = investor_flows(self.entry, self.base)
        self.assertEqual(sum(flows.values()), 0)
        self.assertEqual(self.base["investorMoic"], {"numerator": "1", "denominator": "1"})

    def test_frozen_value_is_kept_and_reproduced_by_the_pinned_solver(self):
        self.assertEqual(self.irr["annualRate"], FROZEN)
        self.assertEqual(self.irr["status"], "unique")
        self.assertEqual(sparse_dated_irrs(investor_flows(self.entry, self.base)), self.irr)

    def test_reported_rate_is_the_lower_bracket_end_within_the_declared_tolerance_of_the_exact_root(self):
        lower, upper = Decimal(self.irr["lowerAnnualRate"]), Decimal(self.irr["upperAnnualRate"])
        tolerance = Decimal(self.irr["rateAbsoluteTolerance"])
        self.assertEqual(upper, 0)                       # the exact root is the bracket's upper end
        self.assertLess(lower, 0)
        self.assertLessEqual(upper - lower, tolerance)
        self.assertEqual(self.irr["annualRate"], float(lower))
        self.assertLessEqual(abs(Decimal(repr(self.irr["annualRate"]))), tolerance)
        self.assertLessEqual(abs(Fraction(self.irr["npvResidualMinor"])), Fraction(self.irr["npvAbsoluteToleranceMinor"]))

    def test_primary_and_secondary_cash_are_routed_to_issuer_and_seller(self):
        price = int(self.entry["priceMinorPerUnit"])
        for name, case in EXAMPLE["output"]["cases"].items():
            t = case["transaction"]
            self.assertEqual(int(t["issuerGrossPrimaryMinor"]), int(self.entry["primaryUnits"]) * price, name)
            self.assertEqual(int(t["secondarySellerProceedsMinor"]), int(self.entry["secondaryUnits"]) * price, name)
            self.assertEqual(int(t["issuerClosingCashMinor"]), int(self.entry["issuerOpeningCashMinor"])
                             + int(t["issuerGrossPrimaryMinor"]) - int(self.entry["issuerFeesMinor"]), name)
            self.assertEqual(int(t["postRoundUnits"]), int(self.entry["preRoundCommonUnits"]) + int(self.entry["primaryUnits"]), name)


if __name__ == "__main__":
    unittest.main()
