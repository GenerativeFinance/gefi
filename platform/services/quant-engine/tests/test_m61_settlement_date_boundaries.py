"""GF-M61: the days on which terms, labels, events and quotes start or stop counting (#173). Hand-set dates."""
from copy import deepcopy
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.merger_arbitrage import merger_arbitrage

CUTOFF = "2028-02-28"  # the day before a leap day


def deal(**changes):
    return {"currency": "USD", "minorDigits": 2, "dealId": "deal", "targetId": "t", "acquirerId": "a", "informationCutoff": CUTOFF,
            "maxQuoteAgeDays": 1, "maxTermsAgeDays": 30,
            "termsVersions": [{"id": "v1", "effectiveDate": "2028-02-01", "publishedDate": "2028-02-01", "sourceId": "s1", "cashPerShare": "50", "stockConsideration": None}],
            "market": {"targetPrice": "48", "acquirerPrice": None, "quoteDate": CUTOFF, "sourceId": "close"},
            "expectedCloseDate": "2028-06-01", "outsideDate": "2028-12-31", "discountFactorToClose": "1",
            "failureScenarios": [{"id": "f", "targetFailurePrice": "38", "sourceId": "s2"}], "events": [],
            "outcome": {"status": "pending", "labelDate": None, "sourceId": None}, "requestedAssurance": "none", **changes}


def exact(number):
    return F(int(number["exact"]["numerator"]), int(number["exact"]["denominator"]))


class SettlementDateBoundaryTests(unittest.TestCase):
    def test_close_one_day_out_and_across_the_leap_day(self):
        # Simple ACT/365F: 2/48 * 365/days. 28 February to 1 March 2028 is two days because of the 29th.
        for close, days in (("2028-02-29", 1), ("2028-03-01", 2)):
            spread = merger_arbitrage(deal(expectedCloseDate=close))["spread"]
            self.assertEqual(spread["daysToExpectedClose"], days)
            self.assertEqual(exact(spread["annualisedSpreadToExpectedClose"]), F(1, 24) * F(365, days))

    def test_close_order_against_cutoff_and_outside_date(self):
        same_day = merger_arbitrage(deal(expectedCloseDate="2028-06-01", outsideDate="2028-06-01"))["spread"]
        self.assertEqual(same_day["daysToExpectedClose"], same_day["daysToOutsideDate"])
        self.assertEqual(same_day["annualisedSpreadToExpectedClose"], same_day["annualisedSpreadToOutsideDate"])
        for close, outside in ((CUTOFF, "2028-12-31"), ("2028-06-02", "2028-06-01")):
            with self.assertRaisesRegex(NumericalError, "CLOSE_DATE_ORDER"):
                merger_arbitrage(deal(expectedCloseDate=close, outsideDate=outside))

    def test_outcome_on_the_cutoff_is_known_and_the_next_day_is_not(self):
        for label, status, visibility in ((CUTOFF, "suspended", "known_at_cutoff"), ("2028-02-29", "computed_provisional", "evaluation_only_after_cutoff")):
            result = merger_arbitrage(deal(outcome={"status": "completed", "labelDate": label, "sourceId": "s3"}))
            self.assertEqual((result["signalStatus"], result["outcome"]["visibility"]), (status, visibility))
            self.assertFalse(result["outcome"]["usedInSignal"])

    def test_completion_event_on_the_cutoff_suspends(self):
        for when, reasons in ((CUTOFF, ["deal_resolved_by_cutoff"]), ("2028-02-29", [])):
            for kind in ("completion", "withdrawal"):
                result = merger_arbitrage(deal(events=[{"id": "e", "date": when, "kind": kind, "sourceId": "s4"}]))
                self.assertEqual(result["suspensionReasons"], reasons)

    def test_revised_terms_count_from_publication_not_effect(self):
        for published, active in ((CUTOFF, "v2"), ("2028-02-29", "v1")):
            supplied = deal()
            supplied["termsVersions"].append({**deepcopy(supplied["termsVersions"][0]), "id": "v2", "effectiveDate": "2028-02-10",
                                              "publishedDate": published, "cashPerShare": "55"})
            result = merger_arbitrage(supplied)
            self.assertEqual((result["activeTermsId"], exact(result["spread"]["spreadPerShare"])), (active, 7 if active == "v2" else 2))

    def test_quote_and_terms_age_limits_are_inclusive(self):
        for quoted, reasons in (("2028-02-27", []), ("2028-02-26", ["market_quote_stale"])):
            supplied = deal()
            supplied["market"]["quoteDate"] = quoted
            self.assertEqual(merger_arbitrage(supplied)["suspensionReasons"], reasons)
        for age, reasons in ((27, []), (26, ["terms_stale"])):  # published 27 days before the cutoff
            self.assertEqual(merger_arbitrage(deal(maxTermsAgeDays=age))["suspensionReasons"], reasons)

    def test_nothing_after_the_cutoff_moves_the_signal(self):
        base = merger_arbitrage(deal())
        later = deal(events=[{"id": "e", "date": "2028-02-29", "kind": "withdrawal", "sourceId": "s"}],
                     outcome={"status": "withdrawn", "labelDate": "2028-02-29", "sourceId": "s"})
        later["termsVersions"].append({**later["termsVersions"][0], "id": "v9", "effectiveDate": "2028-02-29", "publishedDate": "2028-02-29", "cashPerShare": "1"})
        changed = merger_arbitrage(later)
        for key in ("signalStatus", "activeTermsId", "spread", "scenarios", "acquirerExposure", "timeline"):
            self.assertEqual(changed[key], base[key])


if __name__ == "__main__":
    unittest.main()
