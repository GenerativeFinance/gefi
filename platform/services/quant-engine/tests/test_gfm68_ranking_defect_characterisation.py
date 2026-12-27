"""Characterisation of the GF-M67/GF-M68 ranking defects reported in #180 (historical 1.0.0 behaviour).

These tests pin what the pinned producers do today:

- momentum-screener-1.0.0 (gefi_quant/momentum_screener.py)
- momentum-pit-availability-1.0.0 (gefi_quant/momentum_point_in_time.py)
- multifactor-ranking-1.0.0 (gefi_quant/multifactor_ranking.py)
- the shared helper gefi_quant/ranking_eval.py (quantile_spread)

A passing test here documents a defect; it does not endorse it. Each case carries a
policy label in POLICY:

- ``must_change``: a successor version must not produce this output (#180 acceptance);
- ``must_refuse``: a successor version must refuse this input with a named reason;
- ``unchanged``: control case; a successor version must give the same output.

No successor version exists and none is decided here. When an owner-approved successor
lands, its tests assert the policy label, while these tests keep proving that the 1.0.0
versions still reproduce their historical output (old results stay readable).

The vectors are small synthetic inputs rebuilt from the written descriptions in #180.
They are NOT the F01-F27 regression snapshot: they carry no F-IDs and no hashes, and
S08 owns the shared snapshot (#1241). Standard library only; the suite runs in well
under a second because packages/calc/src/cash-flow.test.ts also runs this directory
under a bare interpreter with a 90-second limit.

Decision packet: platform/evaluation/GFM67-GFM68-RANKING-DEFECT-PACKET.md.
"""
from copy import deepcopy
from itertools import permutations
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.momentum_point_in_time import VERSION as ADAPTER_VERSION, prepare
from gefi_quant.momentum_screener import VERSION as SCREENER_VERSION, momentum_screener
from gefi_quant.multifactor_ranking import VERSION as RANKING_VERSION, multifactor_ranking
from gefi_quant.ranking_eval import quantile_spread

# test name -> (issues, policy label, what a successor must do)
POLICY = {
    "test_direct_single_split_record": ("#180", "unchanged", "A 0 %, B first"),
    "test_direct_identical_split_row_twice": ("#180", "must_change", "A must not report +100 %: apply once or refuse with a named reason"),
    "test_direct_same_split_under_two_source_ids": ("#180", "must_change", "A must not report +100 %: apply once or refuse with a named reason"),
    "test_direct_conflicting_ratios_for_one_event": ("#180", "must_refuse", "same security and ex-date with different ratios is refused"),
    "test_prepared_single_split_record": ("#180", "unchanged", "A 0 %, B first"),
    "test_prepared_same_record_id_twice": ("#180", "unchanged", "stays refused as a duplicate record identity"),
    "test_prepared_same_split_under_two_record_ids": ("#180", "must_change", "A must not report +100 %: apply once or refuse with a named reason"),
    "test_prepared_conflicting_ratios_for_one_event": ("#180", "must_refuse", "same security and ex-date with different ratios is refused"),
    "test_screener_tied_scores_spread_depends_on_labels": ("#180", "must_change", "spread withheld with a reason when ties straddle a bucket boundary"),
    "test_screener_tied_scores_row_reversal_is_invariant": ("#180", "unchanged", "row reversal alone does not change the output"),
    "test_shared_quantile_spread_ties_follow_input_order": ("#179 #180", "must_change", "no spread value that depends on labels or input order for straddling ties"),
    "test_screener_negative_round_trip_cost_accepted": ("#180", "must_refuse", "negative roundTripCost refused"),
    "test_screener_positive_round_trip_cost": ("#180", "unchanged", "positive cost subtracted as today"),
    "test_direct_same_date_expectations_follow_row_order": ("#180", "must_change", "identical under row reversal, or refused as ambiguous"),
    "test_direct_same_date_announcements_follow_row_order": ("#180", "must_change", "identical under row reversal, or refused as ambiguous"),
    "test_prepared_equal_times_follow_record_id_spelling": ("#180", "must_change", "identical under identifier renaming, or refused as ambiguous"),
    "test_zero_market_index_start_close_raises_untyped_error": ("#180", "must_change", "typed refusal or an unavailable_* regime status, not ZeroDivisionError"),
    "test_multifactor_tied_scores_spread_depends_on_labels": ("#179", "must_change", "only if the GF-M67 owner agrees to the shared ranking_eval change"),
    "test_multifactor_negative_round_trip_cost_accepted": ("#179", "must_refuse", "only if the GF-M67 owner agrees; otherwise GF-M68 uses a separate function"),
}

AS_OF, CUTOFF = "2027-03-01", "2027-03-01T00:00:00Z"
ENGINE = {"lookbackDays": 365, "skipDays": 28, "priceToleranceDays": 3, "announcementLagDays": 1, "maxAnnouncementAgeDays": 120,
          "surpriseConvention": "standardised_by_dispersion", "topFraction": "0.5", "marketBearThreshold": "-0.1"}


def q(n, d=1):
    return {"numerator": str(n), "denominator": str(d)}


def px(sec, date, close):
    return {"securityId": sec, "date": date, "close": close}


def split(source_id, ratio="2", sec="A", ex_date="2026-09-01"):
    return {"securityId": sec, "exDate": ex_date, "splitRatio": ratio, "sourceId": source_id}


def screen(securities="AB", prices=None, actions=(), earnings=(), expectations=(), market=None, evaluation=None):
    """Direct-route config. Default prices: A 100 -> 50 (flat after a 2-for-1 split), B 100 -> 105."""
    if prices is None:
        prices = [px("A", "2026-03-01", "100"), px("A", "2027-02-01", "50"), px("B", "2026-03-01", "100"), px("B", "2027-02-01", "105")]
    return {"asOfDate": AS_OF, **{k: v for k, v in ENGINE.items() if k != "marketBearThreshold"},
            "securities": [{"id": s, "sector": "synthetic", "listedFrom": "2020-01-01", "delistDate": None} for s in securities],
            "prices": list(prices), "corporateActions": list(actions), "earnings": list(earnings), "expectations": list(expectations),
            "market": market, "evaluation": evaluation, "requestedAssurance": "none"}


def price_view(result):
    return {s["id"]: s["priceMomentum"]["exact"] for s in result["securities"]}, result["rankings"]["priceOnly"]


def record(rid, payload, published="2026-12-01T00:00:00Z", available=None):
    return {"recordId": rid, "publishedAt": published, "availableAt": available or published, "payload": payload}


def collections(actions=(), prices=None):
    """Prepared-route collections with the same economics as screen()."""
    if prices is None:
        prices = [record(f"px-{p['securityId']}-{p['date']}", p, f"{p['date']}T18:00:00Z")
                  for p in screen()["prices"]]
    return {"securities": [record(f"sec-{s}", {"id": s, "sector": "synthetic", "listedFrom": "2020-01-01", "delistDate": None},
                                  "2020-01-01T00:00:00Z") for s in "AB"],
            "prices": list(prices), "marketPrices": [], "corporateActions": list(actions), "earnings": [], "expectations": [], "delistings": []}


def prepared(cols):
    config, decisions = prepare(cols, CUTOFF, ENGINE)
    assert decisions["adapterVersion"] == ADAPTER_VERSION
    return momentum_screener(config), decisions


def split_record(rid, ratio="2"):
    return record(rid, split(rid, ratio), "2026-08-15T00:00:00Z")


def tied_evaluation(assignment, cost="0"):
    return {"forwardReturns": dict(zip("ABCD", assignment)), "buckets": 2, "roundTripCost": cost, "outcomeStartDate": "2027-03-02"}


def tied_screen(assignment, cost="0", reverse=False):
    """Four securities with identical price momentum (+10 %); no earnings data."""
    prices = [p for s in "ABCD" for p in (px(s, "2026-03-01", "100"), px(s, "2027-02-01", "110"))]
    c = screen("ABCD", prices=prices, evaluation=tied_evaluation(assignment, cost))
    if reverse:
        c["securities"].reverse(); c["prices"].reverse()
    return c


def tied_ranking(assignment, cost="0"):
    """GF-M67: four securities with identical factor values, so identical (degenerate z = 0) scores."""
    return {"asOfDate": AS_OF, "universe": [{"id": s, "sector": "synthetic", "eligibleFrom": "2020-01-01", "eligibleTo": None} for s in "ABCD"],
            "factors": [{"id": "value", "direction": "higher_better", "weight": "1"}], "weightsApprovedBy": "synthetic-policy-owner",
            "policy": {"winsorizeLowerQuantile": "0", "winsorizeUpperQuantile": "1", "standardization": "population_zscore", "sectorNeutral": False,
                       "minimumFactorCoverage": 1, "missingPolicy": "renormalize_available_weights", "maxObservationAgeDays": 365},
            "observations": [{"securityId": s, "factor": "value", "value": "5", "periodEnd": "2026-12-31", "publishedDate": "2027-01-15",
                              "sourceId": f"synthetic-{s}"} for s in "ABCD"],
            "evaluation": tied_evaluation(assignment, cost), "requestedAssurance": "none"}


ASSIGNMENTS = sorted(set(permutations(["0.1", "0.1", "-0.1", "-0.1"])))
EXPECTED_TIE_SPREAD = {("0.1", "0.1", "-0.1", "-0.1"): 0.2, ("-0.1", "-0.1", "0.1", "0.1"): -0.2}


class PolicyRegister(unittest.TestCase):
    def test_every_case_has_a_policy_label(self):
        cases = {name for cls in (SplitEvents, TiedScores, Costs, SameDateRecords, MarketRegime, MultifactorExposure)
                 for name in unittest.TestLoader().getTestCaseNames(cls)}
        self.assertEqual(cases, set(POLICY))
        self.assertEqual({p[1] for p in POLICY.values()}, {"must_change", "must_refuse", "unchanged"})

    def test_pinned_versions_are_the_historical_ones(self):
        self.assertEqual((SCREENER_VERSION, ADAPTER_VERSION, RANKING_VERSION),
                         ("momentum-screener-1.0.0", "momentum-pit-availability-1.0.0", "multifactor-ranking-1.0.0"))


class SplitEvents(unittest.TestCase):
    """#180 finding 1: the adjustment factor multiplies every split row received."""

    def assert_flat_a(self, result):
        self.assertEqual(price_view(result), ({"A": q(0), "B": q(1, 20)}, ["B", "A"]))

    def assert_doubled_a(self, result):
        self.assertEqual(price_view(result), ({"A": q(1), "B": q(1, 20)}, ["A", "B"]))
        self.assertEqual(result["computationStatus"], "computed_provisional")

    def test_direct_single_split_record(self):
        self.assert_flat_a(momentum_screener(screen(actions=[split("one")])))

    def test_direct_identical_split_row_twice(self):
        self.assert_doubled_a(momentum_screener(screen(actions=[split("one"), split("one")])))

    def test_direct_same_split_under_two_source_ids(self):
        self.assert_doubled_a(momentum_screener(screen(actions=[split("one"), split("vendorB")])))

    def test_direct_conflicting_ratios_for_one_event(self):
        # 2 and 3 for the same security and ex-date are multiplied: A start 100 / 6, end 50 -> +200 %.
        result = momentum_screener(screen(actions=[split("one", "2"), split("vendorB", "3")]))
        self.assertEqual(price_view(result), ({"A": q(2), "B": q(1, 20)}, ["A", "B"]))
        self.assertEqual(result["computationStatus"], "computed_provisional")

    def test_prepared_single_split_record(self):
        result, decisions = prepared(collections([split_record("one")]))
        self.assert_flat_a(result)
        self.assertIn("one", decisions["includedRecordIds"])

    def test_prepared_same_record_id_twice(self):
        with self.assertRaisesRegex(ValueError, "^Invalid or duplicate availability identity$"):
            prepare(collections([split_record("one"), split_record("one")]), CUTOFF, ENGINE)

    def test_prepared_same_split_under_two_record_ids(self):
        result, decisions = prepared(collections([split_record("one"), split_record("vendorB")]))
        self.assert_doubled_a(result)
        self.assertTrue({"one", "vendorB"} <= set(decisions["includedRecordIds"]))
        self.assertEqual(decisions["excluded"], [])

    def test_prepared_conflicting_ratios_for_one_event(self):
        result, decisions = prepared(collections([split_record("one", "2"), split_record("vendorB", "3")]))
        self.assertEqual(price_view(result), ({"A": q(2), "B": q(1, 20)}, ["A", "B"]))
        self.assertEqual(decisions["excluded"], [])


class TiedScores(unittest.TestCase):
    """#180 finding 2: tied scores straddling the bucket boundary are split by security-ID order."""

    def test_screener_tied_scores_spread_depends_on_labels(self):
        self.assertEqual(len(ASSIGNMENTS), 6)
        observed = {}
        for assignment in ASSIGNMENTS:
            ev = momentum_screener(tied_screen(assignment))["evaluation"]
            self.assertIsNone(ev["priceOnly"]["rankCorrelation"])  # correctly null for constant scores
            self.assertEqual(ev["priceOnly"]["quantiles"]["bucketSizes"], [2, 2])
            self.assertEqual(ev["surpriseOnly"], {"status": "insufficient_outcomes", "count": 0})
            observed[assignment] = ev["priceOnly"]["quantiles"]["topMinusBottom"]
        self.assertEqual(observed, {a: EXPECTED_TIE_SPREAD.get(a, 0.0) for a in ASSIGNMENTS})
        self.assertEqual(sorted(observed.values()), [-0.2, 0.0, 0.0, 0.0, 0.0, 0.2])

    def test_screener_tied_scores_row_reversal_is_invariant(self):
        for assignment in ASSIGNMENTS:
            self.assertEqual(momentum_screener(tied_screen(assignment))["evaluation"],
                             momentum_screener(tied_screen(assignment, reverse=True))["evaluation"])

    def test_shared_quantile_spread_ties_follow_input_order(self):
        scores = [1.0, 1.0, 1.0, 1.0]
        self.assertEqual(quantile_spread(scores, [0.1, 0.1, -0.1, -0.1], 2, 0.0)["topMinusBottom"], 0.2)
        self.assertEqual(quantile_spread(scores, [-0.1, -0.1, 0.1, 0.1], 2, 0.0)["topMinusBottom"], -0.2)
        self.assertEqual(quantile_spread(scores, [0.1, -0.1, 0.1, -0.1], 2, 0.0)["topMinusBottom"], 0.0)


class Costs(unittest.TestCase):
    """#180 finding 3: a negative roundTripCost is accepted and raises the net spread."""

    def test_screener_negative_round_trip_cost_accepted(self):
        quantiles = momentum_screener(tied_screen(("0.1", "-0.1", "0.1", "-0.1"), cost="-0.01"))["evaluation"]["priceOnly"]["quantiles"]
        self.assertEqual((quantiles["topMinusBottom"], quantiles["topMinusBottomAfterCost"]), (0.0, 0.01))

    def test_screener_positive_round_trip_cost(self):
        quantiles = momentum_screener(tied_screen(("0.1", "-0.1", "0.1", "-0.1"), cost="0.01"))["evaluation"]["priceOnly"]["quantiles"]
        self.assertEqual((quantiles["topMinusBottom"], quantiles["topMinusBottomAfterCost"]), (0.0, -0.01))


class SameDateRecords(unittest.TestCase):
    """#180 finding 3: same-date records are chosen by row order (direct) or record-ID spelling (prepared)."""

    @staticmethod
    def surprise(result):
        return {s["id"]: s["earningsSurprise"]["exact"] for s in result["securities"]}, result["rankings"]["surpriseOnly"]

    @staticmethod
    def earning(sec, actual, period="FY26Q4"):
        return {"securityId": sec, "fiscalPeriod": period, "announcementDate": "2027-02-10", "actualEps": actual, "sourceId": f"earn-{sec}-{period}"}

    @staticmethod
    def expectation(sec, consensus, source, period="FY26Q4"):
        return {"securityId": sec, "fiscalPeriod": period, "snapshotDate": "2027-02-01", "consensusEps": consensus, "dispersion": "0.1", "sourceId": source}

    def test_direct_same_date_expectations_follow_row_order(self):
        rows = [self.expectation("A", "0.9", "low"), self.expectation("A", "1.1", "high"), self.expectation("B", "1", "b")]
        earnings = [self.earning("A", "1"), self.earning("B", "1")]
        forward = self.surprise(momentum_screener(screen(earnings=earnings, expectations=rows)))
        backward = self.surprise(momentum_screener(screen(earnings=earnings, expectations=rows[::-1])))
        self.assertEqual(forward, ({"A": q(1), "B": q(0)}, ["A", "B"]))
        self.assertEqual(backward, ({"A": q(-1), "B": q(0)}, ["B", "A"]))

    def test_direct_same_date_announcements_follow_row_order(self):
        earnings = [self.earning("A", "1.1", "P1"), self.earning("A", "0.9", "P2"), self.earning("B", "1", "P1")]
        expectations = [self.expectation("A", "1", "a1", "P1"), self.expectation("A", "1", "a2", "P2"), self.expectation("B", "1", "b", "P1")]
        forward = momentum_screener(screen(earnings=earnings, expectations=expectations))
        backward = momentum_screener(screen(earnings=earnings[::-1], expectations=expectations))
        self.assertEqual(self.surprise(forward), ({"A": q(1), "B": q(0)}, ["A", "B"]))
        self.assertEqual(self.surprise(backward), ({"A": q(-1), "B": q(0)}, ["B", "A"]))
        self.assertEqual(forward["securities"][0]["surpriseSource"]["fiscalPeriod"], "P1")
        self.assertEqual(backward["securities"][0]["surpriseSource"]["fiscalPeriod"], "P2")

    def test_prepared_equal_times_follow_record_id_spelling(self):
        def run(high_id):
            same = "2027-02-01T18:00:00Z"
            prices = [record("px-A-start", px("A", "2026-03-01", "100"), "2026-03-01T18:00:00Z"),
                      record(high_id, px("A", "2027-02-01", "110"), same), record("low", px("A", "2027-02-01", "90"), same),
                      record("px-B-start", px("B", "2026-03-01", "100"), "2026-03-01T18:00:00Z"),
                      record("px-B-end", px("B", "2027-02-01", "105"), same)]
            result, decisions = prepared(collections(prices=prices))
            superseded = [r["recordId"] for r in decisions["excluded"] if r["reason"] == "superseded_available_revision"]
            return price_view(result), superseded
        self.assertEqual(run("high"), (({"A": q(-1, 10), "B": q(1, 20)}, ["B", "A"]), ["high"]))
        self.assertEqual(run("zHigh"), (({"A": q(1, 10), "B": q(1, 20)}, ["A", "B"]), ["low"]))


class MarketRegime(unittest.TestCase):
    """Untyped error on a zero market-index start close (momentum_screener.py, `ret = b[1] / a[1] - 1`)."""

    def test_zero_market_index_start_close_raises_untyped_error(self):
        market = {"indexId": "synthetic-index", "bearThreshold": "-0.1",
                  "prices": [{"date": "2026-03-01", "close": "0"}, {"date": "2027-02-01", "close": "800"}]}
        with self.assertRaises(ZeroDivisionError) as caught:
            momentum_screener(screen(market=market))
        self.assertNotIsInstance(caught.exception, NumericalError)
        ok = deepcopy(market); ok["prices"][0]["close"] = "1000"
        self.assertEqual(momentum_screener(screen(market=ok))["crashRegime"]["marketLookbackReturn"]["exact"], q(-1, 5))


class MultifactorExposure(unittest.TestCase):
    """GF-M67 calls the same quantile_spread, so the tie and cost defects reach multifactor-ranking-1.0.0 too."""

    def test_multifactor_tied_scores_spread_depends_on_labels(self):
        observed = {}
        for assignment in ASSIGNMENTS:
            result = multifactor_ranking(tied_ranking(assignment))
            self.assertEqual(result["tieGroups"], [["A", "B", "C", "D"]])
            self.assertEqual([r["rank"] for r in result["ranking"]], [1, 1, 1, 1])
            self.assertIsNone(result["evaluation"]["rankInformationCoefficient"])
            observed[assignment] = result["evaluation"]["quantiles"]["topMinusBottom"]
        self.assertEqual(observed, {a: EXPECTED_TIE_SPREAD.get(a, 0.0) for a in ASSIGNMENTS})

    def test_multifactor_negative_round_trip_cost_accepted(self):
        quantiles = multifactor_ranking(tied_ranking(("0.1", "-0.1", "0.1", "-0.1"), cost="-0.01"))["evaluation"]["quantiles"]
        self.assertEqual((quantiles["topMinusBottom"], quantiles["topMinusBottomAfterCost"]), (0.0, 0.01))


if __name__ == "__main__":
    unittest.main()
