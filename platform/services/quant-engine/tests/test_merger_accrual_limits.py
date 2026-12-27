"""GF-M21 merger balance sheets: every opening amount and change is checked (#1236)."""

import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.merger_accrual import merger_accrual_forecast
from merger_accrual_cases import reference_accrual

SOURCE = "synthetic-accounting-reference-1"


def account(name, role, value, item=None):
    return {"id": name, "role": role, "allocationItemId": item, "amountMinor": str(value), "sourceId": SOURCE}


def find(rows, name):
    return next(row for row in rows if row["id"] == name)


def opening(**amounts):
    """The reference with other opening amounts for the named accounts."""
    c = reference_accrual()
    ledger = c["openingLedger"]
    for name, value in amounts.items():
        find(ledger["assets"] + ledger["liabilities"] + ledger["debts"], name)["amountMinor"] = str(value)
    return c


def changes(**amounts):
    """The reference with other changes in the first period for the named accounts."""
    c = reference_accrual()
    bridge = c["periodBridges"][0]
    for name, value in amounts.items():
        find(bridge["assetChanges"] + bridge["liabilityChanges"], name)["changeMinor"] = str(value)
    return c


def assumed_payable():
    """The reference with the target's liability of 20 as a payable instead of debt."""
    c = reference_accrual()
    c["forecast"]["transaction"]["debtLiabilityIds"] = []
    ledger = c["openingLedger"]
    ledger["liabilities"].append(account("assumed", "assumed_liability", 20, "debt"))
    ledger["debts"].remove(find(ledger["debts"], "assumed_debt"))
    for bridge in c["periodBridges"]:
        bridge["existingDebtChanges"].remove(find(bridge["existingDebtChanges"], "assumed_debt"))
        bridge["liabilityChanges"].append({"id": "assumed", "changeMinor": "0", "sourceId": SOURCE})
    return c


class MergerAccrualLimits(unittest.TestCase):
    def reason(self, c, expected):
        found = merger_accrual_forecast(c)
        self.assertEqual((found["forecastBalanceSheetStatus"], found["periods"]), (expected, []))

    def refused(self, c, code=None):
        with self.assertRaises(NumericalError) as caught:
            merger_accrual_forecast(c)
        if code:
            self.assertEqual(caught.exception.code, code)

    def test_opening_amounts_that_still_add_up(self):
        # In each case another account hides the difference in the total.
        self.refused(opening(receivables=-1, buyer_fixed_assets=501))
        self.reason(opening(technology=99, buyer_fixed_assets=401), "unavailable_acquired_asset_opening")
        self.reason(opening(goodwill=99, buyer_fixed_assets=401), "unavailable_goodwill_opening")
        self.reason(opening(deferred_tax=9, payables=101), "unavailable_acquired_liability_opening")
        self.reason(opening(contingent=19, payables=101), "unavailable_acquired_liability_opening")

    def test_opening_totals(self):
        self.reason(opening(payables=101), "unavailable_opening_liability_reconciliation")
        self.reason(opening(acquisition_loan=99), "unavailable_facility_opening_reconciliation")
        self.reason(opening(buyer_debt=199), "unavailable_static_debt_opening")
        self.reason(opening(assumed_debt=19), "unavailable_static_debt_opening")
        c = reference_accrual()
        c["openingLedger"]["shareCapitalMinor"] = "541"
        self.reason(c, "unavailable_opening_equity_reconciliation")

    def test_acquired_assets(self):
        c = reference_accrual()
        technology = find(c["openingLedger"]["assets"], "technology")
        technology["role"] = "acquired_nonamortizing_asset"
        self.reason(c, "unavailable_acquired_asset_classification")
        technology.update(role="other_buyer_asset", allocationItemId=None)
        self.reason(c, "unavailable_acquired_asset_perimeter")
        c = opening(buyer_fixed_assets=300)
        c["openingLedger"]["assets"].append(account("copy", "acquired_amortizing_asset", 100, "technology"))
        self.reason(c, "unavailable_acquired_asset_perimeter")
        c = reference_accrual()
        find(c["openingLedger"]["assets"], "receivables")["allocationItemId"] = "technology"
        self.refused(c, "ACCRUAL_UNEXPECTED_ALLOCATION_ID")

    def test_an_assumed_payable(self):
        # The amounts of the reference with 20 moved from debt to other liabilities.
        found = merger_accrual_forecast(assumed_payable())
        sheets = [p["closingBalanceSheet"] for p in found["periods"]]
        self.assertEqual([s["debtMinor"] for s in sheets], ["270", "240", "200"])
        self.assertEqual([s["otherLiabilitiesMinor"] for s in sheets], ["150"] * 3)
        self.assertEqual([s["cashMinor"] for s in sheets], ["481", "472", "454"])
        c = assumed_payable()
        liabilities = c["openingLedger"]["liabilities"]
        find(liabilities, "assumed")["amountMinor"] = "19"
        find(liabilities, "payables")["amountMinor"] = "101"
        self.reason(c, "unavailable_assumed_liability_perimeter")
        c = assumed_payable()
        find(c["openingLedger"]["liabilities"], "assumed").update(role="working_capital_liability", allocationItemId=None)
        self.reason(c, "unavailable_assumed_liability_perimeter")
        c = assumed_payable()
        find(c["periodBridges"][0]["liabilityChanges"], "assumed")["changeMinor"] = "-1"
        self.reason(c, "unavailable_acquired_claim_settlement_contract_required")
        c = reference_accrual()
        find(c["openingLedger"]["liabilities"], "payables")["allocationItemId"] = "debt"
        self.refused(c, "ACCRUAL_UNEXPECTED_ALLOCATION_ID")

    def test_names(self):
        c = reference_accrual()
        find(c["openingLedger"]["liabilities"], "payables")["id"] = "receivables"
        self.refused(c, "ACCRUAL_DUPLICATE_ACCOUNT")
        c = reference_accrual()
        find(c["openingLedger"]["debts"], "buyer_debt")["id"] = "receivables"
        self.refused(c, "ACCRUAL_DEBT_ACCOUNT")
        c = reference_accrual()
        c["periodBridges"][0]["assetChanges"][1]["id"] = "receivables"
        self.refused(c, "ACCRUAL_BRIDGE_ACCOUNT_ID")

    def test_loans(self):
        c = reference_accrual()
        find(c["openingLedger"]["debts"], "buyer_debt")["facilityId"] = "loan"
        self.refused(c, "ACCRUAL_STATIC_DEBT_FACILITY")
        c = reference_accrual()
        c["openingLedger"]["debts"].pop()
        self.reason(c, "unavailable_facility_perimeter")

    def test_period_dates(self):
        c = reference_accrual()
        c["periodBridges"][0]["startDate"] = "2026-01-02"
        self.refused(c, "ACCRUAL_PERIOD_CONTEXT")

    def test_no_account_becomes_negative(self):
        # The total changes are those of the reference: 14 for assets, 0 for liabilities.
        self.reason(changes(receivables=-101, buyer_fixed_assets=115), "unavailable_negative_account_balance_policy")
        self.reason(changes(payables=-101, receivables=-87), "unavailable_negative_account_balance_policy")
        found = merger_accrual_forecast(changes(receivables=-100, buyer_fixed_assets=114))
        self.assertEqual(found["periods"][0]["closingAssetsMinor"]["receivables"], "0")

    def test_working_capital_and_other_accruals_are_counted_apart(self):
        c = reference_accrual()
        find(c["openingLedger"]["assets"], "buyer_fixed_assets")["amountMinor"] = "390"
        c["openingLedger"]["assets"].append(account("prepaid", "other_accrual_asset", 10))
        for bridge in c["periodBridges"]:
            find(bridge["assetChanges"], "receivables")["changeMinor"] = "11"
            bridge["assetChanges"].append({"id": "prepaid", "changeMinor": "3", "sourceId": SOURCE})
        found = merger_accrual_forecast(c)["periods"][0]
        self.assertEqual((found["workingCapitalAssetChangeMinor"], found["otherAccrualAssetChangeMinor"]), ("11", "3"))

    def test_a_charge_on_the_day_after_a_period(self):
        # The first period ends before 31 January, so the charge of 33 on that day is in the second.
        # First: income 10+4+2-1 = 15, cash 12+8+2-1-30 = -9, so assets change by 15-30+9 = -6.
        # Second: income 16-27-1 = -12, cash -9, assets -33 = 34 of receivables less charges of 33+34.
        c = reference_accrual()
        f = c["forecast"]
        f["transaction"]["periodEndExclusive"] = "2026-01-31"
        for rows in (f["periods"], f["acquisitionDebt"]["periods"], c["periodBridges"]):
            rows[0]["endExclusive"] = rows[1]["startDate"] = "2026-01-31"
        for period, bridge, book, receivables, technology in zip(f["periods"], c["periodBridges"], (0, 40), (-6, 34), (0, -67)):
            period["targetBookAmortizationIncludedMinor"] = str(book)
            find(bridge["assetChanges"], "receivables")["changeMinor"] = str(receivables)
            find(bridge["assetChanges"], "technology")["changeMinor"] = str(technology)
        found = merger_accrual_forecast(c)
        self.assertEqual(found["computationStatus"], "computed_provisional")
        self.assertEqual([p["postCloseRetainedEarningsAdditionMinor"] for p in found["periods"]], ["15", "-12", "3"])


if __name__ == "__main__":
    unittest.main()
