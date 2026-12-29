from fractions import Fraction
import json
import unittest
from hashlib import sha256

from fund_reconciliation_view import GROUPS, PLAN, STORED, build, encode, pinned, text_rate


def exact(numerator, denominator=1):
    return {"numerator": str(numerator), "denominator": str(denominator)}


class FundReconciliationViewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = build()
        cls.plan = json.loads(PLAN.read_text())

    def result(self, group, case_id=None):
        record = self.report[group] if case_id is None else next(case for case in self.report[group] if case["id"] == case_id)
        return json.loads(record["outcome"]["json"])

    def test_the_stored_file_is_a_fresh_replay(self):
        self.assertEqual(STORED.read_text(), encode(self.report))

    def test_each_record_matches_its_digest(self):
        records = [case for group in GROUPS for case in self.report[group]] + [self.report["facility"], self.report["producerContrast"]]
        self.assertEqual(len(records), 21)
        for case in records:
            for part in ("input", "outcome"):
                self.assertEqual(case[part]["sha256"], sha256(case[part]["json"].encode()).hexdigest())

    def test_a_digest_that_is_not_the_running_code_is_refused(self):
        self.assertEqual(self.report["producers"][0]["path"], "services/quant-engine/gefi_quant/fund_reconciliation.py")
        for producer in self.plan["producers"]:
            self.assertEqual(pinned(producer), producer)
            with self.assertRaisesRegex(ValueError, "Update sourceRevision and sha256"):
                pinned({**producer, "sha256": "0" * 64})

    def test_no_rate_is_stored_from_a_float(self):
        with self.assertRaisesRegex(ValueError, "must be text or null"):
            text_rate(0.1)
        records = [case for group in GROUPS for case in self.report[group]] + [self.report["facility"], self.report["producerContrast"]]
        for case in records:
            for part in ("input", "outcome"):
                json.loads(case[part]["json"], parse_float=self.fail)

    def test_value_after_a_payout(self):
        # 100,000 marked, then 20,000 paid from those assets: 80,000 left, and (20,000 + 80,000) / 100,000 = 1.
        good = self.result("value", "payout-explained")["result"]
        self.assertEqual((good["status"], good["expectedResidualMinor"], good["tvpi"]), ("explained", "80000", exact(1)))
        bad = self.result("value", "payout-unexplained")["result"]
        self.assertEqual((bad["status"], bad["unexplainedMinor"], bad["tvpi"]), ("blocked_unexplained_residual", "20000", None))
        # The existing producer accepts the unchanged 100,000: (20,000 + 100,000) / 100,000 = 6/5.
        self.assertEqual(self.result("producerContrast")["result"], {"netTvpi": exact(6, 5), "netMarkFreshness": "fresh"})

    def test_same_day_order(self):
        # Split first: 200 then move 10 -> 190/10. Transfer first: 90/10 then doubled -> 180/20.
        self.assertEqual(self.result("order", "split-first")["result"]["holdings"], {"a": "190", "b": "10"})
        self.assertEqual(self.result("order", "transfer-first")["result"]["holdings"], {"a": "180", "b": "20"})
        self.assertEqual(self.result("order", "renamed-and-relisted")["result"]["holdings"], {"a": "190", "b": "10"})
        unknown = self.result("order", "order-unknown")["result"]
        self.assertEqual((unknown["status"], unknown["holdings"], [row["id"] for row in unknown["withheld"]]), ("withheld", {}, ["a", "b"]))

    def test_conversion(self):
        # 100,000 / 10 = 10,000 shares; 100,007 / 10 leaves 7.
        self.assertEqual([self.result("conversion", case)["result"]["issuedShares"] for case in ("two-halves", "two-wholes", "repeated-request")], ["10000", "0", "10000"])
        self.assertEqual(self.result("conversion", "two-wholes")["result"]["requests"][0]["status"], "refused_exceeds_entitlement")
        self.assertEqual([row["delivery"] for row in self.result("conversion", "repeated-request")["result"]["requests"]], ["first", "repeated", "first", "repeated"])
        agreed, silent = (self.result("conversion", case)["result"] for case in ("fraction-agreed", "fraction-not-agreed"))
        self.assertEqual((agreed["cashInLieuMinor"], agreed["unresolvedFractionMinor"]), ("7", "0"))
        self.assertEqual((silent["cashInLieuMinor"], silent["unresolvedFractionMinor"]), ("0", "7"))

    def test_installments_and_exact_payouts(self):
        tiers = self.result("installments", "preferred-then-common")["result"]
        self.assertEqual([row["changeMinor"] for row in tiers["installments"]],
                         [{"com": "0", "pref": "60"}, {"com": "30", "pref": "40"}, {"com": "0", "pref": "0"}, {"com": "20", "pref": "0"}])
        self.assertEqual((tiers["status"], tiers["cumulativePayoutMinor"]), ("reconciled", {"com": "50", "pref": "100"}))
        # Weights 6:6:2. At 10: 30/7, 30/7, 10/7 -> 4, 4, 2. At 11: 33/7, 33/7, 11/7 -> 5, 5, 1.
        fall = self.result("installments", "rounding-fall")["result"]
        last = fall["installments"][1]
        self.assertEqual((fall["status"], last["status"], last["changeMinor"], last["fallingClasses"]),
                         ("withheld", "withheld_rounding_policy", {"a": "1", "b": "1", "c": "-1"}, ["c"]))
        self.assertEqual([row["payoutExactMinor"] for row in fall["waterfallAtCumulative"][1]["classes"]], [exact(33, 7), exact(33, 7), exact(11, 7)])
        # In every recorded installment, displayed payout less exact payout is the residual the check reports.
        for case in self.report["installments"]:
            result = json.loads(case["outcome"]["json"])["result"]
            for row, payouts in zip(result["installments"], result["waterfallAtCumulative"], strict=True):
                self.assertEqual(row["cumulativeProceedsMinor"], payouts["cumulativeProceedsMinor"])
                for item in payouts["classes"]:
                    residual = row["roundingResidual"][item["classId"]]
                    exact_payout = Fraction(int(item["payoutExactMinor"]["numerator"]), int(item["payoutExactMinor"]["denominator"]))
                    self.assertEqual(int(item["payoutMinor"]) - exact_payout, Fraction(int(residual["numerator"]), int(residual["denominator"])))

    def test_gross_to_net_and_rates(self):
        self.assertEqual(self.result("bridge", "adds-up")["result"]["netMinor"], "900")
        self.assertEqual(self.result("bridge", "does-not-add-up"), {"status": "refused", "code": "PERSPECTIVE_BRIDGE", "field": "-100"})
        good = self.result("rates", "rate-agrees")["result"]
        self.assertEqual((good["status"], good["cashGainMinor"], good["annualRate"]), ("verified", "10000", "0.1"))
        # At 9% the later flow is worth 110000/1.09 = 100917.43, so 917.43 is left over.
        bad = self.result("rates", "rate-disagrees")["result"]
        self.assertEqual((bad["status"], bad["annualRate"], bad["residualMinor"][:6]), ("failed_residual", None, "917.43"))
        for case, reason in (("two-possible-rates", "nonconventional_cashflows_require_all_root_method"), ("rate-missing", "rate_not_exported")):
            out = self.result("rates", case)["result"]
            self.assertEqual((out["status"], out["reason"], out["annualRate"]), ("unavailable", reason, None))
        facility = self.result("facility")["result"]
        self.assertEqual((facility["gainChangeMinor"], facility["ratesComparable"]), ("-2000", True))
        self.assertGreater(Fraction(facility["withFacility"]["annualRate"]), Fraction(45, 100))
        self.assertEqual(facility["withoutFacility"]["annualRate"], "0.1")


if __name__ == "__main__":
    unittest.main()
