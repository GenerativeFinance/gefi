from copy import deepcopy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.project_finance_joint_stress import project_finance_joint_stress
from test_m42_project_finance_sensitivity import BASE, f


def joint_example():
    return {"base": deepcopy(BASE), "seed": 154, "draws": 64, "requestedAssurance": "none", "scenarios": [
        {"id": "stress", "weightPpm": 250_000, "constructionCapexMultiplierPpm": 1_200_000,
         "operatingRevenueMultiplierPpm": 750_000, "operationDelayPeriods": 1},
        {"id": "base", "weightPpm": 750_000, "constructionCapexMultiplierPpm": 1_000_000,
         "operatingRevenueMultiplierPpm": 1_000_000, "operationDelayPeriods": 0},
    ]}


class JointStressTests(unittest.TestCase):
    def test_independent_two_atom_loan_reconciliation_and_joint_covariance(self):
        result = project_finance_joint_stress(joint_example())
        base, stress = result["scenarios"]
        self.assertEqual(base["sponsorDistributionsMinor"], "40")
        self.assertEqual(base["minimumOperationDscr"], f(3, 2))
        # Construction: draw 80 + equity 30 - capex 120 = -10 cash. The 10 reserve gap adds to the
        # 10 cash deficit. One delayed year: no operating receipts, service unpaid 40, reserve gap 20.
        self.assertEqual(stress["totalFundingShortfallMinor"], "80")
        self.assertEqual(stress["debtTailMinor"], "80")
        self.assertEqual(stress["periodsComputed"], 2)
        self.assertEqual(stress["computationStatus"], "blocked_default_terms_required")
        self.assertEqual(stress["operatingDriversDroppedBeyondHorizon"], 1)
        self.assertTrue(all(row["cashResidualsZero"] for row in (base, stress)))
        self.assertEqual(result["incidence"]["blockedPath"]["exactConditionalWeightPpm"], 250_000)
        self.assertEqual(result["incidence"]["observedFundingShortfall"]["exactConditionalWeightPpm"], 250_000)
        self.assertEqual(result["weightedCovariance"], {
            "capexRevenuePpmSquared": f(-9_375_000_000), "capexDelayPpmPeriods": f(37_500),
            "revenueDelayPpmPeriods": f(-46_875),
        })

    def test_draws_reproduce_under_explicit_seed_and_reordered_scenarios(self):
        config = joint_example()
        before = deepcopy(config)
        first = project_finance_joint_stress(config)
        self.assertEqual(config, before)
        second = project_finance_joint_stress({**config, "scenarios": list(reversed(config["scenarios"]))})
        self.assertEqual(first["scenarios"], second["scenarios"])
        self.assertEqual(sum(row["drawCount"] for row in first["scenarios"]), 64)
        blocked = first["incidence"]["blockedPath"]
        self.assertEqual(blocked["sampleCount"], first["scenarios"][1]["drawCount"])
        self.assertGreater(blocked["sampleCount"], 0)

    def test_exact_incidence_keeps_risk_even_if_a_rare_atom_was_never_sampled(self):
        config = joint_example()
        config.update(seed=0, draws=1)
        config["scenarios"][0]["weightPpm"] = 1
        config["scenarios"][1]["weightPpm"] = 999_999
        outcome = project_finance_joint_stress(config)
        self.assertEqual(outcome["incidence"]["blockedPath"], {
            "exactConditionalWeightPpm": 1, "sampleCount": 0, "sampleFraction": f(0),
        })

    def test_invalid_weight_and_duplicate_atoms_and_proof_refusal(self):
        for change, error in (({"weightPpm": 249_999}, "JOINT_WEIGHT_TOTAL"), ({"id": "base"}, "DUPLICATE_ID")):
            config = joint_example()
            config["scenarios"][0].update(change)
            with self.subTest(error=error), self.assertRaisesRegex(NumericalError, error):
                project_finance_joint_stress(config)
        result = project_finance_joint_stress({**joint_example(), "requestedAssurance": "proof_required"})
        self.assertEqual((result["computationStatus"], result["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))


if __name__ == "__main__":
    unittest.main()
