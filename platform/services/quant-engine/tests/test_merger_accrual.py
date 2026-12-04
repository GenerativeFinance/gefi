from copy import deepcopy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.merger_accrual import merger_accrual_forecast
from merger_accrual_cases import reference_accrual
from merger_accrual_cases import reference_accrual_cases
from record_model_evidence import assert_subset
from reference_study import replay


class MergerAccrualTests(unittest.TestCase):
    def test_all_independent_accounting_references_and_posting_ties(self):
        for case in reference_accrual_cases()["cases"]:
            supplied=deepcopy(case["input"])
            actual=merger_accrual_forecast(supplied)
            self.assertEqual(supplied,case["input"])
            assert_subset(case["expected"],actual,0)

    def test_three_statement_hand_reference_and_retained_earnings(self):
        c=reference_accrual(); before=deepcopy(c)
        r=merger_accrual_forecast(c)
        self.assertEqual(c,before)
        self.assertEqual(r["computationStatus"],"computed_provisional")
        expected=[("481","681","290","742","202"),("472","661","260","743","203"),("454","642","220","746","206")]
        for i,(p,values) in enumerate(zip(r["periods"],expected)):
            bs=p["closingBalanceSheet"]
            self.assertEqual(tuple(bs[k] for k in ("cashMinor","otherAssetsMinor","debtMinor","equityMinor","retainedEarningsMinor")),values)
            self.assertEqual(bs["otherLiabilitiesMinor"],"130")
            self.assertEqual(bs["residualMinor"],"0")
            self.assertEqual(p["cashBridgeResidualMinor"],"0")
            if i: self.assertEqual(p["openingBalanceSheet"],r["periods"][i-1]["closingBalanceSheet"])
        # Closing fees were already reflected in the opening equity/cash;
        # retained earnings adds2/1/3, not reported NI-8/1/3 a second time.
        self.assertEqual([p["postCloseRetainedEarningsAdditionMinor"] for p in r["periods"]],["2","1","3"])

    def test_missing_accounts_or_policy_remain_unavailable(self):
        for mode in ("opening","policy","bridge","amount","period"):
            c=reference_accrual()
            if mode=="opening": c["openingLedger"]=None
            if mode=="policy": c["accrualPolicy"]=None
            if mode=="bridge": c["periodBridges"][0]["assetChanges"].pop()
            if mode=="amount": c["periodBridges"][0]["assetChanges"][0]["changeMinor"]=None
            if mode=="period": c["periodBridges"].pop()
            r=merger_accrual_forecast(c)
            self.assertEqual(r["computationStatus"],"unavailable_accrual_balance_sheets")
            self.assertEqual(r["periods"],[])

    def test_incorrect_bridge_is_reported_instead_of_balancing_plug(self):
        c=reference_accrual()
        c["periodBridges"][1]["assetChanges"][0]["changeMinor"]="15"
        r=merger_accrual_forecast(c)
        self.assertEqual(r["forecastBalanceSheetStatus"],"unavailable_unreconciled_accrual_bridge")
        self.assertEqual(len(r["periods"]),1)
        self.assertEqual(r["uncomputedPeriodCount"],2)
        self.assertEqual(r["detail"],{"periodIndex":1,"balanceSheetResidualMinor":"1","cashBridgeResidualMinor":"-1"})

    def test_financing_changes_and_asset_policy_do_not_infer_contracts(self):
        for mode,reason in [("new_draw","unavailable_new_borrowing_contract_required"),("existing_debt","unavailable_existing_debt_contract_required"),("amort","unavailable_acquired_asset_change_contract_required"),("goodwill","unavailable_goodwill_impairment_policy_required"),("contingent","unavailable_acquired_claim_settlement_contract_required")]:
            c=reference_accrual()
            if mode=="new_draw": c["forecast"]["acquisitionDebt"]["periods"][0]["actions"][0]["drawMinor"]="1"
            if mode=="existing_debt": c["periodBridges"][0]["existingDebtChanges"][0]["changeMinor"]="-1"
            if mode=="amort": c["periodBridges"][0]["assetChanges"][2]["changeMinor"]="-32"
            if mode=="goodwill": c["periodBridges"][0]["assetChanges"][3]["changeMinor"]="-1"
            if mode=="contingent": c["periodBridges"][0]["liabilityChanges"][2]["changeMinor"]="-1"
            self.assertEqual(merger_accrual_forecast(c)["forecastBalanceSheetStatus"],reason)

    def test_other_accrual_and_working_capital_are_explicit_and_both_reconcile(self):
        c=reference_accrual()
        # Of a cash-to-earnings difference14, receivables rise10 and a separate
        # prepaid expense rises4. Neither amount is computed as a plug.
        c["openingLedger"]["assets"][1]["amountMinor"]="390"
        c["openingLedger"]["assets"].append({"id":"prepaid","role":"other_accrual_asset","allocationItemId":None,"amountMinor":"10","sourceId":"synthetic-prepaid"})
        for p in c["periodBridges"]:
            p["assetChanges"][0]["changeMinor"]="10"
            p["assetChanges"].append({"id":"prepaid","changeMinor":"4","sourceId":"synthetic-prepaid"})
        r=merger_accrual_forecast(c)
        self.assertEqual(r["computationStatus"],"computed_provisional")
        self.assertEqual(r["periods"][-1]["closingAssetsMinor"]["prepaid"],"22")
        self.assertEqual(r["periods"][-1]["closingAssetsMinor"]["receivables"],"130")

    def test_negative_earnings_zero_changes_and_rounding_are_not_missing(self):
        c=reference_accrual()
        # Buyer NI falls10->0 while its cash stays fixed. Explicit accrued
        # liability +10 explains the difference; retained earnings can fall.
        for p,b in zip(c["forecast"]["periods"],c["periodBridges"]):
            p.update(buyerFullPeriodNetIncomeMinor="0",buyerPostCloseNetIncomeMinor="0")
            b["liabilityChanges"][0]["changeMinor"]="10"
        c["openingLedger"]["retainedEarningsMinor"]="-10"
        c["openingLedger"]["shareCapitalMinor"]="750"
        r=merger_accrual_forecast(c)
        self.assertEqual(r["computationStatus"],"computed_provisional")
        self.assertEqual([p["postCloseRetainedEarningsAdditionMinor"] for p in r["periods"]],["-8","-9","-7"])
        self.assertEqual(r["periods"][-1]["closingBalanceSheet"]["retainedEarningsMinor"],"-34")
        self.assertTrue(all(p["retainedEarningsPostingDifferenceExactMinor"]=={"numerator":"0","denominator":"1"} for p in r["periods"]))

    def test_invalid_duplicate_dates_money_and_opening_reconciliation(self):
        for mode in ("duplicate","date","money","unknown"):
            c=reference_accrual()
            if mode=="duplicate": c["openingLedger"]["assets"][1]["id"]="receivables"
            if mode=="date": c["periodBridges"][0]["endExclusive"]="2026-02-02"
            if mode=="money": c["periodBridges"][0]["assetChanges"][0]["changeMinor"]="01"
            if mode=="unknown": c["periodBridges"][0]["assetChanges"][0]["id"]="unmapped"
            before=deepcopy(c)
            with self.assertRaises(NumericalError): merger_accrual_forecast(c)
            self.assertEqual(c,before)
        c=reference_accrual();c["openingLedger"]["assets"][0]["amountMinor"]="101"
        self.assertEqual(merger_accrual_forecast(c)["forecastBalanceSheetStatus"],"unavailable_opening_asset_reconciliation")

    def test_funding_failure_keeps_forecast_evidence_and_no_fake_balance_sheet(self):
        c=reference_accrual();c["forecast"]["periods"][0]["buyerPostCloseOperatingCashMinor"]="-1000"
        r=merger_accrual_forecast(c)
        self.assertEqual(r["forecastBalanceSheetStatus"],"unavailable_forecast_or_funding")
        self.assertEqual(r["forecast"]["uncomputedPeriodCount"],2)
        self.assertEqual(r["periods"],[])

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('merger-accrual-2026-12-04')), 7)


if __name__=="__main__": unittest.main()
