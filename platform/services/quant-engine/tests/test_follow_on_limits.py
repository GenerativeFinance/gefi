"""GF-M37 preferred rounds, reserve decisions and shared reserves: limits (#1236)."""

import copy
import unittest
from fractions import Fraction

from gefi_quant.cash import NumericalError
from gefi_quant.follow_on_portfolio import _path_change, portfolio_follow_on
from gefi_quant.follow_on_preferred import preferred_follow_on, record_reserve_decision
from test_follow_on_portfolio import BASE as PORTFOLIO, by_id, exits
from test_follow_on_preferred import BASE, COMMON, F, col, decision, single


class Refusals(unittest.TestCase):
    def refused(self, code, call, c):
        with self.assertRaises(NumericalError) as caught:
            call(c)
        self.assertEqual(caught.exception.code, code)


class PreferredLimits(Refusals):
    def fund(self, **changes):
        c = copy.deepcopy(BASE)
        c["fund"].update(changes)
        return preferred_follow_on(c)

    def test_names_and_sizes(self):
        c = copy.deepcopy(BASE)
        c["scenarios"][1]["id"] = "down"
        self.refused("SCENARIO_ID_DATE", preferred_follow_on, c)
        classes = [{**COMMON, "id": "c%d" % i} for i in range(10)]
        with self.assertRaises(NumericalError) as caught:
            preferred_follow_on({**copy.deepcopy(BASE), "existingClasses": classes})
        self.assertEqual((caught.exception.code, caught.exception.field), ("CLASS_LIMIT", "existingClasses"))

    def test_a_fund_of_only_cash_and_this_company(self):
        self.assertEqual(self.fund(fundNavMinor="200")["computationStatus"], "computed_provisional")

    def test_a_whole_class(self):
        c = copy.deepcopy(BASE)
        c["existingClasses"][0]["fundHeldShares"] = "100"
        self.assertEqual(F(preferred_follow_on(c)["options"][0]["ownershipAsConverted"]), Fraction(1, 2))

    def test_fractional_new_shares_with_a_conversion(self):
        # 1,005 at 10 per share is 100.5 shares. An exit of 4,010 is 20 for each of 200.5 shares.
        c = single(copy.deepcopy(BASE), "4010")
        c["round"]["roundTotalMinor"] = "1005"
        self.assertEqual(col(preferred_follow_on(c), "fundProceedsExactMinor"), {"none": [200], "half": [300], "full": [400]})

    def test_no_new_money_breaks_no_limit(self):
        found = self.fund(currentMarkMinor="600")["options"]
        self.assertEqual([o["reasons"] for o in found], [[], ["exceeds_concentration_limit"], ["exceeds_concentration_limit"]])

    def test_too_little_cash_is_no_disagreement(self):
        found = self.fund(reservesMinor="50")
        self.assertEqual(found["options"][2]["reasons"], ["exceeds_reserves"])
        self.assertTrue(found["commonEquityComparison"]["constraintAgreement"])


class DecisionLimits(Refusals):
    @classmethod
    def setUpClass(cls):
        cls.digest = preferred_follow_on(BASE)["decisionDigest"]

    def decide(self, option="full", **changes):
        return record_reserve_decision(decision(self.digest, option, **changes))

    def earlier(self, **changes):
        return {**self.decide("half")["entry"], **changes}

    def test_the_analysis(self):
        c = decision({**self.digest, "modelVersion": "other"}, "full")
        self.refused("DIGEST_VERSION", record_reserve_decision, c)
        for change in ({"currency": "EUR"}, {"minorDigits": 0}):
            self.refused("CURRENCY_MISMATCH", record_reserve_decision, {**decision(self.digest, "full"), **change})

    def test_a_decision_on_the_day_of_the_analysis(self):
        self.assertEqual(self.decide(decided_at="2026-01-01")["status"], "recorded_team_decision")

    def test_the_length_of_a_reason(self):
        c = decision(self.digest, "full")
        c["decision"]["rationale"] = "x" * 4000
        self.assertEqual(record_reserve_decision(c)["status"], "recorded_team_decision")
        c["decision"]["rationale"] += "x"
        self.refused("RATIONALE_REQUIRED", record_reserve_decision, c)

    def test_entries_are_numbered(self):
        self.refused("INVALID_INTEGER", record_reserve_decision, decision(self.digest, "full", commitments=[self.earlier(sequence=2)]))

    def test_a_refused_entry_uses_no_cash(self):
        found = self.decide(commitments=[self.earlier(status="rejected_concentration_limit")])
        self.assertEqual((found["status"], found["ledger"]["remainingReservesMinor"]), ("recorded_team_decision", "0"))

    def test_money_of_another_company(self):
        # The value of 100, 100 of new money and a fund of 1,000; the 50 for company B do not count.
        found = self.decide(reserves="1000", commitments=[self.earlier(companyId="B")])["entry"]
        self.assertEqual((F(found["concentration"]), found["remainingReservesAfterMinor"]), (Fraction(1, 5), "850"))

    def test_too_little_cash_is_named_first(self):
        # 350 for this company before: 100 + 350 + 100 is 55% of the fund, and nothing is left of 350.
        found = self.decide(reserves="350", commitments=[self.earlier(amountMinor="350")])["entry"]
        self.assertEqual(found["reasons"], ["exceeds_remaining_reserves", "exceeds_concentration_limit"])
        self.assertEqual(found["status"], "rejected_insufficient_reserves")


class PortfolioLimits(Refusals):
    def test_names_and_sizes(self):
        c = copy.deepcopy(PORTFOLIO)
        c["scenarios"][1]["id"] = "low"
        for company in c["companies"]:
            company["exits"][1]["scenarioId"] = "low"
        self.refused("DUPLICATE_SCENARIO", portfolio_follow_on, c)
        c = copy.deepcopy(PORTFOLIO)
        c["preferenceProfiles"] = [{"id": "p%d" % i, "scenarioWeightsPpm": [500000, 500000]} for i in range(5)]
        self.refused("PROFILE_LIMIT", portfolio_follow_on, c)

    def test_a_fund_of_only_cash_and_these_companies(self):
        c = copy.deepcopy(PORTFOLIO)
        c["fund"]["fundNavMinor"] = "500"
        self.assertEqual(portfolio_follow_on(c)["computationStatus"], "computed_provisional")

    def test_exits_on_one_day_are_added(self):
        # Half of both: 150 now for 100 + 300 after exactly 365 days.
        c = copy.deepcopy(PORTFOLIO)
        c["companies"][0]["exits"] = exits("2027-01-01", "1200", "2500")
        found = by_id(portfolio_follow_on(c))["A=half|B=half"]["scenarios"][1]
        self.assertAlmostEqual(float(found["incrementalIrr"]["annualRate"]), 400 / 150 - 1, places=9)

    def test_where_the_leader_changes(self):
        def change(reference, profile):
            return _path_change(dict(zip("ABC", map(Fraction, reference))), dict(zip("ABC", map(Fraction, profile))), "ABC")
        # B catches up with A only at the end; C never does.
        self.assertEqual(change((10, 8, 0), (5, 5, 0)), (["A"], 1, ["B"]))
        # C passes A after 2 of 12 and B after 2 of 6 of the way.
        self.assertEqual(change((10, 10, 8), (0, 6, 10)), (["A", "B"], Fraction(1, 3), ["C"]))
        # B and C both pass A after 2 of 10 of the way.
        self.assertEqual(change((10, 8, 8), (0, 8, 8)), (["A"], Fraction(1, 5), ["B", "C"]))


if __name__ == "__main__":
    unittest.main()
