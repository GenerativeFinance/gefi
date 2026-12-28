"""#1236: GF-M41 capital-budgeting-1.0.0 rules that only the digest pin protected.

Each fault in ci/financial-faults/gfm41-capital-budgeting.json that failed nothing but the pinned
SHA-256 has a behavioural test here. So has the feasible-subset count, which only stored study
replays noticed. Expected values follow from the inputs by hand; the producer
is unchanged.
"""

from datetime import date, timedelta
import unittest

from gefi_quant.capital_budgeting import capital_budget
from gefi_quant.cash import NumericalError

START = date(2026, 1, 1)


def project(identity, flows, requires=()):
    return {
        "id": identity, "capitalCommitmentMinor": "0", "requires": list(requires), "exclusionGroup": None,
        "cashFlows": [{"date": (START + timedelta(days=30 * i)).isoformat(), "amountMinor": str(c)}
                      for i, c in enumerate(flows)],
    }


def budget(projects):
    return capital_budget({
        "currency": "USD", "minorDigits": 2, "valuationDate": START.isoformat(), "periodDays": 30,
        "discountRatePpmPerPeriod": 0, "cashFlowBasis": "nominal_after_tax",
        "paybackConvention": "first_nonnegative_observation_after_investment",
        "capitalBudgetMinor": "0", "projects": projects,
    })


class CapitalBudgetingEscapedFaults(unittest.TestCase):
    def refused(self, code, projects):
        with self.assertRaises(NumericalError) as caught:
            budget(projects)
        self.assertEqual(caught.exception.code, code)

    def test_payback_is_reached_when_the_cumulative_amount_is_exactly_zero(self):
        # Cumulative: -100, 0, 50. Zero is nonnegative, so payback is period 1 and not period 2.
        result = budget([project("a", [-100, 100, 50])])
        self.assertEqual(result["projects"][0]["payback"], {"status": "observed", "periodIndex": 1})

    def test_a_project_cannot_require_itself(self):
        self.refused("PROJECT_DEPENDENCY", [project("a", [1], requires=["a"])])

    def test_a_dependency_is_listed_once(self):
        self.assertEqual(budget([project("a", [1], ["b"]), project("b", [1])])["selectedProjectIds"], ["a", "b"])
        self.refused("PROJECT_DEPENDENCY", [project("a", [1], ["b", "b"]), project("b", [1])])

    def test_project_ids_are_unique(self):
        self.refused("PROJECT_ID", [project("a", [1]), project("a", [2])])

    def test_a_project_has_at_most_thirteen_cash_flows(self):
        self.assertEqual(budget([project("a", [1] * 13)])["projects"][0]["npvMinor"], "13")
        self.refused("CASH_FLOW_LIMIT", [project("a", [1] * 14)])

    def test_at_most_sixteen_projects_are_searched(self):
        self.refused("PROJECT_LIMIT", [project(f"p{i:02}", [1]) for i in range(17)])

    def test_the_empty_selection_counts_as_feasible(self):
        # Two free, independent projects: {}, {a}, {b} and {a, b}. If a requires b, {a} drops out.
        self.assertEqual(budget([project("a", [1]), project("b", [1])])["feasibleSubsetsEvaluated"], 4)
        self.assertEqual(budget([project("a", [1], ["b"]), project("b", [1])])["feasibleSubsetsEvaluated"], 3)


if __name__ == "__main__":
    unittest.main()
