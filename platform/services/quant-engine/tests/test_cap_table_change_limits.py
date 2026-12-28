"""GF-M34 previews, approvals and retirements: limits and residuals (#1236)."""

import copy
import unittest

from gefi_quant.cap_table import cap_table
from gefi_quant.cap_table_ledger import _reconcile, commit_events, map_conversion_issuances, preview_events
from gefi_quant.cap_table_retirement import _conservation, preview_retirement
from gefi_quant.cash import NumericalError
from test_cap_table_ledger import APPROVED, EXERCISE, LEDGER, ROUND, commit_config, holder, preview_config
from test_cap_table_retirement import CONV_A, LABEL, NOTE, SAFE, config as retirement_config


def transfer(name, shares, sender="founder", recipient="alice", date="2026-04-10"):
    return {"id": name, "date": date, "type": "transfer", "payload": {"from": sender, "to": recipient, "shares": shares}}


def ledger(**changes):
    return {**LEDGER, "config": {**copy.deepcopy(APPROVED), **changes}}


class Refusals(unittest.TestCase):
    def refused(self, code, call, c):
        with self.assertRaises(NumericalError) as caught:
            call(c)
        self.assertEqual(caught.exception.code, code)


class LedgerLimits(Refusals):
    def issue(self, price="25", **changes):
        item = {"eventId": "i1", "date": "2026-04-20", "classId": "common", "holderId": "safe1", "wholeShares": 120,
                "priceExact": {"numerator": price, "denominator": "1"}, "sourceInstrumentIds": ["s1"]}
        return {"ledger": copy.deepcopy(LEDGER), "precedingEvents": [], "label": LABEL, "issuances": [item],
                "requestedAssurance": "none", **changes}

    def test_the_number_of_events(self):
        events = [transfer("t%d" % i, "1") for i in range(101)]
        self.assertEqual(len(preview_events(preview_config(events[:100]))["eventsToApply"]), 100)
        self.refused("PROPOSAL_LIMIT", preview_events, preview_config(events))

    def test_the_options_of_a_holder_are_added(self):
        # 100 options at 10 and 20 at 5.
        more = {"id": "opt2", "holder": "emp", "shares": "20", "vestedShares": "0", "exercisePriceMinorPerShare": "5"}
        found = preview_events(preview_config([EXERCISE], ledger(awards=APPROVED["awards"] + [more])))
        self.assertEqual(holder(found, "emp")["optionExerciseCostMinor"], {"before": "1100", "after": "600", "delta": "-500"})

    def test_a_company_without_shares_has_no_earlier_share(self):
        # 100 options and a pool of 100 at 1 each; the round issues 50 shares.
        first = copy.deepcopy(ROUND)
        first["payload"].update(preMoneyMinor="200", investmentMinor="50")
        found = holder(preview_events(preview_config([first], ledger(positions=[], events=[]))), "vc")
        self.assertEqual(found["outstandingOwnership"]["status"], "unavailable_zero_denominator")
        self.assertIsNone(found["outstandingOwnership"]["before"])
        self.assertEqual(found["knownFullyDilutedOwnership"]["delta"], {"numerator": "1", "denominator": "5"})

    def test_issues(self):
        self.refused("INVALID_PRICE", map_conversion_issuances, self.issue(price="0"))
        self.refused("UNSUPPORTED_ISSUANCE_LABEL", map_conversion_issuances, self.issue(label="other"))
        # The round before it adds 300 shares to the 1,200, so 25 per share is 37,500.
        found = map_conversion_issuances(self.issue(precedingEvents=[copy.deepcopy(ROUND)]))["mappings"][0]
        self.assertEqual((found["knownFullyDilutedBefore"], found["preMoneyMinor"]), ("1500", "37500"))

    def test_the_refusal_of_the_preview_is_reported(self):
        # 999 earlier events and two new ones are over the limit of 1,000; the first new one also moves too many shares.
        full = ledger(events=[transfer("e%d" % i, "0", date="2026-02-01") for i in range(999)])
        c = commit_config([transfer("x1", "5000"), transfer("x2", "1")], full)
        self.assertEqual(preview_events({k: v for k, v in c.items() if k != "approval"})["rejection"]["code"], "LEDGER_LIMIT")
        self.refused("LEDGER_LIMIT", commit_events, c)

    def test_each_step_of_the_record_starts_where_the_last_ended(self):
        # The exercise issues 50 shares, then the round 300.
        found = commit_events(commit_config([EXERCISE, ROUND]))["auditTrace"]
        self.assertEqual([step["outstandingShares"] for step in found],
                         [{"before": "1000", "after": "1050", "delta": "50"}, {"before": "1050", "after": "1350", "delta": "300"}])

    def test_residuals(self):
        result = cap_table(copy.deepcopy(APPROVED))
        self.assertEqual(_reconcile(result)["status"], "reconciled")
        found = _reconcile({**result, "outstandingShares": "998"})
        self.assertEqual((found["outstandingResidualShares"], found["status"]), ("2", "unreconciled"))
        found = _reconcile({**result, "knownFullyDilutedShares": "1197"})
        self.assertEqual((found["knownFullyDilutedResidualShares"], found["status"]), ("3", "unreconciled"))
        for field in ("outstandingResidualShares", "fullyDilutedResidualShares"):
            wrong = copy.deepcopy(result)
            wrong["trace"][0][field] = "1"
            found = _reconcile(wrong)
            self.assertEqual((found["eventsWithNonzeroResidual"], found["status"]), (["e1"], "unreconciled"))


class RetirementLimits(Refusals):
    def test_the_number_of_instruments_and_issues(self):
        rows = [{**SAFE, "instrumentId": "s%d" % i, "reason": "cancelled_without_issuance"} for i in range(101)]
        self.refused("RETIREMENT_LIMIT", preview_retirement, retirement_config(rows, []))
        self.refused("PROPOSAL_LIMIT", preview_retirement, retirement_config([SAFE], [CONV_A] * 101))

    def test_an_issue_names_its_instruments(self):
        nameless = {**CONV_A, "eventId": "conv-x", "sourceInstrumentIds": []}
        self.refused("ISSUANCE_SOURCE_NOT_RETIRED", preview_retirement, retirement_config([SAFE], [CONV_A, nameless]))

    def test_residuals(self):
        # One round of 120 shares at 25; each case changes one number of the correct result.
        event = {"id": "r1", "date": "2026-04-20", "type": "round", "payload": {
            "investor": "inv", "preMoneyMinor": "30000", "investmentMinor": "3000", "poolTopupShares": "0",
            "poolTiming": "post_money", "pricingBasis": "known_fully_diluted_including_unallocated"}}
        before = cap_table({**copy.deepcopy(APPROVED), "asOfDate": "2026-04-30"})
        after = cap_table({**copy.deepcopy(APPROVED), "asOfDate": "2026-04-30", "events": APPROVED["events"] + [event]})
        mapping = [{"holderId": "inv", "wholeShares": "120"}]

        def check(field, expected, issued=mapping, retired=0, **changes):
            found = _conservation(before, {**after, **changes}, [event], issued, retired)
            self.assertEqual((found[field], found["status"]), (expected, "unreconciled"))

        self.assertEqual(_conservation(before, after, [event], mapping, 0)["status"], "reconciled")
        check("outstandingResidualShares", "2", outstandingShares="1122")
        check("knownFullyDilutedResidualShares", "3", knownFullyDilutedShares="1323")
        check("optionAndPoolResidualShares", "4", unallocatedPoolShares="104")
        check("unresolvedCountResidual", "-1", retired=1)
        check("cashCounterResidualMinor", "5", cashRaisedAndExerciseMinor="3005")
        check("holdersWithNonzeroResidual", [{"holder": "inv", "residualShares": "120"}],
              issued=[{"holderId": "other", "wholeShares": "120"}])


if __name__ == "__main__":
    unittest.main()
