"""Collected exact retained-result parity checks; no training or simulation."""
from fractions import Fraction
import json
import unittest

import execution_comparison_parity as parity


class ExecutionComparisonParityTests(unittest.TestCase):
    def test_retained_comparison_has_common_cost_policy_and_exact_incomplete_order_bridges(self):
        before = {path: (parity.ROOT / path).read_bytes() for path, _ in parity.SOURCES.values()}
        result = parity.audit()
        self.assertEqual(result["status"], "passed")
        self.assertEqual(result["checked"], 47)
        self.assertTrue(all(row["passed"] for row in result["checks"]))
        self.assertEqual(result["empiricalStatus"], "not_run")
        self.assertEqual(result["admission"], "not_admitted")
        fixture = json.loads(parity.FIXTURE.read_bytes())
        for policy, filled, residual, cost in [("learned", 7, 3, Fraction(346641, 125)),
                                               ("twap", 7, 3, Fraction(346641, 125)),
                                               ("arrival", 2, 8, Fraction(652601, 125))]:
            row = fixture["expected"][policy]
            self.assertEqual((row["filledShares"], row["unfilledShares"]), (filled, residual))
            self.assertEqual(Fraction(int(row["penalizedCostBps"]["numerator"]),
                                      int(row["penalizedCostBps"]["denominator"])), cost)
        for path, data in before.items():
            self.assertEqual((parity.ROOT / path).read_bytes(), data)
