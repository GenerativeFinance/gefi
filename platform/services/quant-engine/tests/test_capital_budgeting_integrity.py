"""#1246 part A: GF-M41 capital-budgeting-1.0.0 selection integrity, tested against hand-derived values.

Integers and Fraction only; no float equality. These tests document the pinned 1.0.0 producer
(capital_budgeting.py, sha256 0e296de5...). They are not a fix: part B (a 1.0.1 module) is an owner decision.
"""

from fractions import Fraction
import hashlib
from itertools import permutations
from pathlib import Path
import unittest

from gefi_quant import capital_budgeting as producer
from gefi_quant.capital_budgeting import capital_budget

PRODUCER_SHA256 = "0e296de5a76223256ba276ec8d5f517c5b8487af7beb503e81ef31a5fc0942c8"
ONE_PLUS_RATE = Fraction(11, 10)  # 100000 ppm per 365-day period


def project(identity, commitment, flows, requires=(), group=None):
    dates = ["2026-01-01", "2027-01-01", "2028-01-01"]
    return {
        "id": identity,
        "capitalCommitmentMinor": str(commitment),
        "requires": list(requires),
        "exclusionGroup": group,
        "cashFlows": [{"date": dates[i], "amountMinor": str(c)} for i, c in enumerate(flows)],
    }


def config(projects, budget):
    return {
        "currency": "USD", "minorDigits": 2, "valuationDate": "2026-01-01", "periodDays": 365,
        "discountRatePpmPerPeriod": 100000, "cashFlowBasis": "nominal_after_tax",
        "paybackConvention": "first_nonnegative_observation_after_investment",
        "capitalBudgetMinor": str(budget), "projects": projects,
    }


def exact(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def hand_npv(flows):
    return sum((Fraction(c) / ONE_PLUS_RATE**i for i, c in enumerate(flows)), Fraction(0))


class CapitalBudgetingIntegrityTests(unittest.TestCase):
    def test_producer_bytes_are_the_pinned_1_0_0(self):
        digest = hashlib.sha256(Path(producer.__file__).read_bytes()).hexdigest()
        self.assertEqual(digest, PRODUCER_SHA256)

    def test_every_project_order_and_budget_gives_the_hand_derived_allocation(self):
        # a: -60, +72 -> 60/11; b: -50, +66 -> 10; c: -30, +44 -> 10 and requires a; a and b share a site.
        flows = {"a": [-60, 72], "b": [-50, 66], "c": [-30, 44]}
        self.assertEqual({k: hand_npv(v) for k, v in flows.items()},
                         {"a": Fraction(60, 11), "b": Fraction(10), "c": Fraction(10)})
        rows = {
            "a": project("a", 60, flows["a"], group="site"),
            "b": project("b", 50, flows["b"], group="site"),
            "c": project("c", 30, flows["c"], requires=["a"]),
        }
        # budget -> (selection, committed): c alone needs a; a+c costs exactly 90; at 140 all three would fit,
        # but a and b share a site, so a+c (worth 60/11 + 10) is kept and 50 stays unused.
        expected = {0: ([], 0), 30: ([], 0), 50: (["b"], 50), 89: (["b"], 50), 90: (["a", "c"], 90), 140: (["a", "c"], 90)}
        for order in permutations("abc"):
            for budget, (selection, committed) in expected.items():
                with self.subTest(order="".join(order), budget=budget):
                    result = capital_budget(config([rows[k] for k in order], budget))
                    self.assertEqual(result["selectedProjectIds"], selection)
                    self.assertEqual(result["committedCapitalMinor"], str(committed))
                    self.assertEqual(result["unusedCapitalMinor"], str(budget - committed))
                    self.assertEqual(exact(result["selectedNpvExactMinor"]),
                                     sum((hand_npv(flows[k]) for k in selection), Fraction(0)))
                    chosen = {p["id"]: p for p in result["projects"] if p["id"] in selection}
                    # Independent feasibility: within budget, one per exclusion group, dependencies present.
                    self.assertLessEqual(sum(int(p["capitalCommitmentMinor"]) for p in chosen.values()), budget)
                    groups = [p["exclusionGroup"] for p in chosen.values() if p["exclusionGroup"]]
                    self.assertEqual(len(groups), len(set(groups)))
                    for p in chosen.values():
                        self.assertLessEqual(set(p["requires"]), set(chosen))
                    for p in result["projects"]:
                        self.assertEqual(exact(p["npvExactMinor"]), hand_npv(flows[p["id"]]))
                        self.assertEqual(p["capitalCommitmentMinor"], rows[p["id"]]["capitalCommitmentMinor"])

    def test_profitable_add_on_is_not_selected_without_its_unprofitable_base(self):
        # addon: -10, +22 -> +10 alone; base: -100, +88 -> -20; the pair is worth -10.
        self.assertEqual((hand_npv([-10, 22]), hand_npv([-100, 88])), (Fraction(10), Fraction(-20)))
        rows = [project("addon", 10, [-10, 22], requires=["base"]), project("base", 100, [-100, 88])]
        for order in (rows, rows[::-1]):
            result = capital_budget(config(order, 200))
            self.assertEqual(result["selectedProjectIds"], [])
            self.assertEqual((result["committedCapitalMinor"], result["unusedCapitalMinor"]), ("0", "200"))
            self.assertEqual(exact(result["selectedNpvExactMinor"]), 0)

    def test_ranking_uses_exact_values_and_ties_go_to_the_earlier_id(self):
        # 115 and 116 cents a period after a 100-cent outlay are worth 50/11 and 60/11 cents; both display "5".
        low, high = project("a115", 100, [-100, 115]), project("b116", 100, [-100, 116])
        for order in ([low, high], [high, low]):
            result = capital_budget(config(order, 100))
            shown = {p["id"]: (p["npvMinor"], exact(p["npvExactMinor"])) for p in result["projects"]}
            self.assertEqual(shown, {"a115": ("5", Fraction(50, 11)), "b116": ("5", Fraction(60, 11))})
            self.assertEqual(result["selectedProjectIds"], ["b116"])
        # An exact tie: identical flows, one fits; the lexicographically earlier ID wins in either order.
        k, m = project("k", 100, [-100, 121]), project("m", 100, [-100, 121])
        for order in ([k, m], [m, k]):
            result = capital_budget(config(order, 100))
            self.assertEqual(result["selectedProjectIds"], ["k"])
            self.assertEqual(exact(result["selectedNpvExactMinor"]), Fraction(10))

    def test_known_limitation_1_0_0_result_shares_the_request_requires_list(self):
        # Known limitation of capital-budgeting-1.0.0 (#1246 finding 1), recorded, not accepted: the result
        # holds the caller's own requires list, so editing one edits the other. A 1.0.1 is an owner decision.
        request = config([project("addon", 10, [-10, 22], requires=["small"]), project("small", 5, [-5, 11]),
                          project("large", 50, [-50, 66])], 60)
        result = capital_budget(request)
        self.assertEqual(result["selectedProjectIds"], ["addon", "small"])
        self.assertIs(result["projects"][0]["requires"], request["projects"][0]["requires"])
        request["projects"][0]["requires"][:] = ["large"]
        self.assertEqual(result["projects"][0]["requires"], ["large"])
        self.assertEqual(result["selectedProjectIds"], ["addon", "small"])


if __name__ == "__main__":
    unittest.main()
