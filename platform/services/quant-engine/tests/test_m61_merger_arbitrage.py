"""GF-M61 numerical invariants: mixed-consideration arithmetic and label timing.

References are hand-computed from the synthetic public terms; no market data.
"""
from copy import deepcopy
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.merger_arbitrage import merger_arbitrage
from reference_study import execute


def base():
    return {
        "currency": "USD", "minorDigits": 2, "dealId": "deal-1", "targetId": "tgt", "acquirerId": "acq",
        "informationCutoff": "2027-03-01", "maxQuoteAgeDays": 3, "maxTermsAgeDays": 365,
        "termsVersions": [{"id": "v1", "effectiveDate": "2027-01-10", "publishedDate": "2027-01-10", "sourceId": "8-K-2027-01-10",
                           "cashPerShare": "20", "stockConsideration": {"type": "fixed_ratio", "exchangeRatio": "0.5"}}],
        "market": {"targetPrice": "48", "acquirerPrice": "60", "quoteDate": "2027-03-01", "sourceId": "close-2027-03-01"},
        "expectedCloseDate": "2027-06-29", "outsideDate": "2027-12-31", "discountFactorToClose": "0.99",
        "failureScenarios": [{"id": "undisturbed", "targetFailurePrice": "38", "sourceId": "pre-announcement-close"}],
        "events": [{"id": "ann", "date": "2027-01-10", "kind": "announcement", "sourceId": "8-K-2027-01-10"},
                   {"id": "hsr", "date": "2027-02-15", "kind": "regulatory_filing", "sourceId": "hsr-notice"}],
        "outcome": {"status": "pending", "labelDate": None, "sourceId": None},
        "requestedAssurance": "none",
    }


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference,
                     "checks": [{"path": p, "expected": e} for p, e in checks]})

    add("mixed-fixed-ratio", base(), "20 cash + 0.5*60 = 50; spread 50-48 = 2; 2/48 = 1/24; 120 days to close => 1/24*365/120 = 73/576.",
        ("spread.considerationPerShare.exact", {"numerator": "50", "denominator": "1"}),
        ("spread.spreadPerShare.exact", {"numerator": "2", "denominator": "1"}),
        ("spread.spreadPercent.exact", {"numerator": "1", "denominator": "24"}),
        ("spread.daysToExpectedClose", 120),
        ("spread.annualisedSpreadToExpectedClose.exact", {"numerator": "73", "denominator": "576"}),
        ("acquirerExposure.acquirerSharesPerTargetShare.exact", {"numerator": "1", "denominator": "2"}),
        ("scenarios.0.downsidePerShare.exact", {"numerator": "-10", "denominator": "1"}),
        # p*50 + (1-p)*38 = 48/0.99 => p = (4800/99 - 38)/12 = 1038/1188 = 173/198.
        ("scenarios.0.breakevenCompletionLevel.exact", {"numerator": "173", "denominator": "198"}))
    c = base(); c["termsVersions"][0]["stockConsideration"] = None; c["market"]["acquirerPrice"] = None; c["termsVersions"][0]["cashPerShare"] = "50"
    add("all-cash", c, "Cash 50, no acquirer exposure; spread 2.",
        ("considerationRegime", "cash_only"), ("spread.spreadPerShare.exact", {"numerator": "2", "denominator": "1"}),
        ("acquirerExposure.acquirerSharesPerTargetShare.exact", {"numerator": "0", "denominator": "1"}))
    c = base(); c["termsVersions"][0]["stockConsideration"] = {"type": "fixed_value_collar", "stockValue": "30", "lowerAcquirerPrice": "50", "upperAcquirerPrice": "70"}
    add("collar-inside", c, "At 60 inside [50,70], ratio 30/60 = 1/2, value 50 and zero first-order acquirer sensitivity.",
        ("considerationRegime", "inside_collar_fixed_value"), ("spread.considerationPerShare.exact", {"numerator": "50", "denominator": "1"}),
        ("acquirerExposure.considerationSensitivityPerAcquirerPriceUnit.exact", {"numerator": "0", "denominator": "1"}))
    c = deepcopy(c); c["market"]["acquirerPrice"] = "40"
    add("collar-below", c, "At 40 below floor 50: ratio fixed 30/50 = 3/5; stock value 24, total 44; spread -4.",
        ("considerationRegime", "below_collar_fixed_ratio"), ("spread.considerationPerShare.exact", {"numerator": "44", "denominator": "1"}),
        ("spread.spreadPerShare.exact", {"numerator": "-4", "denominator": "1"}),
        ("acquirerExposure.acquirerSharesPerTargetShare.exact", {"numerator": "3", "denominator": "5"}))
    c = base(); c["termsVersions"].append({"id": "v2", "effectiveDate": "2027-02-20", "publishedDate": "2027-02-20", "sourceId": "8-K-2027-02-20",
                                          "cashPerShare": "22", "stockConsideration": {"type": "fixed_ratio", "exchangeRatio": "0.5"}})
    add("repriced-visible", c, "Revision v2 published before cutoff: 22 + 30 = 52; spread 4.",
        ("activeTermsId", "v2"), ("spread.spreadPerShare.exact", {"numerator": "4", "denominator": "1"}))
    c = deepcopy(c); c["termsVersions"][1]["publishedDate"] = "2027-03-02"; c["termsVersions"][1]["effectiveDate"] = "2027-03-02"
    add("repricing-after-cutoff-excluded", c, "v2 is published after the cutoff and cannot be used; v1 spread 2.",
        ("activeTermsId", "v1"), ("futureTermsExcluded", ["v2"]), ("spread.spreadPerShare.exact", {"numerator": "2", "denominator": "1"}))
    c = base(); c["market"]["quoteDate"] = "2027-02-25"
    add("stale-quote-suspends", c, "Quote age 4 days > 3 day limit.", ("signalStatus", "suspended"), ("suspensionReasons", ["market_quote_stale"]), ("spread", None))
    c = base(); c["termsVersions"][0]["sourceId"] = None
    add("missing-announcement-suspends", c, "Terms with no public source are unusable.",
        ("signalStatus", "suspended"), ("suspensionReasons", ["no_public_terms_by_cutoff", "terms_source_missing:v1"]))
    c = base(); c["outcome"] = {"status": "withdrawn", "labelDate": "2027-05-01", "sourceId": "withdrawal-8-K"}
    add("future-label-evaluation-only", c, "Withdrawal after cutoff is never an input; signal still computed.",
        ("signalStatus", "computed_provisional"), ("outcome.visibility", "evaluation_only_after_cutoff"), ("outcome.usedInSignal", False))
    c = base(); c["outcome"] = {"status": "completed", "labelDate": "2027-02-28", "sourceId": "completion-8-K"}
    add("known-label-suspends", c, "Completed before cutoff: not a live spread.",
        ("signalStatus", "suspended"), ("suspensionReasons", ["outcome_known_at_cutoff"]))
    c = base(); c["events"].append({"id": "vote", "date": "2027-04-01", "kind": "shareholder_vote", "sourceId": "proxy"})
    add("future-event-excluded", c, "Event dated after cutoff is excluded from the timeline.",
        ("eventsAfterCutoffExcluded", ["vote"]), ("timeline.1.id", "hsr"))
    c = base(); c["market"]["quoteDate"] = "2027-03-02"
    add("quote-after-cutoff-rejected", c, "A quote after the cutoff is look-ahead.", ("errorCode", "QUOTE_AFTER_CUTOFF"))
    return rows


class MergerArbitrageTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "merger_arbitrage", "entry": "merger_arbitrage", "cases": cases()})), 12)

    def test_breakeven_reprices_to_market(self):
        r = merger_arbitrage(base())
        p = F(int(r["scenarios"][0]["breakevenCompletionLevel"]["exact"]["numerator"]), int(r["scenarios"][0]["breakevenCompletionLevel"]["exact"]["denominator"]))
        self.assertEqual(F("0.99") * (p * 50 + (1 - p) * 38), 48)

    def test_collar_is_continuous_at_bounds(self):
        for price, value in (("50", 50), ("70", 50)):
            c = base(); c["termsVersions"][0]["stockConsideration"] = {"type": "fixed_value_collar", "stockValue": "30", "lowerAcquirerPrice": "50", "upperAcquirerPrice": "70"}
            c["market"]["acquirerPrice"] = price
            self.assertEqual(merger_arbitrage(c)["spread"]["considerationPerShare"]["exact"], {"numerator": str(value), "denominator": "1"})

    def test_stock_deal_without_acquirer_price_suspends(self):
        c = base(); c["market"]["acquirerPrice"] = None
        self.assertEqual(merger_arbitrage(c)["suspensionReasons"], ["acquirer_price_missing_for_stock_consideration"])

    def test_invalid_inputs(self):
        for mutate, code in [(lambda c: c.update(expectedCloseDate="2027-03-01"), "CLOSE_DATE_ORDER"),
                             (lambda c: c.update(discountFactorToClose="1.01"), "DISCOUNT_DOMAIN"),
                             (lambda c: c["termsVersions"][0].update(publishedDate="2027-01-09"), "PUBLICATION_BEFORE_EFFECTIVE"),
                             (lambda c: c["outcome"].update(labelDate="2027-04-01"), "OUTCOME_LABEL_DATE"),
                             (lambda c: c["termsVersions"][0]["stockConsideration"].update(type="cvr"), "UNSUPPORTED_CONSIDERATION")]:
            c = base(); mutate(c)
            with self.assertRaises(NumericalError) as ctx:
                merger_arbitrage(c)
            self.assertEqual(ctx.exception.code, code)

    def test_proof_required_is_blocked(self):
        c = base(); c["requestedAssurance"] = "proof_required"
        r = merger_arbitrage(c)
        self.assertEqual((r["computationStatus"], r["code"], r["experimentStatus"]), ("blocked", "UNSUPPORTED_CAPABILITY", "not_run"))


if __name__ == "__main__":
    unittest.main()
