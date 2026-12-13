"""Verify registered convertible stresses, limits and unresolved features."""

from copy import deepcopy
import json
import unittest

import convertible_paper_stress as stress


class ConvertiblePaperStressTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol = stress.load_protocol()
        cls.retained = json.loads(stress.RESULT.read_bytes())

    def test_registered_result_reproduces_with_unchanged_source(self):
        actual = stress.verify(self.protocol, self.retained)
        self.assertEqual(actual["measured"], self.protocol["criteria"])
        self.assertEqual(actual["empiricalStatus"], "not_run")

    def test_debt_and_deep_conversion_limits_use_actual_share_units(self):
        debt, conversion = (self.retained["limits"][key] for key in ("straightDebt", "deepConversion"))
        self.assertAlmostEqual(debt["observed"]["value"], debt["closedFormValue"], places=10)
        self.assertAlmostEqual(debt["observed"]["deltaSharesPerBond"], 0.0, places=10)
        self.assertAlmostEqual(conversion["observed"]["value"], 10_000, places=8)
        self.assertAlmostEqual(conversion["observed"]["deltaSharesPerBond"], 2, places=8)
        self.assertAlmostEqual(conversion["observed"]["normalizedHedgeDiagnostic"], 1, places=8)

    def test_finite_differences_match_independent_smooth_reference(self):
        smooth = self.retained["smoothAndShocks"]
        for key, expected in smooth["referenceHedge"].items():
            self.assertAlmostEqual(smooth["observedHedge"][key], expected, places=7)
        self.assertAlmostEqual(smooth["observedHedge"]["treeDelta"], 1.24593580, places=7)
        self.assertAlmostEqual(smooth["observedHedge"]["finiteDifferenceDelta"], 1.22449254, places=7)

    def test_credit_and_equity_shocks_and_funded_ledger_are_separate(self):
        shocks = self.retained["smoothAndShocks"]["shocks"]
        credit, equity, joint = (shocks[key] for key in ("credit-shock", "equity-jump", "financed-joint-stress"))
        self.assertEqual(credit["conversionExposureBeforeHedge"], 0)
        self.assertLess(credit["observed"]["decomposition"]["credit"], 0)
        self.assertGreater(equity["conversionExposureBeforeHedge"], 0)
        self.assertEqual(equity["observed"]["decomposition"]["credit"], 0)
        self.assertLess(joint["bondFinancing"], 0)
        self.assertLess(joint["stockBorrow"], 0)
        components = sum(joint["observed"]["decomposition"].values())
        self.assertAlmostEqual(joint["netPaperPnl"], components + joint["bondFinancing"] + joint["stockBorrow"], places=10)
        self.assertAlmostEqual(joint["netPaperPnl"], 1.31688584, places=7)

    def test_call_kink_coupon_jump_and_unsupported_contracts_stay_explicit(self):
        call = self.retained["boundaries"]["hardCall"]
        self.assertAlmostEqual(call["leftSlope"], 0, places=8)
        self.assertAlmostEqual(call["rightSlope"], 2, places=8)
        self.assertIsNone(call["throughBarrierHedge"])
        coupon = self.retained["boundaries"]["coupon"]
        self.assertAlmostEqual(coupon["markDropAtCoupon"], 4.99499398, places=7)
        self.assertLess(coupon["cashAdjustedGap"], 0.01)
        self.assertIsNone(coupon["throughEventGamma"])
        for row in self.retained["unsupportedTerms"]:
            self.assertEqual(row["status"], "unresolved_unsupported_term")
            self.assertTrue(row["schemaRefused"])
            self.assertIsNone(row["value"])
            self.assertIsNone(row["hedgeSharesPerBond"])
            self.assertIsNone(row["netPaperPnl"])

    def test_substituted_barrier_financing_and_unsupported_values_are_rejected(self):
        for alter in (
            lambda r: r["boundaries"]["hardCall"].update(throughBarrierHedge=1),
            lambda r: r["smoothAndShocks"]["shocks"]["financed-joint-stress"].update(bondFinancing=0),
            lambda r: r["unsupportedTerms"][0].update(value=100),
        ):
            altered = deepcopy(self.retained)
            alter(altered)
            with self.assertRaises(ValueError):
                stress.verify(self.protocol, altered)
