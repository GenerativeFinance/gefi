"""GF-M90 rules that no other quant-engine test protected (#1236). Expected values are worked out by hand.

The base case holds 100 at one bank from 28 February to 3 March 2028 (five days). A call of 60 is due on 29 February.
"""
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.lp_treasury import lp_treasury
from treasury_reference_inputs import base

D28, D29, M1, M2, M3, M4 = "2028-02-28", "2028-02-29", "2028-03-01", "2028-03-02", "2028-03-03", "2028-03-04"


def case(calls=True, proposals=False, floor="0", **changes):
    c = base()
    c["cashFloors"][0]["minimumAvailableMinor"] = floor
    if not proposals:
        c["proposals"] = []
    if not calls:
        c["calls"], c["commitments"][0]["uncalledMinor"] = [], "0"
    c["scenarios"][0].update({k: changes.pop(k) for k in list(changes) if k in c["scenarios"][0]})
    c["accounts"][0].update({k: changes.pop(k) for k in list(changes) if k.startswith("opening")})
    return {**c, **changes}


def outage(counterparty, start, end):
    return [{"counterpartyId": counterparty, "startDate": start, "endDateExclusive": end}]


def floors(*rows):
    return [{"effectiveDate": when, "minimumAvailableMinor": amount} for when, amount in rows]


def distribution(when, amount):
    return [{"id": "dist", "commitmentId": "fund", "accountId": "cash", "settlementDate": when, "amountMinor": amount, "sourceId": "notice"}]


HOLDING = [{"id": "holding", "instrumentId": "bill", "accountId": "cash", "principalMinor": "80"}]


class TreasuryRules(unittest.TestCase):
    def refused(self, code, c):
        with self.assertRaises(NumericalError) as raised:
            lp_treasury(c)
        self.assertEqual(raised.exception.code, code)

    def simulate(self, c):
        return lp_treasury(c)["scenarios"][0]

    def violations(self, result):
        return [(v["code"], v["date"], v["severityMinor"]) for v in result["violations"]]

    def test_inputs_that_contradict_the_calendar_or_policy_are_refused(self):
        matured = case(positions=HOLDING); matured["instruments"][0]["maturityDate"] = "2028-02-27"
        self.refused("MATURED_OPENING_POSITION", matured)
        self.refused("FLOOR_CALENDAR", case(cashFloors=floors((D28, "1"), (D28, "2"))))
        self.refused("OPENING_FLOOR_REQUIRED", case(cashFloors=floors((D29, "1"))))
        self.refused("SCENARIO_COEFFICIENT", case(distributionMultiplier="1.1"))
        moved = {"callId": "call-a", "dueDate": M1}
        self.refused("CALL_OVERRIDE", case(callDateOverrides=[{**moved, "dueDate": "2028-02-27"}]))
        self.refused("CALL_OVERRIDE", case(callDateOverrides=[moved, moved]))
        self.refused("OUTAGE_CONTEXT", case(outages=outage("bank", D28, M1) + outage("bank", D29, M2)))
        self.simulate(case(outages=outage("bank", D28, D29) + outage("bank", D29, M1)))  # adjacent outages are allowed

    def test_a_call_on_the_first_day_is_paid_that_day(self):
        c = case(); c["calls"][0]["dueDate"] = D28
        self.assertEqual([p["callsPaidMinor"] for p in self.simulate(c)["periods"]], ["60", "0", "0", "0", "0"])

    def test_a_call_on_the_horizon_end_is_reserved_and_reduces_available_cash(self):
        c = case(floor="50"); c["calls"][0]["dueDate"] = M4
        result = self.simulate(c)
        self.assertEqual(result["periods"][0]["commitmentReserveMinor"], "60")
        self.assertEqual(result["periods"][0]["availableAfterReservesMinor"], "40")
        self.assertEqual(self.violations(result), [("CASH_FLOOR", d, "10") for d in (D28, D29, M1, M2, M3)])
        self.assertEqual(result["forecastCoverage"]["scheduledCallsAfterHorizonMinor"], "60")

    def test_the_scenario_reduces_distributions(self):
        result = self.simulate(case(distributions=distribution(D29, "40"), distributionMultiplier="0.5"))
        self.assertEqual(result["periods"][1]["distributionsReceivedMinor"], "20")
        self.assertEqual(result["closingAssetsMinor"], "60")  # 100 + 20 - 60

    def test_an_outage_ends_on_its_end_date_and_the_late_payment_is_marked(self):
        result = self.simulate(case(outages=outage("bank", D29, M1)))
        self.assertEqual([p["availableFreeMinor"] for p in result["periods"]], ["100", "0", "40", "40", "40"])
        self.assertEqual(result["periods"][2]["events"], [{"kind": "call_paid", "id": "call-a", "amountMinor": "60", "late": True}])

    def test_cash_at_a_failed_bank_does_not_meet_the_floor(self):
        result = self.simulate(case(calls=False, floor="20", outages=outage("bank", D29, M1)))
        self.assertEqual(self.violations(result), [("CASH_FLOOR", D29, "20")])

    def test_unpaid_calls_reduce_available_cash(self):
        result = self.simulate(case(openingFreeMinor="50"))  # 50 held, 60 owed
        self.assertEqual(result["periods"][1]["availableAfterReservesMinor"], "-10")
        self.assertEqual(result["maximumCashFloorGapMinor"], "10")

    def test_a_new_floor_applies_on_its_date(self):
        result = self.simulate(case(calls=False, cashFloors=floors((D28, "0"), (D29, "150"), (M1, "0"))))
        self.assertEqual(self.violations(result), [("CASH_FLOOR", D29, "50")])

    def test_exposure_counts_restricted_reserved_and_matured_claims(self):
        c = case(calls=False, openingRestrictedMinor="30")
        self.assertEqual(self.simulate(c)["periods"][0]["counterpartyExposureMinor"]["bank"], "130")
        c = case(calls=False, proposals=True); c["instruments"][0]["settlementLagDays"] = 1  # 20 reserved, not yet settled
        first, second = self.simulate(c)["periods"][:2]
        self.assertEqual(first["counterpartyExposureMinor"], {"bank": "100", "manager": "0"})
        self.assertEqual(second["counterpartyExposureMinor"], {"bank": "80", "manager": "20"})
        result = self.simulate(case(calls=False, positions=HOLDING, outages=outage("manager", M2, M4)))
        self.assertEqual([p["counterpartyExposureMinor"]["manager"] for p in result["periods"]], ["80", "80", "80", "88", "88"])

    def test_exposure_may_reach_its_limit_but_not_pass_it(self):
        for limit, expected in (("100", []), ("99", [("COUNTERPARTY_LIMIT", d, "1") for d in (D28, D29, M1, M2, M3)])):
            c = case(calls=False); c["counterparties"][0]["maxExposureMinor"] = limit
            with self.subTest(limit=limit):
                self.assertEqual(self.violations(self.simulate(c)), expected)

    def test_a_failed_bank_receives_nothing_until_it_recovers(self):
        result = self.simulate(case(calls=False, distributions=distribution(D29, "40"), outages=outage("bank", D29, M1)))
        self.assertEqual([p["distributionsReceivedMinor"] for p in result["periods"]], ["0", "0", "40", "0", "0"])
        result = self.simulate(case(calls=False, positions=HOLDING, outages=outage("bank", M2, M3)))
        self.assertEqual([[e["amountMinor"] for e in p["events"]] for p in result["periods"]], [[], [], [], [], ["88"]])

    def test_the_first_missed_call_and_the_highest_arrears_are_reported(self):
        c = case(openingFreeMinor="10"); c["commitments"][0]["uncalledMinor"] = "120"
        c["calls"].append({**c["calls"][0], "id": "call-b", "dueDate": M1})
        first = self.simulate(c)["firstUnmetObligation"]
        self.assertEqual((first["id"], first["date"], first["gapMinor"]), ("call-a", D29, "50"))
        # 20 held, 60 due on the 29th, 40 arrives a day later: 60 is unpaid for one day and then nothing.
        result = self.simulate(case(openingFreeMinor="20", distributions=distribution(M1, "40")))
        self.assertEqual((result["peakUnpaidCallsMinor"], result["periods"][-1]["unpaidCallsMinor"]), ("60", "0"))

    def test_a_surplus_account_does_not_hide_a_gap_in_another(self):
        c = case(openingFreeMinor="10"); c["accounts"].append({**c["accounts"][0], "id": "other", "openingFreeMinor": "200"})
        self.assertEqual(self.simulate(c)["maximumCallFundingGapMinor"], "50")

    def decide(self, change=None, **changes):
        c = case(calls=False, proposals=True, **changes)
        if change:
            change(c)
        return [(d["accepted"], [r.get("codes", r.get("code")) for r in d["reasons"]]) for d in lp_treasury(c)["proposalDecisions"]]

    def test_a_subscription_may_use_all_free_cash_and_its_exact_size_limits(self):
        amount = lambda value: lambda c: c["proposals"][0].update(amountMinor=value)
        limits = lambda **terms: lambda c: c["instruments"][0].update(terms)
        self.assertEqual(self.decide(amount("100")), [(True, [])])
        self.assertEqual(self.decide(amount("101")), [(False, [["SUBSCRIPTION_CASH_UNAVAILABLE"]])])
        self.assertEqual(self.decide(limits(minSubscriptionMinor="20", maxSubscriptionMinor="20")), [(True, [])])
        self.assertEqual(self.decide(limits(minSubscriptionMinor="21")), [(False, ["SUBSCRIPTION_SIZE"])])
        self.assertEqual(self.decide(limits(maxSubscriptionMinor="19")), [(False, ["SUBSCRIPTION_SIZE"])])

    def test_a_subscription_needs_a_working_bank_when_traded_and_when_settled(self):
        self.assertEqual(self.decide(outages=outage("bank", D28, D29)), [(False, [["SUBSCRIPTION_CASH_UNAVAILABLE"]])])
        later = lambda c: c["instruments"][0].update(settlementLagDays=1)
        self.assertEqual(self.decide(later, outages=outage("bank", D29, M1)), [(False, [["SUBSCRIPTION_SETTLEMENT_UNAVAILABLE"]])])

    def test_a_proposal_settles_before_maturity_and_matures_inside_the_horizon(self):
        for terms, accepted in (({"maturityDate": M3}, True), ({"maturityDate": M4}, False),
                                ({"settlementLagDays": 2}, True), ({"settlementLagDays": 3}, False)):  # the bill matures on 2 March
            with self.subTest(terms=terms):
                expected = (True, []) if accepted else (False, ["PROPOSAL_OUTSIDE_FULL_MATURITY_FORECAST"])
                self.assertEqual(self.decide(lambda c: c["instruments"][0].update(terms)), [expected])

    def test_each_proposal_competes_with_those_already_accepted(self):
        def two(c):
            c["proposals"] = [{**c["proposals"][0], "id": i, "amountMinor": "60"} for i in ("one", "two")]
        self.assertEqual(self.decide(two), [(True, []), (False, [["SUBSCRIPTION_CASH_UNAVAILABLE"]])])


if __name__ == "__main__":
    unittest.main()
