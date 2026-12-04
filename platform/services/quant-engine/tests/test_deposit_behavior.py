import copy, json, math
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.deposit_behavior import deposit_behavior
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("deposit-behavior-fixtures.json").read_text())["cases"]
PANEL = CASES[0]["input"]


class DepositBehaviorTests(unittest.TestCase):
    def test_fixture_case(self):
        self.assertEqual(len(CASES), 1)
        assert_subset(CASES[0]["expected"], deposit_behavior(PANEL), 0)

    def test_beta_standard_error_independent(self):
        beta = deposit_behavior(PANEL)["segments"][0]["pricingBeta"]
        # residuals 500, 0, -500; Sxx = 5e7/3; s^2 = 5e5/(3-2)
        self.assertAlmostEqual(beta["betaStandardError"], math.sqrt(500000 / (50000000 / 3)), places=12)

    def test_no_future_leakage(self):
        base = deposit_behavior(PANEL)
        c = copy.deepcopy(PANEL)
        # more post-cutoff information must not change any estimate
        c["rateObservations"].append({"segment": "retail", "date": "2027-03-01", "depositRatePpm": 1, "policyRatePpm": 1})
        c["accounts"][4]["exit"] = {"date": "2027-01-02", "kind": "customer_closure"}
        c["accounts"].append({"id": "late", "segment": "retail", "openDate": "2027-01-05", "exit": None, "snapshots": []})
        moved = deposit_behavior(c)
        self.assertEqual(base["segments"], moved["segments"])
        self.assertEqual(moved["excludedAfterCutoff"], {"rateObservations": 2, "accountEvents": 2, "balanceSnapshots": 1, "accountsOpenedAfterCutoff": 1})

    def test_migration_is_not_a_withdrawal_and_surge_keeps_denominator(self):
        seg = deposit_behavior(PANEL)["segments"][0]
        steps = seg["retention"]["steps"]
        self.assertEqual([s["day"] for s in steps], [100, 200])  # migration at day 140 is censored, not an event
        self.assertEqual(seg["balances"]["denominatorAccounts"], seg["accounts"]["inCohort"])
        self.assertNotEqual(seg["balances"]["allBalancesMinor"]["growth"], seg["balances"]["excludingSurgeMinor"]["growth"])

    def test_invalid_inputs_and_proof_required(self):
        for mutate in (
            lambda c: c.update(balanceReferenceDate="2027-01-01"),
            lambda c: c["accounts"][0].update(segment="corporate"),
            lambda c: c["accounts"][0]["exit"].update(kind="moved"),
            lambda c: c["accounts"][2]["snapshots"][0].update(surgeMinor="5000"),
            lambda c: c["rateObservations"].append(copy.deepcopy(c["rateObservations"][0])),
            lambda c: c.update(retentionHorizonsDays=[180, 90]),
        ):
            c = copy.deepcopy(PANEL)
            mutate(c)
            with self.assertRaises(NumericalError):
                deposit_behavior(c)
        c = copy.deepcopy(PANEL)
        c["requestedAssurance"] = "proof_required"
        self.assertEqual(deposit_behavior(c)["code"], "UNSUPPORTED_CAPABILITY")

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('deposit-behavior-2026-12-04')), 7)
