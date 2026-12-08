"""Verify the registered GF-M62 quote-feasibility and currency ledgers."""

from copy import deepcopy
from fractions import Fraction
import json
import unittest

import fx_triangular_paper_replay as study


class FxTriangularPaperReplayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol = study.load_protocol()
        cls.retained = json.loads(study.RESULT.read_bytes())

    def forward(self, case):
        return self.retained["cases"][case]["cycles"][0]

    def test_all_registered_cases_reconcile_and_remain_synthetic(self):
        result = study.verify(self.protocol, self.retained)
        self.assertEqual(result["measured"], self.protocol["criteria"])
        self.assertEqual(result["empiricalStatus"], "not_run")
        for cycle in result["cases"]["consistent-round-trip"]["cycles"]:
            observed = cycle["observed"]
            self.assertEqual(study.exact(observed["finalAmount"]), 1000)
            self.assertEqual(study.exact(observed["netBps"]), 0)

    def test_age_boundary_removes_eligibility_without_changing_counterfactual_arithmetic(self):
        boundary = self.forward("exact-age-limit")
        stale = self.forward("stale-one-leg")
        self.assertEqual((boundary["observed"]["maxQuoteAgeMs"], stale["observed"]["maxQuoteAgeMs"]), (500, 501))
        self.assertEqual(boundary["observed"]["status"], "opportunity")
        self.assertEqual(stale["observed"]["status"], "rejected_stale_quote")
        self.assertTrue(stale["quoteFeasibility"]["diagnosticOnly"])
        self.assertEqual(stale["fullLedger"], boundary["fullLedger"])
        self.assertEqual([x["eligible"] for x in stale["observed"]["latencySensitivity"]], [True, False, False, False])

    def test_widened_spread_and_zero_size_have_separate_reasons(self):
        spread, capacity = self.forward("wide-spread"), self.forward("zero-ask-size")
        self.assertEqual(study.exact(spread["observed"]["netBps"]), -144)
        self.assertEqual(spread["quoteFeasibility"]["reasons"], ["net_margin_below_or_at_threshold"])
        self.assertEqual(study.exact(capacity["observed"]["netBps"]), 240)
        self.assertEqual(capacity["quoteFeasibility"]["reasons"], ["zero_displayed_capacity"])
        self.assertEqual(study.exact(capacity["observed"]["executedStartNotional"]), 0)

    def test_prefee_ask_size_fees_and_partial_residuals_reconcile_by_currency(self):
        size, partial = self.forward("ask-size-cap"), self.forward("partial-residuals")
        full = size["fullLedger"]
        self.assertEqual(study.exact(size["quoteFeasibility"]["requestedButUnallocatedStartCurrency"]), 625)
        first = full["legs"][0]
        self.assertEqual([study.exact(first[key]) for key in ("debit", "grossOutput", "feeInOutputCurrency", "netCredit")],
                         [375, 300, 3, 297])
        self.assertEqual({ccy: study.exact(row["feesPaid"]) for ccy, row in full["walletByCurrency"].items()},
                         {"EUR": 3, "GBP": Fraction("0.594"), "USD": Fraction("0.3792096")})
        all_legs, stopped = partial["partialLedgers"]
        self.assertEqual(study.exact(all_legs["returnedStartCurrency"]), Fraction("113.64911712"))
        self.assertEqual({ccy: study.exact(amount) for ccy, amount in all_legs["residualInventory"].items()},
                         {"USD": 75, "EUR": Fraction("118.8"), "GBP": Fraction("23.7006")})
        self.assertEqual(study.exact(all_legs["walletByCurrency"]["USD"]["closingBalance"]), Fraction("188.64911712"))
        self.assertEqual(study.exact(stopped["returnedStartCurrency"]), 0)
        self.assertEqual(study.exact(stopped["residualInventory"]["GBP"]), Fraction("237.006"))

    def test_missing_pair_refuses_both_cycle_and_direct_inverse(self):
        missing = self.retained["cases"]["unsupported-inverse"]
        self.assertEqual(missing["publicError"]["code"], "NO_SUPPORTED_CYCLE")
        self.assertEqual(missing["inverseError"], {"code": "UNSUPPORTED_CONVERSION", "field": "GBP->EUR"})
        self.assertNotIn("cycles", missing)

    def test_quote_state_fee_and_residual_tampering_are_rejected(self):
        for mutate in (
            lambda r: r["cases"]["stale-one-leg"]["cycles"][0]["observed"].update(status="opportunity"),
            lambda r: r["cases"]["ask-size-cap"]["cycles"][0]["fullLedger"]["legs"][0].update(feeCurrency="USD"),
            lambda r: r["cases"]["partial-residuals"]["cycles"][0]["partialLedgers"][0]["residualInventory"].pop("EUR"),
        ):
            altered = deepcopy(self.retained)
            mutate(altered)
            with self.assertRaises(ValueError):
                study.verify(self.protocol, altered)
