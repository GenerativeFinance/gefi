"""#1640 GEFI-INT-08.02: independent valuation, runway and working-capital oracle."""

import ast
from fractions import Fraction
from itertools import combinations
from pathlib import Path
import random
import shutil
import sys
import unittest
from unittest import mock

from intelligence.financial_oracle import crosscheck_valuation, valuation as v, valuation_cases

PACKAGE = Path(valuation_cases.__file__).resolve().parent
RATES = [Fraction(-1, 2), Fraction(0), Fraction(1, 10), Fraction(1, 5), Fraction(1, 2), Fraction(1), Fraction(3)]


def flows_with_roots(rates, multiplicity=1, lead=1):
    """Integer flows whose NPV(r) = lead * prod((1+r_i)x - 1)^m in x = 1/(1+r)."""
    poly = [Fraction(lead)]
    for r in rates:
        for _ in range(multiplicity):
            poly = [(poly[k - 1] * (1 + r) if k else 0) - (poly[k] if k < len(poly) else 0) for k in range(len(poly) + 1)]
    scale = 1
    for c in poly:
        scale = scale * c.denominator // __import__("math").gcd(scale, c.denominator)
    return [int(c * scale) for c in poly]


class FixtureTests(unittest.TestCase):
    def test_every_hand_entered_case_matches(self):
        result = valuation_cases.check(valuation_cases.load())
        self.assertGreaterEqual(result["cases"], 60)
        self.assertEqual(result["mismatches"], [])

    def test_fixture_covers_the_required_edge_cases(self):
        ids = {c["id"] for c in valuation_cases.load()["cases"]}
        for required in ("npv:zero-rate", "irr:two-roots", "irr:three-roots", "irr:tangent-double-root", "irr:golden",
                         "gordon:g-equals-r", "dcf:negative-equity", "static_runway:(-5, 0, 10)",
                         "working_capital:no-credit-sales"):
            self.assertIn(required, ids)

    def test_a_valuation_that_discounts_period_zero_is_detected(self):
        original = v.npv
        with mock.patch.object(v, "npv", lambda flows, rate: original([0, *flows], rate)):
            self.assertGreater(len(valuation_cases.check(valuation_cases.load())["mismatches"]), 5)


class IrrTests(unittest.TestCase):
    def test_constructed_roots_are_all_recovered_exactly(self):
        for size in (1, 2, 3, 4):
            for rates in combinations(RATES, size):
                for multiplicity in (1, 2):
                    if size * multiplicity > 6:
                        continue
                    result = v.irr(flows_with_roots(rates, multiplicity, lead=-3))
                    self.assertEqual([r["lower"] for r in result["roots"]], sorted(rates), (rates, multiplicity))
                    self.assertTrue(all(r["exact"] for r in result["roots"]))

    def test_irrational_brackets_change_npv_sign_and_are_narrow(self):
        rng = random.Random(1640)
        for _ in range(150):
            flows = [rng.randint(-50, 50) for _ in range(rng.randint(2, 7))]
            for root in v.irr(flows)["roots"]:
                if root["exact"]:
                    self.assertEqual(v.npv(flows, root["lower"]), 0)
                    continue
                self.assertLessEqual(root["upper"] - root["lower"], Fraction(1, 10**12))
                a, b = v.npv(flows, root["lower"]), v.npv(flows, root["upper"])
                self.assertLess(a * b, 0, flows)

    def test_status_is_never_a_number_when_undefined(self):
        self.assertEqual(v.irr([0, 0])["status"], "undefined")
        self.assertEqual(v.irr([3, 4])["roots"], [])


class NpvTests(unittest.TestCase):
    def test_backward_recursion_equals_the_textbook_sum(self):
        rng = random.Random(16)
        for _ in range(300):
            flows = [rng.randint(-(10**9), 10**9) for _ in range(rng.randint(1, 40))]
            rate = Fraction(rng.randint(-999, 5000), 1000)
            direct = sum(Fraction(c) / (1 + rate) ** i for i, c in enumerate(flows))
            self.assertEqual(v.npv(flows, rate), direct)

    def test_dcf_terminal_equals_perpetuity_sum_limit(self):
        # Gordon value at N equals the PV at N of FCF_N(1+g)^k/(1+r)^k for k >= 1; check a long partial sum converges.
        r, g, fcf = Fraction(1, 10), Fraction(1, 50), 100
        partial = sum(fcf * (1 + g) ** k / (1 + r) ** k for k in range(1, 400))
        self.assertLess(v.gordon_terminal_value(fcf, r, g) - partial, Fraction(1, 10**6))


class RunwayAndWorkingCapitalTests(unittest.TestCase):
    def test_zero_cash_month_is_the_first_nonpositive_month_end(self):
        rng = random.Random(4)
        for _ in range(500):
            cash, receipts, payments, horizon = rng.randint(0, 10**6), rng.randint(0, 1000), rng.randint(0, 1000), rng.randint(1, 120)
            got = v.zero_cash_month(cash, receipts, payments, horizon)
            walk = next((k for k in range(horizon + 1) if cash + k * (receipts - payments) <= 0), None)
            self.assertEqual(got["month"], walk)

    def test_negative_cash_is_exhausted_not_negative_months(self):
        result = v.static_runway(-1, 0, 5)
        self.assertEqual((result["status"], result["months"]), ("exhausted", None))


class IndependenceTests(unittest.TestCase):
    def test_valuation_modules_import_only_the_standard_library_and_the_oracle(self):
        stdlib = set(sys.stdlib_module_names) | {"__future__"}
        for name in ("valuation.py", "valuation_cases.py"):
            for node in ast.walk(ast.parse((PACKAGE / name).read_text())):
                if isinstance(node, ast.ImportFrom) and node.level:
                    targets = [node.module] if node.module else [alias.name for alias in node.names]
                    for target in targets:
                        self.assertIn(target, ("money", "valuation"), name)
                elif isinstance(node, ast.ImportFrom):
                    self.assertIn(node.module.split(".")[0], stdlib, name)
                elif isinstance(node, ast.Import):
                    for alias in node.names:
                        self.assertIn(alias.name.split(".")[0], stdlib, name)


@unittest.skipUnless(shutil.which("node"), "node is not on PATH; the cross-language comparison is reported as not_run")
class TypeScriptKernelTests(unittest.TestCase):
    def test_calc_runway_and_working_capital_agree_with_the_oracle(self):
        result = crosscheck_valuation.typescript_kernels()
        self.assertEqual(result["status"], "pass", result.get("failures") or result)
        self.assertGreater(result["checks"]["workingCapitalPeriod"], 300)


if __name__ == "__main__":
    unittest.main()
