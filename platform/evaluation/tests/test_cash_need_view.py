import json
import unittest
from hashlib import sha256

from cash_need_view import PLAN, STORED, build, changed, encode, pinned


def outcome(report, case_id):
    return json.loads(next(case for case in report["cases"] if case["id"] == case_id)["outcome"]["json"])


class CashNeedViewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = build()

    def test_the_stored_file_is_a_fresh_replay(self):
        self.assertEqual(STORED.read_text(), encode(self.report))

    def test_each_record_matches_its_digest(self):
        for record in [*self.report["cases"], self.report["invoice"]]:
            for part in ("input", "outcome"):
                self.assertEqual(record[part]["sha256"], sha256(record[part]["json"].encode()).hexdigest())

    def test_a_digest_that_is_not_the_running_code_is_refused(self):
        producers = json.loads(PLAN.read_text())["producers"]
        self.assertEqual(len(producers), 2)
        for producer in producers:
            self.assertEqual(pinned(producer)["sha256"], producer["sha256"])
            with self.assertRaisesRegex(ValueError, "Update sourceRevision and sha256"):
                pinned({**producer, "sha256": "0" * 64})
        with self.assertRaisesRegex(ValueError, "not a producer"):
            pinned({**producers[0], "path": "services/quant-engine/gefi_quant/cash.py"})

    def test_a_change_cannot_add_an_input(self):
        with self.assertRaisesRegex(ValueError, "Unknown input"):
            changed({"bridgeMinor": "0"}, [[["bridgeMinorr"], "1"]])

    def test_hand_worked_company_values(self):
        # #1550: 125,000 book less 40,000 restricted is 85,000 spendable. Payroll of 120,000 first leaves -35,000,
        # which is 45,000 under the 10,000 minimum; the receipt then closes the day at 85,000.
        first = outcome(self.report, "payroll-first")["result"]
        self.assertEqual((first["openingSpendableMinor"], first["closingMinor"]), ("8500000", "8500000"))
        self.assertEqual(first["need"], {"minimumMinor": "4500000", "maximumMinor": "4500000", "minimumDate": "2027-02-15", "maximumDate": "2027-02-15"})
        self.assertEqual(outcome(self.report, "receipt-first")["result"]["need"]["maximumMinor"], "0")
        unknown = outcome(self.report, "order-not-known")["result"]
        self.assertEqual((unknown["need"]["minimumMinor"], unknown["need"]["maximumMinor"], unknown["need"]["minimumDate"], unknown["orderKnown"]),
                         ("0", "4500000", None, False))
        self.assertEqual(outcome(self.report, "funding-one-cent-short")["result"]["uncoveredAfterBridge"], {"minimumMinor": "1", "maximumMinor": "1"})
        self.assertEqual(outcome(self.report, "funding-covers-need")["result"]["uncoveredAfterBridge"], {"minimumMinor": "0", "maximumMinor": "0"})

    def test_hand_worked_group_values(self):
        late = outcome(self.report, "group-transfer-arrives-late")["result"]
        self.assertEqual(late["breaches"], [{"entityId": "sub-eu", "currency": "EUR", "minimumMinor": "6000000", "maximumMinor": "6000000",
                                             "minimumDate": "2027-02-08", "maximumDate": "2027-02-08"}])
        self.assertEqual((late["status"], late["groupPositive"]), ("entity_breach", True))
        rows = {row["date"]: row for row in late["cutoffs"]}
        # USD 633,000 less the EUR 150,000 payment at 1.08 is USD 471,000.
        self.assertEqual((rows["2027-02-05"]["groupMinor"], rows["2027-02-08"]["groupMinor"], rows["2027-02-08"]["inTransitMinor"]), ("63300000", "47100000", "10800000"))
        for row in late["cutoffs"]:
            lines = [int(entity["translatedMinor"]) for entity in row["entities"]] + [int(row["inTransitMinor"]), int(row["roundingMinor"])]
            self.assertEqual(sum(lines), int(row["groupMinor"]), row["date"])
        same_day = outcome(self.report, "group-transfer-on-payment-day")["result"]["breaches"][0]
        self.assertEqual((same_day["minimumMinor"], same_day["maximumMinor"], same_day["minimumDate"]), ("0", "6000000", None))
        self.assertEqual(outcome(self.report, "group-transfer-arrives-early")["result"]["status"], "within_floors")
        self.assertEqual(outcome(self.report, "group-rate-missing"), {"status": "refused", "code": "RATE_MISSING", "field": "GBP@2027-02-06"})

    def test_the_invoice_accounts_for_its_face_amount_at_every_date(self):
        record = json.loads(self.report["invoice"]["outcome"]["json"])
        views = {view["cutoff"]: view for view in record["views"]}
        self.assertEqual(list(views), ["2027-01-15", "2027-01-25", "2027-02-02", "2027-02-05", "2027-02-10"])
        for view in views.values():
            parts = [view["cashReceivedMinor"], view["writtenOffMinor"], view["unresolvedMinor"], *(row["amountMinor"] for row in view["expected"])]
            self.assertEqual(sum(map(int, parts)), 10000, view["cutoff"])
        self.assertEqual((views["2027-01-15"]["expected"][0]["revision"], views["2027-01-25"]["expected"][0]["revision"]), (1, 2))
        self.assertEqual(views["2027-02-02"]["cashReceivedMinor"], "0")
        self.assertEqual((views["2027-02-05"]["cashReceivedMinor"], views["2027-02-05"]["expected"][0]["amountMinor"], views["2027-02-05"]["unresolvedMinor"]),
                         ("1500", "2500", "6000"))
        self.assertEqual((views["2027-02-10"]["writtenOffMinor"], views["2027-02-10"]["cashReceivedMinor"], views["2027-02-10"]["unresolvedMinor"]),
                         ("2500", "1500", "3500"))
        self.assertEqual([row["status"] for row in record["paymentStatus"]], ["awaiting_approval", "approved", "settled"])
        self.assertEqual(record["accuracy"], {"status": "unassessed", "reason": "no_forecast_before_outcome", "forecastCutoffs": []})


if __name__ == "__main__":
    unittest.main()
