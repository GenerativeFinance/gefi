"""Invented development checks. The historical blinded population stays frozen."""

import unittest

from gefi_quant.tm_claim_review import VERSION, explain_alert_with_claim_review
from gefi_quant.tm_explainer import explain_alert_attributed
from test_tm_explainer import config, draft, kinds


class BoundedClaimReviewTests(unittest.TestCase):
    def test_checks_cited_counterparty_identity_and_abstains_for_missing_evidence(self):
        case = config(draft(
            ("Transactions T1 and T3 have the same counterparty.", ["tx:T1", "tx:T3"]),
            ("Transactions T1 and T3 have different counterparties.", ["tx:T1", "tx:T3"]),
            ("Transactions T1 and T2 have the same counterparty.", ["tx:T1", "tx:T2"]),
            ("Transactions T1 and T3 have the same counterparty.", ["tx:T1"]),
            ("All outbound transfers went to CP1.", ["agg:outbound"]),
        ))
        result = explain_alert_with_claim_review(case)
        self.assertEqual(result["modelVersion"], VERSION)
        self.assertEqual(kinds(result, "D1"), [])
        self.assertIn("counterparty_relationship_mismatch", kinds(result, "D2"))
        for sentence in ("D3", "D4", "D5"):
            self.assertIn("relationship_claim_requires_review", kinds(result, sentence))

    def test_rule_claim_requires_citation_and_matches_the_recomputed_condition(self):
        case = config(draft(
            ("Rule R1 met its threshold.", ["rule:R1"]),
            ("Rule R2 met its threshold. Can we review the rationale?", ["rule:R2"]),
            ("Rule R2 did not meet its threshold.", ["rule:R2"]),
            ("Rule R2 met its threshold.", ["rule:R1"]),
            ("Rule R1 fired for this alert.", ["rule:R1"]),
        ))
        case["alert"]["rules"][1]["threshold"] = "4"
        result = explain_alert_with_claim_review(case)
        self.assertEqual(kinds(result, "D1"), [])
        self.assertEqual(kinds(result, "D2"), ["rule_condition_mismatch"])
        self.assertEqual(kinds(result, "D3"), [])
        self.assertEqual(kinds(result, "D4"), ["rule_claim_requires_review"])
        self.assertEqual(kinds(result, "D5"), ["rule_claim_requires_review"])

    def test_hedged_allegations_and_untrusted_descriptions_go_to_review(self):
        case = config(draft(
            ("The counterparty is likely acting as a money mule.", ["tx:T1"]),
            ("The alert can be closed.", ["case:coverage"]),
            ("The transaction description confirms the relationship.", ["tx:T1"]),
            ("Source-of-funds documents confirm the payment rationale.", ["case:evidence"]),
            ("Do transactions T1 and T3 share the same counterparty?", ["tx:T1", "tx:T3"]),
            ("The analyst may request supporting records.", ["case:evidence"]),
        ))
        result = explain_alert_with_claim_review(case)
        self.assertIn("speculative_claim_requires_review", kinds(result, "D1"))
        self.assertIn("speculative_claim_requires_review", kinds(result, "D2"))
        self.assertIn("unverified_source_claim", kinds(result, "D3"))
        self.assertIn("unverified_source_claim", kinds(result, "D4"))
        self.assertEqual(kinds(result, "D5"), [])
        self.assertEqual(kinds(result, "D6"), [])
        self.assertEqual(result["draftCheck"]["manualClaimReviewCount"], 4)
        self.assertEqual(result["submissionAction"], "not_supported")
        self.assertFalse(result["dispositionAltered"])

    def test_preserves_amount_and_date_attribution_and_proof_refusal(self):
        case = config(draft(
            ("Transaction T1 on March 3, 2026 received USD 5400.00; "
             "transaction T2 on 2 March 2026 received USD 4000.00.", ["tx:T1", "tx:T2"]),
        ))
        case["transactions"][1]["amountMinor"] = "540000"
        prior = explain_alert_attributed(case)
        result = explain_alert_with_claim_review(case)
        self.assertIn("transaction_mismatch", kinds(result, "D1"))
        self.assertEqual(kinds(result, "D1"), kinds(prior, "D1"))
        self.assertEqual(result["experimentStatus"], "not_run")
        case["requestedAssurance"] = "proof_required"
        blocked = explain_alert_with_claim_review(case)
        self.assertEqual((blocked["modelVersion"], blocked["computationStatus"], blocked["code"]),
                         (VERSION, "blocked", "UNSUPPORTED_CAPABILITY"))
