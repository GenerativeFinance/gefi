"""GF-M56 currency carry and GF-M61 mergers: limits, costs and ties (#1236)."""

import copy
import math
import unittest
from fractions import Fraction as F

from gefi_quant.carry_trade import carry_trade
from gefi_quant.carry_trade_110 import carry_trade as carry_trade_110
from gefi_quant.cash import NumericalError
from gefi_quant.merger_arbitrage import merger_arbitrage
from gefi_quant.merger_outcome_eval import merger_outcome_eval
from test_carry_trade import config as carry
from test_carry_trade_accrual_boundary import config as accrual
from test_m61_merger_arbitrage import base as offer
from test_m61_merger_outcome_eval import base as history, deal


def changed(c, **parts):
    """A copy with values of its parts replaced."""
    c = copy.deepcopy(c)
    for part, values in parts.items():
        if isinstance(values, dict) and isinstance(c[part], dict):
            c[part].update(values)
        else:
            c[part] = values
    return c


def exact(row):
    return F(int(row["exact"]["numerator"]), int(row["exact"]["denominator"]))


class Refusals(unittest.TestCase):
    def refused(self, code, call, c, field=None):
        with self.assertRaises(NumericalError) as caught:
            call(c)
        self.assertEqual(caught.exception.code, code)
        if field:
            self.assertEqual(caught.exception.field, field)


class CarryLimits(Refusals):
    def level(self, **parts):
        """No interest and a forward at the spot of 100, so that only prices and costs count."""
        c = changed(carry(), quote={"baseRate": "0", "quoteRate": "0", "forwardOutright": "100"},
                    marks=[{"date": "2026-04-01", "spot": "100", "baseRate": "0", "quoteRate": "0"}])
        return changed(c, **parts)

    def test_requests(self):
        c, mark = carry(), carry()["marks"][0]
        for code, parts in [
            ("RATE_RANGE", {"quote": {"baseRate": "1.01"}}),
            ("QUOTE_DATES", {"quote": {"quotedOn": "2026-01-02"}}),
            ("QUOTE_DATES", {"quote": {"maturity": "2026-01-01"}}),
            ("INPUT_TYPE", {"position": {"hedged": "yes"}}),
            ("NEGATIVE_COST", {"position": {"entryCostBps": "-1"}}),
            ("MARK_COUNT", {"marks": [mark] * 2001}),
            ("MARK_DATES", {"marks": [mark, mark]}),
            ("SCENARIO_COUNT", {"scenarios": [c["scenarios"][1]] * 21}),
            ("VALUE_RANGE", {"scenarios": [{**c["scenarios"][1], "spotMove": "-1"}]}),
        ]:
            with self.subTest(code=code, parts=list(parts)):
                self.refused(code, carry_trade, changed(c, **parts))

    def test_the_entry_cost_is_a_loss_from_the_start(self):
        # 10 basis points of 100 million.
        found = carry_trade(self.level(position={"entryCostBps": "10"}))["realised"]
        self.assertEqual((found["maxDrawdown"], found["totalNetPnl"]), (100_000, -100_000))

    def test_the_costs_of_a_case(self):
        # Up 10%: 10 million, less 0.1% of 100 million and 0.2% of 110 million.
        case = {"id": "up", "spotMove": "0.1", "baseRateShiftBps": "0", "quoteRateShiftBps": "0", "volatilityMultiplier": "1"}
        c = self.level(position={"entryCostBps": "10", "exitCostBps": "20"}, scenarios=[case], minorDigits=2)
        found = carry_trade(c)["scenarios"][0]
        self.assertEqual((found["netPnl"], found["netPnlMinor"]), (9_680_000, "968000000"))

    def test_a_basis_at_the_tolerance(self):
        self.assertIs(carry_trade(self.level(quote={"forwardOutright": "100.01"}))["cip"]["withinTolerance"], True)

    def test_accrual_checks_at_the_limits(self):
        # A case that lowers the base rate by 90 points has no positive factor after 4,000 days.
        case = {"id": "low", "spotMove": "0", "baseRateShiftBps": "-9000", "quoteRateShiftBps": "0", "volatilityMultiplier": "1"}
        c = accrual("0", "0", 4000, scenarios=[case])
        c["quote"].update(asOf="2026-01-01", quotedOn="2025-12-31", maxQuoteAgeDays=1)
        self.refused("NONPOSITIVE_ACCRUAL_FACTOR", carry_trade_110, c)
        size = F(c["position"]["baseNotional"]) * F(c["quote"]["spot"]) / F(c["position"]["capitalQuote"])
        self.assertEqual(size.denominator, 1)
        c["position"]["maxLeverage"] = str(size)
        self.refused("NONPOSITIVE_ACCRUAL_FACTOR", carry_trade_110, c)
        self.refused("SCENARIO_COUNT", carry_trade_110, changed(c, scenarios=[case] * 21))

    def test_accrual_requests(self):
        c = accrual("-0.1", "0", 360)
        mark = {**c["marks"][0], "baseRate": "-0.1"}
        self.refused("MARK_COUNT", carry_trade_110, changed(c, marks=[mark] * 2001))
        self.refused("MARK_DATES", carry_trade_110, changed(c, marks=[{**mark, "date": "2045-01-01"}]))
        self.refused("DAY_COUNT", carry_trade_110, changed(c, dayCounts={"base": "30/360"}), "dayCounts")
        self.refused("QUOTE_DATES", carry_trade_110, changed(c, quote={"baseRate": "1", "maturity": "2020-01-01"}))

    def test_the_quoted_rate_is_checked_to_the_maturity(self):
        c = accrual("-0.1", "0", 3600)
        c["marks"] = [{**c["marks"][0], "date": "2026-01-02", "baseRate": "0"}]
        with self.assertRaisesRegex(NumericalError, "NONPOSITIVE_ACCRUAL_FACTOR: quote.baseRate@"):
            carry_trade_110(c)


class MergerLimits(Refusals):
    """Reference: 20 in cash and half a share at 60 is worth 50, for a price of 48; 38 if the deal fails."""

    def terms(self, *rows, **parts):
        first = offer()["termsVersions"][0]
        return changed(offer(), termsVersions=[{**first, **row} for row in rows], **parts)

    def failure(self, price, **parts):
        case = {**offer()["failureScenarios"][0], "targetFailurePrice": price}
        return merger_arbitrage(changed(offer(), failureScenarios=[case], **parts))["scenarios"][0]

    def test_requests(self):
        c = offer()
        first, case, event = c["termsVersions"][0], c["failureScenarios"][0], c["events"][0]
        collar = {"type": "fixed_value_collar", "stockValue": "30", "lowerAcquirerPrice": "50", "upperAcquirerPrice": "50"}
        later = {**first, "effectiveDate": "2027-01-20", "publishedDate": "2027-01-20"}
        for code, parts in [
            ("EMPTY_CONSIDERATION", {"termsVersions": [{**first, "cashPerShare": "0", "stockConsideration": None}]}),
            ("COLLAR_BOUNDS", {"termsVersions": [{**first, "stockConsideration": collar}]}),
            ("TERMS_LIMIT", {"termsVersions": [first] * 33}),
            ("DUPLICATE_ID", {"termsVersions": [first, later]}),
            ("AMBIGUOUS_TERMS_VERSION", {"termsVersions": [first, {**first, "id": "v2"}]}),
            ("CLOSE_DATE_ORDER", {"outsideDate": "2027-06-28"}),
            ("SCENARIO_LIMIT", {"failureScenarios": [case] * 17}),
            ("DUPLICATE_ID", {"failureScenarios": [case, case]}),
            ("EVENT_LIMIT", {"events": [event] * 257}),
            ("DUPLICATE_ID", {"events": [event, event]}),
            ("EVENT_KIND", {"events": [{**event, "kind": "rumour"}]}),
            ("OUTCOME_STATUS", {"outcome": {"status": "won", "labelDate": "2027-05-01"}}),
        ]:
            with self.subTest(code=code, parts=list(parts)):
                self.refused(code, merger_arbitrage, changed(c, **parts))

    def test_a_collar(self):
        # 30 in shares between prices of 50 and 70; above 70 the ratio stays at 30/70.
        collar = {"type": "fixed_value_collar", "stockValue": "30", "lowerAcquirerPrice": "50", "upperAcquirerPrice": "70"}

        def at(price):
            found = merger_arbitrage(self.terms({"stockConsideration": collar}, market={"acquirerPrice": price}))
            exposure = found["acquirerExposure"]["considerationSensitivityPerAcquirerPriceUnit"]
            return found["considerationRegime"], exact(found["spread"]["considerationPerShare"]), exact(exposure)

        self.assertEqual(at("50"), ("inside_collar_fixed_value", 50, 0))
        self.assertEqual(at("70"), ("inside_collar_fixed_value", 50, 0))
        self.assertEqual(at("100"), ("above_collar_fixed_ratio", 20 + F(300, 7), F(3, 7)))

    def test_which_terms_apply(self):
        today = {"id": "v2", "effectiveDate": "2027-03-01", "publishedDate": "2027-03-01"}
        self.assertEqual(merger_arbitrage(self.terms({}, today))["activeTermsId"], "v2")
        # The later terms apply, even if the earlier ones were published after them.
        rows = ({"publishedDate": "2027-02-20"}, {"id": "v2", "effectiveDate": "2027-02-01", "publishedDate": "2027-02-01"})
        self.assertEqual(merger_arbitrage(self.terms(*rows))["activeTermsId"], "v2")

    def test_ages_and_sources(self):
        # The terms are 50 days old.
        def reasons(**parts):
            return merger_arbitrage(changed(offer(), **parts))["suspensionReasons"]
        self.assertEqual((reasons(maxTermsAgeDays=50), reasons(maxTermsAgeDays=49)), ([], ["terms_stale"]))
        self.assertEqual(reasons(market={"quoteDate": "2027-02-26"}), [])  # 3 days, the limit
        self.assertEqual(reasons(market={"sourceId": None}), ["market_source_missing"])

    def test_events_and_outcomes_of_the_day_itself(self):
        def event(name, kind, when="2027-03-01"):
            return {"id": name, "date": when, "kind": kind, "sourceId": "s"}
        found = merger_arbitrage(changed(offer(), events=[event("b", "other"), event("a", "financing", "2027-02-01")]))
        self.assertEqual([e["id"] for e in found["timeline"]], ["a", "b"])
        for kind in ("completion", "withdrawal"):
            found = merger_arbitrage(changed(offer(), events=[event("x", kind)]))
            self.assertEqual(found["suspensionReasons"], ["deal_resolved_by_cutoff"])
        found = merger_arbitrage(changed(offer(), outcome={"status": "completed", "labelDate": "2027-03-01"}))
        self.assertEqual((found["suspensionReasons"], found["outcome"]["visibility"]), (["outcome_known_at_cutoff"], "known_at_cutoff"))

    def test_spread(self):
        found = merger_arbitrage(offer())["spread"]
        self.assertEqual(exact(found["stockValuePerShare"]), 30)
        # 2 of 48 over the 305 days to the last date.
        self.assertEqual(exact(found["annualisedSpreadToOutsideDate"]), F(1, 24) * F(365, 305))
        same = merger_arbitrage(changed(offer(), outsideDate="2027-06-29"))["spread"]
        self.assertEqual(same["daysToOutsideDate"], 120)

    def test_failure(self):
        found = self.failure("38", discountFactorToClose="1")
        self.assertEqual((exact(found["breakevenCompletionLevel"]), exact(found["downsidePercent"])), (F(5, 6), F(-5, 24)))
        self.assertIsNone(self.failure("50")["breakevenCompletionLevel"])
        # A failure worth 49 is above the price: no loss, and a level of -1.
        found = self.failure("49", discountFactorToClose="1")
        self.assertIsNone(found["upsideToDownsideRatio"])
        self.assertEqual((exact(found["breakevenCompletionLevel"]), found["breakevenInsideUnitInterval"]), (-1, False))
        found = self.failure("38", discountFactorToClose="1", market={"targetPrice": "52"})
        self.assertEqual((exact(found["breakevenCompletionLevel"]), found["breakevenInsideUnitInterval"]), (F(7, 6), False))


class OutcomeLimits(Refusals):
    def with_deal(self, index, **changes):
        c = history()
        c["deals"][index].update(changes)
        return c

    def test_requests(self):
        c = history()
        self.refused("PRIOR_DOMAIN", merger_outcome_eval, changed(c, baseRatePrior={"terminations": "0"}))
        for deals in (c["deals"][:1], c["deals"][:1] * 5001):
            self.refused("DEAL_LIMIT", merger_outcome_eval, changed(c, deals=deals))
        for wrong in ({"entryPrice": "0"}, {"completionValue": "-1"}, {"failureValue": "-1"}):
            self.refused("PRICE_DOMAIN", merger_outcome_eval, self.with_deal(0, **wrong))
        self.refused("OUTCOME_DOMAIN", merger_outcome_eval, self.with_deal(0, outcome="open"))

    def test_certain_forecasts_that_were_wrong(self):
        # Forecasts are kept 1e-12 away from 0 and 1.
        for index, forecast in ((0, "0"), (3, "1")):
            found = merger_outcome_eval(self.with_deal(index, forecast=forecast))
            self.assertAlmostEqual(found["deals"][index]["logLoss"], 12 * math.log(10), places=3)
        self.assertEqual(found["reliabilityTable"][1]["count"], 4)

    def test_groups(self):
        found = merger_outcome_eval(self.with_deal(1, forecast="0.5"))["reliabilityTable"]
        self.assertEqual([row["count"] for row in found], [1, 3])
        # The only forecast of the lower group is 0.3, for a deal that failed.
        self.assertEqual(exact(found[0]["gap"]), F(3, 10))

    def test_an_outcome_of_the_same_day_is_not_known(self):
        found = merger_outcome_eval(self.with_deal(2, forecastDate="2026-04-01"))["deals"][2]
        self.assertEqual((found["baselineHistoryCount"], exact(found["baselineForecast"])), (1, F(2, 3)))

    def test_deals_of_one_day_follow_their_names(self):
        rows = [deal(name, "2026-01-01", "0.5", "9", "10", "6", "2026-04-01", "completed") for name in ("B", "A")]
        self.assertEqual([d["dealId"] for d in merger_outcome_eval(changed(history(), deals=rows))["deals"]], ["A", "B"])

    def test_means(self):
        found = merger_outcome_eval(history())
        # The base rates are 1/2, 1/2, 3/4 and 3/4; the last deal failed.
        self.assertAlmostEqual(found["baselineLogLoss"], (math.log(2) * 2 + math.log(4 / 3) + math.log(4)) / 4, places=12)
        realised, expected = F(1, 9) + F(1, 4) + F(1, 19) - F(1, 4), F(1, 45) + 0 + F(1, 38) - F(1, 10)
        self.assertEqual(exact(found["meanRealisedMinusExpected"]), (realised - expected) / 4)


if __name__ == "__main__":
    unittest.main()
