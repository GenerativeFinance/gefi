from copy import deepcopy
import hashlib
import json
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.purchase_journals import purchase_accounting_journals
from purchase_journal_cases import reference_journal, reference_journal_cases, bind_documents
from record_model_evidence import assert_subset
from reference_study import replay


class PurchaseJournalTests(unittest.TestCase):
    def test_independent_journal_references_and_input_immutability(self):
        for c in reference_journal_cases()["cases"]:
            supplied=deepcopy(c["input"])
            r=purchase_accounting_journals(supplied)
            assert_subset(c["expected"],r,0)
            self.assertEqual(supplied,c["input"])

    def test_each_entry_balances_and_full_book_charges_are_not_expensed_twice(self):
        r=purchase_accounting_journals(reference_journal())
        entries=[r["openingAdjustmentJournal"],*r["closingExpenseJournals"],*r["incrementalAmortizationJournals"]]
        for e in entries:
            debit=sum(int(x["debitMinor"]) for x in e["lines"])
            credit=sum(int(x["creditMinor"]) for x in e["lines"])
            self.assertEqual(debit,credit)
            self.assertEqual(str(debit),e["debitTotalMinor"])
            self.assertEqual(e["residualMinor"],"0")
        self.assertEqual([e["debitTotalMinor"] for e in r["incrementalAmortizationJournals"]],["13","14","13"])
        self.assertEqual(r["reviewStatus"],"requires_authorized_accounting_review")
        self.assertIn("not_professional_approval",r["evidenceStatus"])

    def test_tampered_content_context_duplicates_and_limits(self):
        for mode in ("content","digest","duplicate","unknown","length","bytes"):
            c=reference_journal()
            if mode=="content":c["evidence"][0]["content"]+=" tampered"
            if mode=="digest":c["evidence"][0]["contentSha256"]="x"*64
            if mode=="duplicate":c["evidence"].append(deepcopy(c["evidence"][0]))
            if mode=="unknown":c["evidence"][0]["subjectId"]="unmapped"
            if mode=="length":c["evidence"]=[deepcopy(c["evidence"][0]) for _ in range(305)]
            if mode=="bytes":c["evidence"][0]["content"]="a"*65537
            before=deepcopy(c)
            with self.assertRaises(NumericalError):purchase_accounting_journals(c)
            self.assertEqual(c,before)

    def test_valuation_and_policy_date_contexts_are_not_implicitly_approved(self):
        for mode,status in (("fair_future","blocked_evidence_valuation_date_context"),("book_stale","blocked_evidence_valuation_date_context"),("policy_future","blocked_policy_date_context")):
            c=reference_journal()
            if mode=="fair_future":next(x for x in c["evidence"] if x["kind"]=="fair_value")["asOfDate"]="2026-01-02"
            if mode=="book_stale":next(x for x in c["evidence"] if x["kind"]=="carrying_values")["asOfDate"]="2025-12-31"
            if mode=="policy_future":c["policy"]["effectiveDate"]="2026-01-02"
            r=purchase_accounting_journals(c)
            self.assertEqual(r["computationStatus"],status)
            self.assertIsNone(r["openingAdjustmentJournal"])

    def test_missing_book_values_policy_and_financing_fees_remain_unavailable(self):
        for mode,status in (("book","blocked_purchase_or_book_review"),("evidence","blocked_missing_accounting_evidence"),("fees","blocked_financing_fee_input_required")):
            c=reference_journal()
            if mode=="book":c["stepup"]["bookAssets"][0]["bookValueMinor"]=None
            if mode=="evidence":c["evidence"]=None
            if mode=="fees":c["policy"]["financingFeesMinor"]=None
            self.assertEqual(purchase_accounting_journals(c)["computationStatus"],status)
        c=reference_journal();c["policy"]["basis"]="inferred_gaap_or_ifrs"
        with self.assertRaises(NumericalError):purchase_accounting_journals(c)

    def test_zero_incremental_charges_and_short_horizons_preserve_meaning(self):
        c=reference_journal()
        c["stepup"]["bookAssets"][0]["bookValueMinor"]="100"
        c["stepup"]["bookEquityMinor"]="80"
        c["stepup"]["allocation"]["horizonMonths"]=2
        bind_documents(c)
        r=purchase_accounting_journals(c)
        self.assertEqual(len(r["incrementalAmortizationJournals"]),2)
        self.assertTrue(all(e["lines"]==[] and e["incrementalChargeMinor"]=="0" for e in r["incrementalAmortizationJournals"]))
        # A two-report horizon does not claim the technology asset is exhausted.
        self.assertEqual(r["purchaseAccountingStepup"]["purchaseAllocation"]["assets"][0]["schedule"][-1]["closingBookMinor"],"33")

    def test_fee_money_and_extended_ownership_require_defined_contracts(self):
        for value in ("-1","01",0,True):
            c=reference_journal();c["policy"]["financingFeesMinor"]=value
            with self.assertRaises(NumericalError):purchase_accounting_journals(c)
        c=reference_journal();c["stepup"]["allocation"]["noncontrollingFairValueMinor"]="1"
        self.assertEqual(purchase_accounting_journals(c)["computationStatus"],"blocked_extended_ownership_policy_required")

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('purchase-journals-2026-12-04')), 8)


if __name__=="__main__":unittest.main()
