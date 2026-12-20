"""#1639 GEFI-INT-08.01: independent exact money oracle, its hand fixture and its kernel cross-checks."""

import ast
from fractions import Fraction
from pathlib import Path
import random
import shutil
import sys
import unittest
from unittest import mock

from intelligence.financial_oracle import crosscheck, evidence, money as m, money_cases

PACKAGE = Path(money_cases.__file__).resolve().parent
ORACLE_MODULES = ("__init__.py", "money.py", "money_cases.py")


class FixtureTests(unittest.TestCase):
    def setUp(self):
        self.doc = money_cases.load()

    def test_every_hand_entered_case_matches(self):
        result = money_cases.check(self.doc)
        self.assertGreaterEqual(result["cases"], 190)
        self.assertEqual(result["mismatches"], [])

    def test_fixture_covers_each_operation_mode_and_refusal(self):
        ops = {c["op"] for c in self.doc["cases"]}
        self.assertEqual(ops, {"round", "parse_minor", "parse_decimal", "display", "add", "subtract", "negate", "multiply",
                               "rescale", "total", "totals_by_currency", "allocate", "rate", "convert"})
        ties = {c["args"]["mode"] for c in self.doc["cases"] if c["op"] == "round" and c["args"]["denominator"] == "2"}
        self.assertEqual(ties, set(m.ROUNDING_MODES))
        refusals = {c["refuse"] for c in self.doc["cases"] if "refuse" in c}
        for code in ("CURRENCY_MISMATCH", "SCALE_MISMATCH", "OVERFLOW", "PRECISION_LOSS", "FX_RATE_REQUIRED", "NOT_EXACT",
                     "ROUNDING_MODE", "EMPTY_SUM", "ZERO_WEIGHTS"):
            self.assertIn(code, refusals)

    def test_a_wrong_tie_rule_is_detected(self):
        original = m.round_rational

        def half_up_everywhere(value, mode):
            return original(value, "half_up" if mode == "half_even" else mode)

        with mock.patch.object(m, "round_rational", half_up_everywhere):
            result = money_cases.check(self.doc)
        self.assertGreater(len(result["mismatches"]), 5)

    def test_binary_floats_get_the_half_cent_cases_wrong(self):
        # Why the contract refuses floats: 1.005 and 2.675 are below their decimal value in binary.
        self.assertEqual(round(1.005 * 100), 100)
        self.assertEqual(m.Money.parse_decimal("1.005", "USD", 2, "half_up").minor, 101)
        self.assertNotEqual(round(2.675, 2), 2.68)
        self.assertEqual(m.Money.parse_decimal("2.675", "USD", 2, "half_up").minor, 268)


class RationalDecimalAgreementTests(unittest.TestCase):
    def test_two_independent_rounding_paths_agree(self):
        rng = random.Random(1639)
        for i in range(4000):
            d = rng.choice([1, 2, 3, 7, 10, 100, 1000, 2 * 10**9, rng.randint(1, 10**15)])
            if i % 3 == 0:  # an exact tie (k + 1/2) written over 2d
                n, d = (2 * rng.randint(-(10**20), 10**20) + 1) * d, 2 * d
            else:
                n = rng.randint(-(2**70), 2**70)
            for mode in m.ROUNDING_MODES:
                self.assertEqual(m.round_rational(Fraction(n, d), mode), m.round_decimal(n, d, mode), (n, d, mode))

    def test_rounding_is_within_one_and_respects_direction(self):
        rng = random.Random(7)
        for _ in range(2000):
            x = Fraction(rng.randint(-(10**12), 10**12), rng.randint(1, 10**6))
            values = {mode: m.round_rational(x, mode) for mode in m.ROUNDING_MODES}
            for value in values.values():
                self.assertLess(abs(value - x), 1)
            self.assertLessEqual(values["floor"], x)
            self.assertGreaterEqual(values["ceiling"], x)
            self.assertLessEqual(abs(values["toward_zero"]), abs(x))
            for mode in ("half_even", "half_up", "half_down"):
                self.assertLessEqual(abs(values[mode] - x), Fraction(1, 2))


class AllocationTests(unittest.TestCase):
    def test_allocation_conserves_and_stays_within_one_minor_unit(self):
        rng = random.Random(41)
        for _ in range(1500):
            weights = [rng.randint(0, 50) for _ in range(rng.randint(1, 12))]
            if not any(weights):
                continue
            amount = rng.randint(-(10**16), 10**16)
            shares = m.allocate(m.Money("EUR", 2, amount), weights)
            self.assertEqual(sum(s.minor for s in shares), amount)
            for share, w in zip(shares, weights):
                self.assertLess(abs(share.minor - Fraction(amount * w, sum(weights))), 1)
                if w == 0:
                    self.assertEqual(share.minor, 0)


class ContractTests(unittest.TestCase):
    def test_floats_and_bools_are_refused(self):
        usd = m.Money("USD", 2, 100)
        for bad in (0.5, True):
            with self.assertRaises(m.OracleError) as caught:
                usd.multiply(bad, "half_even")
            self.assertEqual(caught.exception.code, "NOT_EXACT")
        with self.assertRaises(m.OracleError):
            m.Money("USD", 2, 1.0)
        with self.assertRaises(m.OracleError):
            m.Money("USD", True, 1)

    def test_mixed_currency_totals_stay_separate(self):
        items = [m.Money("USD", 2, 1), m.Money("EUR", 2, 2), m.Money("USD", 3, 3)]
        self.assertEqual(set(m.totals_by_currency(items)), {("USD", 2), ("EUR", 2), ("USD", 3)})

    def test_decimal_parsing_refuses_an_explicit_invalid_rounding_mode(self):
        for amount in ("1.00", "1.005"):
            for invalid in ("", False, 0):
                with self.subTest(amount=amount, invalid=invalid):
                    with self.assertRaises(m.OracleError) as caught:
                        m.Money.parse_decimal(amount, "USD", 2, invalid)
                    self.assertEqual(caught.exception.code, "ROUNDING_MODE")
        self.assertEqual(m.Money.parse_decimal("1.00", "USD", 2).minor, 100)
        self.assertEqual(m.Money.parse_decimal("1.005", "USD", 2, "half_up").minor, 101)
        with self.assertRaises(m.OracleError) as caught:
            m.Money.parse_decimal("1.005", "USD", 2)
        self.assertEqual(caught.exception.code, "PRECISION_LOSS")

    def test_rescale_always_names_a_rounding_mode(self):
        self.assertEqual(m.Money("USD", 2, 123).rescale(4, "half_even").minor, 12300)
        for money, scale in ((m.Money("USD", 2, 123), 4), (m.Money("USD", 3, 1235), 2)):
            with self.assertRaises(m.OracleError) as caught:
                money.rescale(scale, "nearest")
            self.assertEqual(caught.exception.code, "ROUNDING_MODE")


class EvidenceStatusTests(unittest.TestCase):
    def test_a_missing_runtime_is_incomplete_not_pass(self):
        with mock.patch.object(crosscheck.shutil, "which", return_value=None):
            self.assertEqual(crosscheck.typescript_kernels()["status"], "not_run")
        self.assertEqual(evidence.overall(["pass", "not_run"]), "incomplete")
        self.assertEqual(evidence.overall(["pass", "not_run", "fail"]), "fail")
        self.assertEqual(evidence.overall(["pass", "pass"]), "pass")


class IndependenceTests(unittest.TestCase):
    def test_oracle_modules_import_only_the_standard_library(self):
        stdlib = set(sys.stdlib_module_names) | {"__future__"}
        for name in ORACLE_MODULES:
            tree = ast.parse((PACKAGE / name).read_text())
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    roots = [alias.name.split(".")[0] for alias in node.names]
                elif isinstance(node, ast.ImportFrom):
                    if node.level:
                        self.assertNotIn(node.module, ("crosscheck", "evidence"), name)
                        continue
                    roots = [node.module.split(".")[0]]
                else:
                    continue
                for root in roots:
                    self.assertIn(root, stdlib, f"{name} imports {root}")

    def test_no_oracle_module_mentions_a_product_kernel(self):
        for name in ORACLE_MODULES:
            text = (PACKAGE / name).read_text()
            self.assertNotIn("import gefi_quant", text)
            self.assertNotIn("from gefi_quant", text)
            self.assertNotIn("packages/calc", text)


@unittest.skipUnless(shutil.which("node"), "node is not on PATH; the cross-language comparison is reported as not_run")
class TypeScriptKernelTests(unittest.TestCase):
    def test_calc_kernels_agree_with_the_oracle(self):
        result = crosscheck.typescript_kernels()
        self.assertEqual(result["status"], "pass", result.get("failures") or result)
        self.assertGreater(result["checks"]["round_even"], 2000)


if __name__ == "__main__":
    unittest.main()
