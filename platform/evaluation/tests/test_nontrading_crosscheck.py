"""S09-T18: the independent cross-check of GF-M42..M47, GF-M50 and GF-M83 (#154-#159, #162, #195).

Checks that the reference is independent of the producers, that its primitives give known answers, that it detects
a one-minor-unit or 1e-6 IRR perturbation in every product, and that on the pinned fixtures every product agrees
with it and handles its as-of or time-ordering boundary. A disagreement here is a finding about the producer: it
must be reported, not fixed by editing the producer, its fixtures or frozen results.
"""
import ast
import copy
from datetime import date
from fractions import Fraction
from pathlib import Path
import sys
import unittest

EVALUATION = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(EVALUATION))

from nontrading_crosscheck import reference as ref  # noqa: E402
from nontrading_crosscheck import run  # noqa: E402

PRODUCTS = {model: (producer, fixture, check) for _, model, producer, _, fixture, check in run.PRODUCTS}


class Independence(unittest.TestCase):
    def test_reference_imports_nothing_from_the_producers(self):
        for module in ("reference.py", "../securitization_reference.py"):
            tree = ast.parse((EVALUATION / "nontrading_crosscheck" / module).read_text())
            names = {a.name for n in ast.walk(tree) if isinstance(n, ast.Import) for a in n.names}
            names |= {n.module or "" for n in ast.walk(tree) if isinstance(n, ast.ImportFrom)}
            with self.subTest(module=module):
                self.assertFalse([n for n in names if "gefi_quant" in n], names)
                self.assertLessEqual(names, {"__future__", "datetime", "decimal", "fractions"})


class Primitives(unittest.TestCase):
    def test_half_even_rounding(self):
        self.assertEqual([ref.rhe(Fraction(x, 2)) for x in (1, 3, 5, -1, -3)], [0, 2, 2, 0, -2])
        self.assertEqual(ref.rhe(Fraction(7, 3)), 2)

    def test_periodic_present_value(self):
        self.assertEqual(ref.pv([-100, 110], 100_000), 0)
        self.assertEqual(ref.pv([0, 121], 100_000) * 1, Fraction(110))

    def test_dated_root_known_answers(self):
        root = ref.dated_root({date(2027, 1, 1): -1000, date(2028, 1, 1): 1100})
        self.assertLess(abs(Fraction(root) - Fraction(1, 10)), Fraction(1, 10**60))
        self.assertIsNone(ref.dated_root({date(2027, 1, 1): -1000}))  # total loss: no sign change, no root
        self.assertIsNone(ref.dated_root({date(2027, 1, 1): -1, date(2028, 1, 1): 3, date(2029, 1, 1): -2}))


PERTURB = {
    "GF-M42": lambda o: o["periods"][0].update(cfadsMinor=str(int(o["periods"][0]["cfadsMinor"]) + 1)),
    "GF-M43": lambda o: o["operatingTimeline"][-1].update(
        operatingRevenueMinor=str(int(o["operatingTimeline"][-1]["operatingRevenueMinor"]) + 1)),
    "GF-M44": lambda o: o["generation"][0].update(
        electricitySettlementMinor=str(int(o["generation"][0]["electricitySettlementMinor"]) + 1)),
    "GF-M45": lambda o: o["months"][0].update(cashCostMinor=str(int(o["months"][0]["cashCostMinor"]) + 1)),
    "GF-M46": lambda o: o["investorIrr"].update(annualRate=o["investorIrr"]["annualRate"] * (1 + 1e-6)),
    "GF-M47": lambda o: o.update(leasePresentCostMinor=str(int(o["leasePresentCostMinor"]) + 1)),
    "GF-M50": lambda o: o["tranches"][0].update(principalPaidMinor=str(int(o["tranches"][0]["principalPaidMinor"]) + 1)),
    "GF-M83": lambda o: o["segments"][0]["balances"]["allBalancesMinor"].update(
        cutoff=str(int(o["segments"][0]["balances"]["allBalancesMinor"]["cutoff"]) + 1)),
}


class Sensitivity(unittest.TestCase):
    def test_every_product_detects_a_perturbed_output(self):
        for model, (producer, fixture, check) in PRODUCTS.items():
            case = run._cases(fixture)[0]["input"]
            out = producer(copy.deepcopy(case))
            with self.subTest(model=model):
                self.assertTrue(all(r["agree"] for r in check(case, copy.deepcopy(out))))
                PERTURB[model](out)
                self.assertTrue([r for r in check(case, out) if not r["agree"]])


class PinnedCrossCheck(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = {p["model"]: p for p in run.run_all()["products"]}

    def test_all_eight_products_are_covered(self):
        self.assertEqual(sorted(self.report), ["GF-M42", "GF-M43", "GF-M44", "GF-M45", "GF-M46", "GF-M47", "GF-M50", "GF-M83"])
        for model, p in self.report.items():
            with self.subTest(model=model):
                self.assertGreaterEqual(p["checks"], 13)
                self.assertTrue(any(c["checks"] for c in p["cases"]))

    def test_every_product_agrees_with_the_independent_reference(self):
        for model, p in self.report.items():
            with self.subTest(model=model):
                self.assertEqual(p["disagreements"], 0, [d for c in p["cases"] for d in c["disagreements"]][:5])

    def test_as_of_and_time_ordering_boundaries(self):
        for model, p in self.report.items():
            with self.subTest(model=model):
                self.assertTrue(p["asOf"]["agree"], p["asOf"])
        self.assertEqual(self.report["GF-M83"]["asOf"]["kind"], "ignored_after_as_of")
        # Known #195 time-ordering finding, recorded rather than hidden: a pre-opening snapshot is accepted.
        self.assertIn("accepted", self.report["GF-M83"]["asOf"]["relatedTimeOrdering"]["observed"])


if __name__ == "__main__":
    unittest.main()
