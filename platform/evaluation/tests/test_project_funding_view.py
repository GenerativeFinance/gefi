import json
import unittest
from fractions import Fraction
from hashlib import sha256

from project_funding_view import PLAN, PLATFORM, STORED, build, encode, pinned, put


def outcome(report, case_id):
    return json.loads(next(case for case in report["cases"] if case["id"] == case_id)["outcome"]["json"])


def month_ends(ladder):
    last = {}
    for step in ladder["eventReconciliation"]:
        last[step["date"][:7]] = step["closingMinor"]
    return list(last.values())


class ProjectFundingViewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = build()

    def test_the_stored_file_is_a_fresh_replay(self):
        self.assertEqual(STORED.read_text(), encode(self.report))

    def test_each_record_matches_its_digest(self):
        for case in self.report["cases"]:
            for part in ("input", "outcome"):
                self.assertEqual(case[part]["sha256"], sha256(case[part]["json"].encode()).hexdigest())

    def test_a_digest_that_is_not_the_running_code_is_refused(self):
        producers = json.loads(PLAN.read_text())["producers"]
        # Every module the three producers import from gefi_quant is pinned, including the shared arithmetic.
        self.assertEqual(sorted(producer["path"].rsplit("/", 1)[1] for producer in producers),
                         ["cash.py", "dated_returns.py", "debt.py", "discounting.py", "project_draw_availability.py", "project_finance.py", "project_funding_gap.py"])
        for producer in producers:
            self.assertEqual(pinned(producer), producer)
            self.assertEqual(sha256((PLATFORM / producer["path"]).read_bytes()).hexdigest(), producer["sha256"])
            with self.assertRaisesRegex(ValueError, "Update sourceRevision and sha256"):
                pinned({**producer, "sha256": "0" * 64})

    def test_the_plan_can_only_change_inputs_that_exist(self):
        model = {"a": {"b": "1"}, "rows": [{"c": "2"}]}
        put(model, ["a", "b"], "3")
        put(model, ["rows", 1], {"c": "4"})
        self.assertEqual(model, {"a": {"b": "3"}, "rows": [{"c": "2"}, {"c": "4"}]})
        for path in (["a", "missing"], ["rows", 3], ["missing"]):
            with self.assertRaisesRegex(ValueError, "Unknown input"):
                put(model, path, "x")

    def test_a_passing_ratio_beside_unpaid_debt(self):
        # Worked by hand in services/quant-engine/tests/test_project_finance_payment_gap.py:
        # 125,000 of cash / 100,000 due = 1.25x. The 35,000 fee is paid first, leaving 90,000 for 100,000 of principal.
        result = outcome(self.report, "payment-gap")["result"]
        row = result["periods"][0]
        loan = row["debt"]["facilities"][0]
        self.assertEqual(result["computationStatus"], "computed")
        self.assertEqual(Fraction(int(row["dscr"]["numerator"]), int(row["dscr"]["denominator"])), Fraction(5, 4))
        self.assertEqual(row["covenantStatus"], "compliant_with_declared_definitions")
        self.assertEqual((loan["feesPaidMinor"], loan["mandatoryPrincipalPaidMinor"], loan["mandatoryPrincipalDueMinor"]), ("3500000", "9000000", "10000000"))
        self.assertEqual((row["debt"]["unpaidMandatoryMinor"], row["sponsorDistributionMinor"], row["cashTrap"]), ("1000000", "0", True))
        self.assertEqual(row["endExclusive"], "2028-01-01")
        self.assertEqual(loan["segments"][0]["effectiveRatePpm"], 0)

    def test_a_second_year_is_not_calculated(self):
        result = outcome(self.report, "payment-two-periods")["result"]
        self.assertEqual(result["computationStatus"], "blocked_default_terms_required")
        self.assertEqual(len(result["periods"]), 1)
        self.assertEqual(result["periods"][0]["debt"]["unpaidMandatoryMinor"], "1000000")

    def test_one_cent_edges_for_debt_and_reserve(self):
        for cash, unpaid, reserve, distribution in ((999999, 1, 0, 0), (1000000, 0, 0, 0), (1499999, 0, 499999, 0), (1500000, 0, 500000, 0), (1500001, 0, 500000, 1)):
            row = outcome(self.report, f"payment-reserve-{cash}")["result"]["periods"][0]
            self.assertEqual((int(row["debt"]["unpaidMandatoryMinor"]), int(row["closingReserveMinor"]), int(row["reserveShortfallMinor"]), int(row["sponsorDistributionMinor"])),
                             (unpaid, reserve, 500000 - reserve, distribution), cash)

    def test_what_each_loan_can_lend(self):
        # 800,000 x 70% - 60,000 reserve = 500,000 borrowing base; less 400,000 drawn leaves 100,000 of the 200,000 asked for.
        row = outcome(self.report, "draw-200000")["result"]["facilities"][0]
        self.assertEqual((row["nominalUndrawnMinor"], row["collateral"]["netBorrowingBaseMinor"], row["drawablePrincipalMinor"], row["requestedDrawShortfallMinor"]),
                         ("20000000", "50000000", "10000000", "10000000"))
        for case_id, shortfall, net in (("draw-100000-00", "0", "9975000"), ("draw-100000-01", "1", None)):
            row = outcome(self.report, case_id)["result"]["facilities"][0]
            self.assertEqual((row["requestedDrawShortfallMinor"], row["netCashIfRequestSettlesMinor"]), (shortfall, net))
        repaid = outcome(self.report, "draw-repaid-loan")["result"]["facilities"][0]
        self.assertEqual((repaid["nominalUndrawnMinor"], repaid["drawablePrincipalMinor"], repaid["drawBlockers"]), ("20000000", "0", []))
        for case_id, blocker in (("draw-conditions-missing", "draw_conditions_unconfirmed"), ("draw-certificate-expired", "collateral_certificate_not_current"),
                                 ("draw-after-term", "outside_draw_term")):
            row = outcome(self.report, case_id)["result"]["facilities"][0]
            self.assertEqual((row["drawBlockers"], row["drawablePrincipalMinor"]), ([blocker], "0"))
        for case in self.report["cases"]:
            result = json.loads(case["outcome"]["json"]).get("result")
            if case["kind"] == "draw" and result:
                self.assertEqual([result["settledCashMinor"]] + [row["settledCashMinor"] for row in result["facilities"]], ["0", "0"])

    def test_collateral_used_twice_is_refused(self):
        self.assertEqual(outcome(self.report, "draw-pool-twice"), {"status": "refused", "code": "DUPLICATE_COLLATERAL_POOL", "field": "receivables-west"})
        self.assertEqual(outcome(self.report, "draw-certificate-twice"), {"status": "refused", "code": "DUPLICATE_COLLATERAL_CERTIFICATE", "field": "certificate-july"})

    def test_an_open_gap_is_not_added_up(self):
        result = outcome(self.report, "gap-open")["result"]
        self.assertEqual(month_ends(result["base"]), ["-6000000"] * 3)
        self.assertEqual(result["base"]["minimumTimelyContributionMinor"], "6000000")
        self.assertIsNone(result["hypotheticalScenarios"]["cash-60000-00"]["firstReserveBreach"])
        self.assertEqual(result["hypotheticalScenarios"]["cash-59999-99"]["firstReserveBreach"],
                         {"date": "2027-04-30", "order": 2, "eventId": "pay-april", "shortfallMinor": "1"})

    def test_a_deepening_gap_needs_its_peak(self):
        result = outcome(self.report, "gap-deepening")["result"]
        tests = result["hypotheticalScenarios"]
        self.assertEqual(month_ends(result["base"]), ["-6000000", "-11000000", "-15000000"])
        self.assertEqual(result["base"]["minimumTimelyContributionMinor"], "15000000")
        self.assertIsNone(tests["cash-150000-00"]["firstReserveBreach"])
        self.assertEqual((tests["cash-149999-99"]["firstReserveBreach"]["date"], tests["cash-149999-99"]["firstReserveBreach"]["shortfallMinor"]), ("2027-06-30", "1"))
        self.assertEqual((tests["cash-60000-00"]["minimumTimelyContributionMinor"], tests["cash-60000-00"]["firstReserveBreach"]["date"],
                          tests["cash-60000-00"]["firstReserveBreach"]["shortfallMinor"]), ("9000000", "2027-05-31", "5000000"))

    def test_a_conditional_receipt_changes_no_figure(self):
        plain, conditional = (outcome(self.report, case_id)["result"] for case_id in ("gap-open", "gap-open-conditional-credit"))
        receipt = conditional["base"]["eventReconciliation"][0]
        self.assertEqual((receipt["id"], receipt["state"], receipt["amountMinor"], receipt["cashDeltaMinor"]), ("conditional-credit", "conditional", "6000000", "0"))
        self.assertEqual(conditional["base"]["eventReconciliation"][1:], plain["base"]["eventReconciliation"])
        for key in ("closingMinor", "minimum", "firstReserveBreach", "minimumTimelyContributionMinor"):
            self.assertEqual(conditional["base"][key], plain["base"][key])
        self.assertEqual(conditional["hypotheticalScenarios"].keys(), plain["hypotheticalScenarios"].keys())
        for name, ladder in plain["hypotheticalScenarios"].items():
            self.assertEqual(conditional["hypotheticalScenarios"][name]["minimumTimelyContributionMinor"], ladder["minimumTimelyContributionMinor"])
        self.assertEqual(conditional["monthlyOverlap"], plain["monthlyOverlap"])


if __name__ == "__main__":
    unittest.main()
