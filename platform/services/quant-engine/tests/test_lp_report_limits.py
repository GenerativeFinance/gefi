"""GF-M78 valuation replacements, missing results and gaps between investors and the fund, worked out by hand."""
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.lp_report_facts import lp_report_facts


def series(basis, flows=(("call", "1000", "0"), ("back", "0", "200")), left="900"):
    return {"basis": basis, "residualValueMinor": left, "markDate": "2025-09-30", "flows": [
        {"id": name, "date": day, "contributionMinor": paid, "distributionMinor": received, "currency": "USD"}
        for (name, paid, received), day in zip(flows, ("2025-01-01", "2025-07-01"))]}


def investor(name="lp-a", paid=1000, received=200, left=900):
    return {"id": name, "paidInMinor": str(paid), "distributedMinor": str(received), "residualValueMinor": str(left)}


def request(investors=None, scope="fund", old=(None, None), **performance):
    return {"requestedAssurance": "none", "reportingPeriod": {"start": "2025-01-01", "end": "2025-12-31"},
            "investorScope": scope, "ratioPlaces": 4, "investors": [investor()] if investors is None else investors,
            "markSnapshot": {"id": "m2", "supersededId": old[0], "supersededNetResidualValueMinor": old[1]},
            "performance": {"currency": "USD", "minorDigits": 2, "asOfDate": "2025-12-31", "maxMarkAgeDays": 92,
                            "stalePolicy": "block", "markPolicy": "carry_mark_to_asof_with_age",
                            "gross": series("portfolio_before_fund_fees_expenses_carry"),
                            "net": series("investor_after_all_fees_expenses_carry"), **performance}}


def by_id(result):
    return {f["id"]: f for f in result["groundingPayload"]["facts"]}


class LpReportLimitTests(unittest.TestCase):
    def refused(self, code, body):
        with self.assertRaises(NumericalError) as raised:
            lp_report_facts(body)
        self.assertEqual(raised.exception.code, code)

    def test_replaced_valuation_needs_both_terms_and_another_name(self):
        self.assertEqual(lp_report_facts(request(old=("m1", "850")))["markCorrectionMinor"], "50")
        for old in (("m1", None), (None, "850"), ("m2", "850")):
            with self.subTest(old):
                self.refused("MARK_CORRECTION_TERMS", request(old=old))

    def test_investor_list(self):
        self.refused("INVESTOR_LIMIT", request([investor(f"lp{i}", 1, 1, 1) for i in range(1001)]))
        self.assertEqual(lp_report_facts(request([investor(f"lp{i}", 1, 1, 1) for i in range(1000)]))["allocationResidualsMinor"],
                         {"paidIn": "0", "distributed": "800", "residualValue": "100"})
        self.refused("DUPLICATE_INVESTOR", request([investor("fund")]))

    def test_opposite_gaps_do_not_cancel(self):
        # One unit too much paid in and one too little received: 2 units, which is 0.02.
        r = lp_report_facts(request([investor(paid=1001, received=199)]))
        self.assertEqual((r["reconciliationStatus"], by_id(r)["reconciliation-residual-m2"]["value"]), ("failed", "0.02"))

    def test_investor_who_has_paid_nothing(self):
        f = by_id(lp_report_facts(request([investor(), investor("lp-new", 0, 0, 0)], scope="lp-new")))
        for name in ("dpi", "rvpi", "tvpi"):
            self.assertEqual((f[f"{name}-lp-new-net-m2"]["value"], f[f"{name}-lp-new-net-m2"]["missingReason"]), (None, "zero_paid_in"))

    def test_missing_return_says_why(self):
        # Money only goes out and nothing is left, so no annual return exists.
        lost = series("investor_after_all_fees_expenses_carry", (("call", "1000", "0"),), "0")
        f = by_id(lp_report_facts(request([investor(received=0, left=0)], net=lost)))["irr-fund-net-m2"]
        self.assertEqual((f["value"], f["missingReason"]), (None, "irr_undefined"))

    def test_old_valuation_is_shown_as_critical(self):
        # 30 September to 31 December is 92 days.
        self.assertNotIn("mark-age-net-m2", by_id(lp_report_facts(request())))
        f = by_id(lp_report_facts(request(maxMarkAgeDays=91, stalePolicy="allow_with_warning")))
        for name in ("gross", "net"):
            fact = f[f"mark-age-{name}-m2"]
            self.assertEqual((fact["value"], fact["unit"], fact["severity"]), ("92", "days", "critical"))


if __name__ == "__main__":
    unittest.main()
