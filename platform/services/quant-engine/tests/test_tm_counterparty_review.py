"""GF-M11 claim review 1.1.0: counterparty claims about named transactions (#124).

Invented development sentences. The historical blinded populations are not used or rescored here.
"""
import copy
import itertools
import unittest

from gefi_quant.tm_claim_review import explain_alert_with_claim_review
from gefi_quant.tm_counterparty_review import VERSION, explain_alert_with_counterparty_review
from test_tm_explainer import config, draft, kinds, tx

MISMATCH, REVIEW = "counterparty_mismatch", "counterparty_claim_requires_review"


def case(*sentences, **options):
    """T1 +4000 from CP1, T2 +4000 with no recorded party, T3 -4000 to CP1, T4 withheld, T5 +50 from CP2."""
    c = config(draft(*sentences), **options)
    c["transactions"].append(tx("T5", "2026-03-05", "5000", cp="CP2"))
    return c


def review(*sentences, **options):
    return explain_alert_with_counterparty_review(case(*sentences, **options))


class CounterpartyReviewTests(unittest.TestCase):
    def outcome(self, text, citations, expected, **options):
        with self.subTest(text=text):
            self.assertEqual(kinds(review((text, citations), **options), "D1"), expected)

    def test_reproduced_false_acceptances_are_now_refused(self):
        sentences = [("Transaction T1 of USD 4000.00 was received from CP2.", ["tx:T1"]),
                     ("Transaction T3 was sent to counterparty ACME-XYZ.", ["tx:T3"]),
                     ("Transaction T2 was received from counterparty CP1.", ["tx:T2"])]
        before = explain_alert_with_claim_review(case(*sentences))
        self.assertEqual((before["draftCheck"]["status"], sum(before["draftCheck"]["findingsByKind"].values())),
                         ("accepted", 0))
        after = explain_alert_with_counterparty_review(case(*sentences))
        self.assertEqual([kinds(after, f"D{i}") for i in (1, 2, 3)], [[MISMATCH], [MISMATCH], [REVIEW]])
        check = after["draftCheck"]
        self.assertEqual((check["status"], check["rejectedSentences"], check["manualClaimReviewCount"]), ("rejected", 3, 3))
        self.assertEqual({k: v for k, v in check["findingsByKind"].items() if v}, {MISMATCH: 2, REVIEW: 1})

    def test_quoted_described_and_beneficiary_names_are_checked(self):
        # The recorded party of T1 is CP1.
        for text in ['Transaction T1 was sent to "Zeta9".', "Transaction T1 came from \u201cZeta Holdings\u201d.",
                     "T1 was paid by (Zeta9).", 'The counterparty of T1 was "Zeta9".', '"Zeta9" sent T1.',
                     "Transaction T1 came from the shell company Zeta9.", "T1 came from shell company Zeta9.",
                     "T1 was paid by an offshore entity called Zeta9.",
                     "The counterparty of T1 was the shell company Zeta9.",
                     "T1 was received from CP1 on behalf of Zeta9.",
                     "T1 was executed on behalf of the holding company Zeta9."]:
            self.outcome(text, ["tx:T1"], [MISMATCH])
        for text in ['Transaction T1 was received from "CP1".', "T1 came from the shell company CP1.", '"CP1" sent T1.',
                     "The counterparty of T1 was the shell company CP1.", "T1 was received on behalf of CP1."]:
            self.outcome(text, ["tx:T1"], [])

    def test_an_identifier_in_another_letter_case_is_never_accepted(self):
        self.outcome("T1 was with cp2.", ["tx:T1"], [MISMATCH])
        self.outcome("cp2 sent T1.", ["tx:T1"], [MISMATCH])
        self.outcome("T1 is linked to CP1, then cp2.", ["tx:T1"], [MISMATCH])
        self.outcome("T1 is linked to CP1, then Cp2.", ["tx:T1"], [MISMATCH])
        self.outcome("T1 was received from cp1.", ["tx:T1"], [REVIEW])
        self.outcome("T1 was received from Cp1.", ["tx:T1"], [REVIEW])
        # Two recorded parties that differ only in case are two parties.
        c = case(("T1 was received from cp1.", ["tx:T1"]))
        c["transactions"][-1]["counterpartyId"] = "cp1"
        self.assertEqual(kinds(explain_alert_with_counterparty_review(c), "D1"), [MISMATCH])
        # A letters-only identifier is an ordinary word outside a party position.
        for text, expected in [("T1 was received from smith.", [REVIEW]), ("T1 was received from SMITH.", []),
                               ("The smith trade is not relevant; T1 is inbound.", [])]:
            c = case((text, ["tx:T1"]))
            c["transactions"][0]["counterpartyId"] = "SMITH"
            with self.subTest(text=text):
                self.assertEqual(kinds(explain_alert_with_counterparty_review(c), "D1"), expected)

    def test_descriptions_without_a_name_stay_accepted(self):
        for text in ["Transaction T1 was transferred to the monitored account in USD.",
                     "T1 was received by a SEPA transfer.", "T1 was received by the account after KYC review.",
                     "T1 was received from the customer in March.", "T1 was executed on behalf of the customer.",
                     "T1 was received (USD 4000.00) by the monitored account under Rule R1."]:
            self.outcome(text, ["tx:T1"], [])

    def test_the_declared_gaps_are_still_gaps(self):
        # Wrong parties this version does not see. The declaration lists them; this test fails when one is closed.
        for text in ["T1 came from zeta holdings.", "Zeta sent T1.", "T1 came via Zeta9.", "T1 was received for Zeta9.",
                     "T1 came from the account of Zeta9.", "T1 came from CP1 and Zeta9.", "T1 came from CP1 (Zeta9).",
                     "T1 came from CP1 Holdings.", "T1 came from CP1.Holdings.", "T1 is Zeta9's payment.",
                     "Counterparty: Zeta9, for T1."]:
            self.outcome(text, ["tx:T1"], [])

    def test_correct_claims_stay_accepted(self):
        for text, citations in [
                ("Transaction T1 of USD 4000.00 was received from CP1.", ["tx:T1"]),
                ("Transaction T1 was received from CP1.", ["tx:T1"]),
                ("T1 was received from CP1 and T5 was received from CP2.", ["tx:T1", "tx:T5"]),
                ("Transactions T1 and T3 involved counterparty CP1.", ["tx:T1", "tx:T3"]),
                ("CP1 sent T1 and CP2 sent T5.", ["tx:T1", "tx:T5"]),
                ("The counterparty of transaction T5 is CP2.", ["tx:T5"]),
                ("Funds were received from CP1.", ["tx:T1"]),
                ("Was transaction T1 received from CP2?", ["tx:T1"])]:
            self.outcome(text, citations, [])

    def test_swapped_and_ambiguous_parties_are_never_accepted(self):
        cited = ["tx:T1", "tx:T5"]
        self.outcome("T1 was received from CP2 and T5 was received from CP1.", cited, [REVIEW])
        self.outcome("CP2 sent T1 and CP1 sent T5.", cited, [REVIEW])
        self.outcome("T1 was received from CP2 and T5 was credited.", cited, [REVIEW])
        self.outcome("Transactions T1 and T5 were received from CP1.", cited, [REVIEW])
        self.outcome("Funds were received from CP1.", cited, [REVIEW])
        self.outcome("Transaction T1 was not received from CP1.", ["tx:T1"], [REVIEW])
        self.outcome("Transaction T1 is inbound; it came from CP2.", ["tx:T1"], [MISMATCH])

    def test_uncited_withheld_or_non_transaction_evidence_goes_to_review(self):
        self.outcome("Transfers were received from CP1.", ["agg:inbound"], [REVIEW])
        self.assertIn(REVIEW, kinds(review(("Transaction T4 was received from CP1.", ["case:admission"])), "D1"))
        self.assertIn(REVIEW, kinds(review(("Transaction T5 was received from CP2.", ["tx:T1"])), "D1"))

    def test_masked_party_is_reviewed_and_never_echoed(self):
        result = review(("Transaction T5 was received from CP2.", ["tx:T5"]), sensitive=["CP2"])
        self.assertEqual(kinds(result, "D1"), ["sensitive_data_exposure", REVIEW])
        self.assertNotIn("CP2", str(result["draftCheck"]))

    def test_ordinary_words_dates_and_identifiers_are_not_parties(self):
        for text, citations in [
                ("Transaction T1 was transferred to the monitored account.", ["tx:T1"]),
                ("Funds transferred in T1 were received by the account.", ["tx:T1"]),
                ("Transaction T1 received USD 4000.00 on 2026-03-02.", ["tx:T1"]),
                ("Transaction T1 is dated 2026-03-02, from the alert period.", ["tx:T1"]),
                ("Rule R2 counts 3 transactions from the alert period.", ["rule:R2"]),
                ("Transaction T1 was received; the counterparty relationship needs review.", ["tx:T1"])]:
            self.assertNotIn(MISMATCH, kinds(review((text, citations)), "D1"), text)
            self.assertNotIn(REVIEW, kinds(review((text, citations)), "D1"), text)

    def test_generated_explanation_and_questions_pass_the_new_check(self):
        for options in ({}, {"sensitive": ["CP2"]}):
            c = case(**options)
            c["draft"] = None
            c["alert"]["rules"][1]["transactionIds"].append("T5")
            built = explain_alert_with_counterparty_review(c)
            rows = built["explanation"] + built["missingInformation"]
            c["draft"] = draft(*[(row["text"], row["citations"]) for row in rows])
            check = explain_alert_with_counterparty_review(c)["draftCheck"]
            self.assertEqual({k for k in check["findingsByKind"] if k in (MISMATCH, REVIEW)}, set())

    def test_every_phrasing_accepts_only_the_recorded_party(self):
        recorded = {"T1": "CP1", "T5": "CP2"}
        templates = ["Transaction {t} was received from {p}.", "{t} came from {p}.", "{p} sent {t}.",
                     "A deposit, {t}, was paid by {p}.", "The counterparty for {t} was {p}.",
                     "Inbound transfer {t} from counterparty {p}.", "Counterparty {p} remitted {t}."]
        for template, transaction, party in itertools.product(templates, recorded, ["CP1", "CP2", "CP9", "Acme-Ltd"]):
            text = template.format(t=transaction, p=party)
            with self.subTest(text=text):
                found = kinds(review((text, [f"tx:{transaction}"])), "D1")
                self.assertEqual(found, [] if recorded[transaction] == party else [MISMATCH])

    def test_1_0_0_findings_are_kept_and_input_is_unchanged(self):
        c = case(("Transactions T1 and T3 have different counterparties.", ["tx:T1", "tx:T3"]),
                 ("Rule R1 fired for this alert.", ["rule:R1"]),
                 ("Transaction T1 was received from CP2 as USD 1.00.", ["tx:T1"]))
        original = copy.deepcopy(c)
        old, new = explain_alert_with_claim_review(c), explain_alert_with_counterparty_review(c)
        self.assertEqual(c, original)
        for a, b in zip(old["draftCheck"]["sentences"], new["draftCheck"]["sentences"], strict=True):
            self.assertEqual(b["findings"][:len(a["findings"])], a["findings"])
        self.assertEqual({k: v for k, v in old.items() if k not in ("modelVersion", "draftCheck")},
                         {k: v for k, v in new.items() if k not in ("modelVersion", "draftCheck")})

    def test_no_draft_and_blocked_proof(self):
        c = case()
        c["draft"] = None
        self.assertIsNone(explain_alert_with_counterparty_review(c)["draftCheck"])
        c["requestedAssurance"] = "proof_required"
        r = explain_alert_with_counterparty_review(c)
        self.assertEqual((r["modelVersion"], r["code"]), (VERSION, "UNSUPPORTED_CAPABILITY"))


if __name__ == "__main__":
    unittest.main()
