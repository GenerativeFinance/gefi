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


    def test_a_grant_counts_only_when_it_is_paid_and_not_restricted(self):
        # The rule of project_funding_gap.py: an unawarded receipt and a restricted receipt both count as 0.
        # Amounts are the ones in services/quant-engine/tests/fixtures/project-funding-gap.json (200,000 and 40,000).
        plain = outcome(self.report, "gap-open")["result"]
        for case_id, state, restriction, amount in (("gap-open-unawarded-grant", "unawarded", "unrestricted", "20000000"),
                                                    ("gap-open-restricted-grant", "settled", "restricted", "4000000")):
            result = outcome(self.report, case_id)["result"]
            receipt = result["base"]["eventReconciliation"][0]
            self.assertEqual((receipt["instrument"], receipt["state"], receipt["restriction"], receipt["amountMinor"], receipt["cashDeltaMinor"]),
                             ("grant", state, restriction, amount, "0"), case_id)
            self.assertEqual(result["base"]["eventReconciliation"][1:], plain["base"]["eventReconciliation"])
            self.assertEqual(month_ends(result["base"]), month_ends(plain["base"]))
            for key in ("closingMinor", "minimum", "firstReserveBreach", "minimumTimelyContributionMinor"):
                self.assertEqual(result["base"][key], plain["base"][key], case_id)
            self.assertEqual(result["monthlyOverlap"], plain["monthlyOverlap"])
        counted = outcome(self.report, "gap-open-settled-grant")["result"]
        receipt = counted["base"]["eventReconciliation"][0]
        self.assertEqual((receipt["state"], receipt["restriction"], receipt["amountMinor"], receipt["cashDeltaMinor"]), ("settled", "unrestricted", "4000000", "4000000"))
        # 40,000 of counted cash: every month end and the cash needed move by exactly that amount.
        self.assertEqual([int(value) - 4000000 for value in month_ends(counted["base"])], [int(value) for value in month_ends(plain["base"])])
        self.assertEqual(int(plain["base"]["minimumTimelyContributionMinor"]) - int(counted["base"]["minimumTimelyContributionMinor"]), 4000000)
        self.assertEqual(counted["base"]["firstReserveBreach"], {"date": "2027-04-30", "order": 2, "eventId": "pay-april", "shortfallMinor": "2000000"})

    def test_payroll_before_a_receipt_of_the_same_day(self):
        # The plan input is the committed quant-engine fixture, and the figures are the hand-worked ones in
        # services/quant-engine/tests/test_project_funding_gap.py: 15,000 opening - 50,000 payroll = -35,000, which is
        # 45,000 under the 10,000 reserve; the 120,000 receipt later that day closes both schedules at 85,000.
        plan = json.loads(PLAN.read_text())
        self.assertEqual(plan["inputs"]["payrollGap"], json.loads((PLATFORM / "services/quant-engine/tests/fixtures/project-funding-gap.json").read_text()))
        self.assertEqual(next(case for case in plan["cases"] if case["id"] == "gap-payroll-same-close")["changes"], [])
        result = outcome(self.report, "gap-payroll-same-close")["result"]
        base, tests = result["base"], result["hypotheticalScenarios"]
        self.assertEqual([(step["id"], step["date"], step["order"], step["cashDeltaMinor"], step["closingMinor"]) for step in base["eventReconciliation"]], [
            ("payroll", "2027-02-01", 2, "-5000000", "-3500000"), ("customer-settlement", "2027-02-01", 5, "12000000", "8500000"),
            ("unawarded-grant", "2027-02-01", 6, "0", "8500000"), ("restricted-grant", "2027-02-02", 1, "0", "8500000"),
            ("conditional-credit", "2027-02-02", 2, "0", "8500000")])
        self.assertEqual((base["closingMinor"], base["minimumTimelyContributionMinor"]), ("8500000", "4500000"))
        self.assertEqual(base["minimum"], {"date": "2027-02-01", "order": 2, "eventId": "payroll", "balanceMinor": "-3500000"})
        self.assertEqual(base["firstReserveBreach"], {"date": "2027-02-01", "order": 2, "eventId": "payroll", "shortfallMinor": "4500000"})
        self.assertEqual(month_ends(base), ["8500000"])
        self.assertEqual([row["netMinor"] for row in result["monthlyOverlap"]], ["7000000", "0", "0", "0"])
        self.assertEqual((result["start"], result["endExclusive"], result["monthlyOverlap"][-1]["endExclusive"]), ("2027-02-01", "2027-05-03", "2027-05-03"))
        self.assertIsNone(tests["timely-credit"]["firstReserveBreach"])
        self.assertEqual(tests["cent-short-equity"]["firstReserveBreach"], {"date": "2027-02-01", "order": 2, "eventId": "payroll", "shortfallMinor": "1"})
        # A receipt after payroll closes at the same 130,000 as the timely one and still leaves the 45,000 breach.
        late = next(step for step in tests["late-grant"]["eventReconciliation"] if step["id"] == "late-grant")
        self.assertEqual((late["date"], late["order"], late["cashDeltaMinor"]), ("2027-02-01", 3, "4500000"))
        self.assertEqual(tests["late-grant"]["closingMinor"], tests["timely-credit"]["closingMinor"])
        self.assertEqual(tests["late-grant"]["closingMinor"], "13000000")
        self.assertEqual(tests["late-grant"]["firstReserveBreach"], base["firstReserveBreach"])

    def test_inputs_the_calculation_refuses(self):
        refusals = {
            "gap-refused-other-project": ("SOURCE_CONTEXT_MISMATCH", "monthlySource"), "gap-refused-other-currency": ("SOURCE_CONTEXT_MISMATCH", "monthlySource"),
            "gap-refused-plan-mismatch": ("MONTHLY_OVERLAP_MISMATCH", "monthlySlices"), "gap-refused-later-cutoff": ("LOOK_AHEAD_CUTOFF", "cutoff"),
            "gap-refused-same-order": ("AMBIGUOUS_INTRADAY_ORDER", "events"),
        }
        for case_id, (code, field) in refusals.items():
            self.assertEqual(outcome(self.report, case_id), {"status": "refused", "code": code, "field": field})
        recorded = {case["id"] for case in self.report["cases"] if case["kind"] == "gap" and json.loads(case["outcome"]["json"])["status"] == "refused"}
        self.assertEqual(recorded, set(refusals))
        # Each refused input differs from the payroll input only in the named place, and source digests stay the placeholders.
        inputs = {case["id"]: json.loads(case["input"]["json"]) for case in self.report["cases"]}
        base = inputs["gap-payroll-same-close"]
        changed = {case_id: sorted(key for key in base if inputs[case_id][key] != base[key]) for case_id in refusals}
        self.assertEqual(changed, {
            "gap-refused-other-project": ["monthlySource"], "gap-refused-other-currency": ["monthlySource"], "gap-refused-plan-mismatch": ["monthlySlices"],
            "gap-refused-later-cutoff": ["datedSource", "monthlySource"], "gap-refused-same-order": ["events"],
        })
        for case_id in refusals:
            self.assertEqual((inputs[case_id]["datedSource"]["artifactSha256"], inputs[case_id]["monthlySource"]["artifactSha256"]), ("a" * 64, "b" * 64))
        slices = inputs["gap-refused-plan-mismatch"]["monthlySlices"][0]
        self.assertEqual(int(slices["receiptsMinor"]) - int(slices["paymentsMinor"]), 7000000)  # the net agrees; the gross amounts do not

    def test_each_calculation_digest_is_the_digest_of_its_result(self):
        computed = 0
        for case in self.report["cases"]:
            recorded = json.loads(case["outcome"]["json"])
            if case["kind"] != "gap" or recorded["status"] != "computed":
                continue
            result = dict(recorded["result"])
            digest = result.pop("calculationSha256")
            self.assertEqual(digest, sha256(json.dumps(result, sort_keys=True, separators=(",", ":")).encode()).hexdigest(), case["id"])
            computed += 1
        self.assertEqual(computed, 7)


if __name__ == "__main__":
    unittest.main()
