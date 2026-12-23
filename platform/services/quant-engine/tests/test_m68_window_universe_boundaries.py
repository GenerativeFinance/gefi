"""GF-M68 (#180, S10-T12): lookback/skip window edges, listing/delisting boundaries and chronological universe consistency.

Every expected value below is derived by hand from the documented rule of momentum-screener-1.0.0:
start = asOf - lookbackDays, endInclusive = asOf - skipDays; each boundary uses the last close dated on or
before it, provided that close is at most priceToleranceDays before the boundary; a security is excluded as
delisted_by_as_of when delistDate <= asOf and as insufficient_listing_history when listedFrom > start; evaluation
outcomes must start strictly after asOf.

Observation tests (class names ending in Observations) pin the producer's actual 1.0.0 behaviour. They describe
it; they do not endorse it. Split, tie, same-date earnings/expectation and zero-index-close defects are
characterised elsewhere (ranking defect characterisation) and are deliberately not repeated here.
"""
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
from fractions import Fraction
import json
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.momentum_point_in_time import instant
from gefi_quant.momentum_screener import momentum_screener

AS_OF = date(2027, 3, 1)
# lookback 10, skip 2  =>  start 2027-02-19, endInclusive 2027-02-27; tolerance 2 days.


def iso(d):
    return d.isoformat()


def px(sec, when, close):
    return {"securityId": sec, "date": when, "close": close}


def sec(sid, listed="2020-01-01", delist=None, sector="s"):
    return {"id": sid, "sector": sector, "listedFrom": listed, "delistDate": delist}


def cfg(prices=(), securities=None, **overrides):
    c = {"asOfDate": "2027-03-01", "lookbackDays": 10, "skipDays": 2, "priceToleranceDays": 2, "announcementLagDays": 0,
         "maxAnnouncementAgeDays": 30, "surpriseConvention": "standardised_by_dispersion",
         "securities": securities if securities is not None else [sec("P"), sec("Q")],
         "prices": list(prices), "corporateActions": [], "earnings": [], "expectations": [], "market": None,
         "topFraction": "1", "evaluation": None, "requestedAssurance": "none"}
    c.update(overrides)
    return c


def row(result, sid):
    return next((r for r in result["securities"] if r["id"] == sid), None)


def reason(result, sid):
    return next((e["reason"] for e in result["excluded"] if e["id"] == sid), None)


def exact(result, sid):
    r = row(result, sid)["priceMomentum"]["exact"]
    return Fraction(int(r["numerator"]), int(r["denominator"]))


def canonical(result):
    """Output bytes without the fields that necessarily echo the (different) input: `input` and its hash."""
    stripped = {k: v for k, v in result.items() if k not in ("input", "configurationSha256")}
    return json.dumps(stripped, sort_keys=True, separators=(",", ":")).encode()


def error_code(c):
    try:
        momentum_screener(c)
    except NumericalError as e:
        return e.code, e.field
    return None


class WindowEdgeTests(unittest.TestCase):
    def test_window_is_documented_dates(self):
        self.assertEqual(momentum_screener(cfg())["window"],
                         {"start": "2027-02-19", "endInclusive": "2027-02-27", "lookbackDays": 10, "skipDays": 2})

    def test_closes_exactly_on_both_boundaries_are_used(self):
        # 120/100 - 1 = 1/5; the 02-20 and 02-26 closes inside the window are not boundary closes.
        r = momentum_screener(cfg([px("P", "2027-02-19", "100"), px("P", "2027-02-20", "1"), px("P", "2027-02-26", "1"),
                                   px("P", "2027-02-27", "120")]))
        self.assertEqual(exact(r, "P"), Fraction(1, 5))
        self.assertEqual(row(r, "P")["priceWindow"], {"startPriceDate": "2027-02-19", "endPriceDate": "2027-02-27"})

    def test_close_one_day_after_each_boundary_is_never_used(self):
        # 02-20 is after the start and 02-28 is after the end (inside the skip): both ignored as boundary closes.
        r = momentum_screener(cfg([px("P", "2027-02-18", "80"), px("P", "2027-02-20", "999"), px("P", "2027-02-26", "100"),
                                   px("P", "2027-02-28", "999")]))
        self.assertEqual(row(r, "P")["priceWindow"], {"startPriceDate": "2027-02-18", "endPriceDate": "2027-02-26"})
        self.assertEqual(exact(r, "P"), Fraction(100, 80) - 1)  # = 1/4

    def test_no_forward_fill_at_start(self):
        # Only a close one day after the start exists: the start boundary is missing, not filled forward.
        r = momentum_screener(cfg([px("P", "2027-02-20", "100"), px("P", "2027-02-27", "120")]))
        self.assertIsNone(row(r, "P"))
        self.assertEqual(reason(r, "P"), "missing_boundary_price")

    def test_tolerance_exactly_vs_one_more_day_at_start(self):
        end = px("P", "2027-02-27", "110")
        ok = momentum_screener(cfg([px("P", "2027-02-17", "100"), end]))  # 2 days before 02-19
        self.assertEqual(row(ok, "P")["priceWindow"]["startPriceDate"], "2027-02-17")
        self.assertEqual(exact(ok, "P"), Fraction(1, 10))
        stale = momentum_screener(cfg([px("P", "2027-02-16", "100"), end]))  # 3 days before 02-19
        self.assertEqual(reason(stale, "P"), "missing_boundary_price")

    def test_tolerance_exactly_vs_one_more_day_at_end(self):
        start = px("P", "2027-02-19", "100")
        ok = momentum_screener(cfg([start, px("P", "2027-02-25", "90")]))  # 2 days before 02-27
        self.assertEqual(row(ok, "P")["priceWindow"]["endPriceDate"], "2027-02-25")
        self.assertEqual(exact(ok, "P"), Fraction(-1, 10))
        stale = momentum_screener(cfg([start, px("P", "2027-02-24", "90")]))  # 3 days before 02-27
        self.assertEqual(reason(stale, "P"), "missing_boundary_price")

    def test_zero_tolerance_requires_exact_boundary_dates(self):
        prices = [px("P", "2027-02-18", "100"), px("P", "2027-02-27", "120"),
                  px("Q", "2027-02-19", "100"), px("Q", "2027-02-27", "120")]
        r = momentum_screener(cfg(prices, priceToleranceDays=0))
        self.assertEqual(reason(r, "P"), "missing_boundary_price")
        self.assertEqual(exact(r, "Q"), Fraction(1, 5))

    def test_exact_fraction_return_and_float_value(self):
        r = momentum_screener(cfg([px("P", "2027-02-19", "123.456"), px("P", "2027-02-27", "130.000001")]))
        expected = Fraction("130.000001") / Fraction("123.456") - 1  # = 6544001/123456000
        self.assertEqual(expected, Fraction(6544001, 123456000))
        self.assertEqual(exact(r, "P"), expected)
        self.assertEqual(row(r, "P")["priceMomentum"]["value"], float(expected))


class SkipBoundaryTests(unittest.TestCase):
    def test_skip_zero_uses_close_on_as_of(self):
        r = momentum_screener(cfg([px("P", "2027-02-19", "100"), px("P", "2027-02-27", "1"), px("P", "2027-03-01", "150")], skipDays=0))
        self.assertEqual(r["window"]["endInclusive"], "2027-03-01")
        self.assertEqual(row(r, "P")["priceWindow"]["endPriceDate"], "2027-03-01")
        self.assertEqual(exact(r, "P"), Fraction(1, 2))

    def test_skip_lookback_minus_one_is_a_one_day_window(self):
        r = momentum_screener(cfg([px("P", "2027-02-19", "100"), px("P", "2027-02-20", "101")], skipDays=9))
        self.assertEqual((r["window"]["start"], r["window"]["endInclusive"]), ("2027-02-19", "2027-02-20"))
        self.assertEqual(exact(r, "P"), Fraction(1, 100))

    def test_skip_at_or_above_lookback_and_negative_skip_refused(self):
        for skip in (10, 11, -1):
            self.assertEqual(error_code(cfg(skipDays=skip)), ("INVALID_INTEGER", "skipDays"))
        self.assertEqual(error_code(cfg(lookbackDays=1, skipDays=0)), ("INVALID_INTEGER", "lookbackDays"))


class SkipBoundaryObservations(unittest.TestCase):
    def test_one_close_can_serve_both_boundaries(self):
        """Observation: with lookback 2, skip 1, tolerance 2 a single close dated 2027-02-26 (one day before the
        window start 2027-02-27) satisfies both boundaries, so a zero momentum is reported from one observation
        that lies outside the window, instead of missing_boundary_price."""
        r = momentum_screener(cfg([px("P", "2027-02-26", "100")], lookbackDays=2, skipDays=1))
        self.assertEqual(row(r, "P")["priceWindow"], {"startPriceDate": "2027-02-26", "endPriceDate": "2027-02-26"})
        self.assertEqual(exact(r, "P"), 0)


class ListingBoundaryTests(unittest.TestCase):
    PRICES = [px(s, d, c) for s in ("P", "Q") for d, c in (("2027-02-19", "100"), ("2027-02-27", "110"))]

    def test_listed_on_window_start_is_eligible(self):
        r = momentum_screener(cfg(self.PRICES, [sec("P", listed="2027-02-19"), sec("Q")]))
        self.assertEqual(exact(r, "P"), Fraction(1, 10))
        self.assertIsNone(reason(r, "P"))

    def test_listed_one_day_after_window_start_is_insufficient(self):
        r = momentum_screener(cfg(self.PRICES, [sec("P", listed="2027-02-20"), sec("Q")]))
        self.assertIsNone(row(r, "P"))
        self.assertEqual(reason(r, "P"), "insufficient_listing_history")
        self.assertEqual(r["coverage"]["universe"], 1)


class ListingBoundaryObservations(unittest.TestCase):
    def test_pre_listing_close_is_used_as_start_price(self):
        """Observation: listedFrom 2027-02-19 equals the window start, there is no close on 02-19, and a close dated
        02-18 (before the listing date, within tolerance) is used as the start price. listedFrom is not applied to
        price rows."""
        r = momentum_screener(cfg([px("P", "2027-02-18", "50"), px("P", "2027-02-27", "100")], [sec("P", listed="2027-02-19"), sec("Q")]))
        self.assertEqual(row(r, "P")["priceWindow"]["startPriceDate"], "2027-02-18")
        self.assertEqual(exact(r, "P"), 1)


class DelistingBoundaryTests(unittest.TestCase):
    PRICES = [px(s, d, c) for s in ("P", "Q") for d, c in (("2027-02-19", "100"), ("2027-02-27", "110"))]

    def test_delist_on_as_of_is_excluded(self):
        r = momentum_screener(cfg(self.PRICES, [sec("P", delist="2027-03-01"), sec("Q")]))
        self.assertEqual(reason(r, "P"), "delisted_by_as_of")
        self.assertNotIn("P", r["rankings"]["priceOnly"])

    def test_delist_one_day_before_as_of_is_excluded(self):
        r = momentum_screener(cfg(self.PRICES, [sec("P", delist="2027-02-28"), sec("Q")]))
        self.assertEqual(reason(r, "P"), "delisted_by_as_of")

    def test_delist_one_day_after_as_of_is_ranked(self):
        r = momentum_screener(cfg(self.PRICES, [sec("P", delist="2027-03-02"), sec("Q")]))
        self.assertEqual(exact(r, "P"), Fraction(1, 10))
        self.assertIn("P", r["rankings"]["priceOnly"])

    def test_rows_after_delisting_are_ignored(self):
        # Delisted on 02-25 (<= asOf): post-delisting rows inside the window and on asOf change nothing.
        securities = [sec("P", delist="2027-02-25"), sec("Q")]
        clean = momentum_screener(cfg(self.PRICES, securities, skipDays=0))
        ghost = momentum_screener(cfg(self.PRICES + [px("P", "2027-02-26", "5"), px("P", "2027-03-01", "1")], securities, skipDays=0))
        self.assertEqual(reason(ghost, "P"), "delisted_by_as_of")
        self.assertEqual(canonical(clean), canonical(ghost))
        # Delisted after asOf: rows after the delisting date are also after asOf and are invisible.
        securities = [sec("P", delist="2027-03-02"), sec("Q")]
        clean = momentum_screener(cfg(self.PRICES, securities))
        ghost = momentum_screener(cfg(self.PRICES + [px("P", "2027-03-03", "5")], securities))
        self.assertEqual(canonical(clean), canonical(ghost))


class OutcomeBoundaryTests(unittest.TestCase):
    def evaluation(self, start):
        return {"forwardReturns": {"P": "0.1", "Q": "0"}, "buckets": 2, "roundTripCost": "0", "outcomeStartDate": start}

    def test_outcome_start_on_or_before_as_of_refused(self):
        for start in ("2027-03-01", "2027-02-28"):
            self.assertEqual(error_code(cfg(evaluation=self.evaluation(start))), ("OUTCOME_NOT_AFTER_AS_OF", "evaluation.outcomeStartDate"))

    def test_outcome_start_one_day_after_as_of_accepted(self):
        prices = [px(s, d, c) for s in ("P", "Q") for d, c in (("2027-02-19", "100"), ("2027-02-27", "110"))]
        e = momentum_screener(cfg(prices, evaluation=self.evaluation("2027-03-02")))["evaluation"]
        self.assertEqual(e["status"], "diagnostic_single_cross_section_not_walk_forward_study")
        self.assertEqual(e["priceOnly"], {"status": "insufficient_outcomes", "count": 2})


# Chronological panel: daily closes 2027-02-10 (n = 0) .. 2027-03-31 (n = 49).
# A = 100 + n, B = 200 - n, X = 50 + 2n (delists 2027-03-06, ghost rows continue), Y = 30 + n from listing 2027-03-05 (n = 23).
PANEL_START = date(2027, 2, 10)
X_DELIST, Y_LISTED = date(2027, 3, 6), date(2027, 3, 5)
D1, D2, D3 = date(2027, 3, 1), date(2027, 3, 11), date(2027, 3, 21)


def panel_prices(through=None):
    rows = []
    for n in range(50):
        d = PANEL_START + timedelta(days=n)
        if through is not None and d > through:
            continue
        rows += [px("A", iso(d), str(100 + n)), px("B", iso(d), str(200 - n)), px("X", iso(d), str(50 + 2 * n))]
        if d >= Y_LISTED:
            rows.append(px("Y", iso(d), str(30 + n)))
    return rows


def panel(as_of, through=None, x_delist=iso(X_DELIST), include_y=True):
    securities = [sec("A"), sec("B"), sec("X", delist=x_delist)] + ([sec("Y", listed=iso(Y_LISTED))] if include_y else [])
    return cfg(panel_prices(through), securities, asOfDate=iso(as_of))


class ChronologicalUniverseTests(unittest.TestCase):
    def test_hand_derived_values_at_three_rebalances(self):
        r1, r2, r3 = (momentum_screener(panel(d)) for d in (D1, D2, D3))
        # d1: window 02-19 (n=9) .. 02-27 (n=17).
        self.assertEqual({s: exact(r1, s) for s in ("A", "B", "X")}, {"A": Fraction(8, 109), "B": Fraction(-8, 191), "X": Fraction(4, 17)})
        self.assertEqual(reason(r1, "Y"), "insufficient_listing_history")
        # d2: window 03-01 (n=19) .. 03-09 (n=27); X delisted on 03-06, Y listed after 03-01.
        self.assertEqual({s: exact(r2, s) for s in ("A", "B")}, {"A": Fraction(8, 119), "B": Fraction(-8, 181)})
        self.assertEqual((reason(r2, "X"), reason(r2, "Y")), ("delisted_by_as_of", "insufficient_listing_history"))
        # d3: window 03-11 (n=29) .. 03-19 (n=37); Y listed 03-05 <= 03-11: 67/59 - 1.
        self.assertEqual({s: exact(r3, s) for s in ("A", "B", "Y")}, {"A": Fraction(8, 129), "B": Fraction(-8, 171), "Y": Fraction(8, 59)})
        self.assertEqual(reason(r3, "X"), "delisted_by_as_of")
        self.assertEqual([r["rankings"]["priceOnly"] for r in (r1, r2, r3)], [["X", "A", "B"], ["A", "B"], ["Y", "A", "B"]])

    def test_daily_sweep_universe_membership(self):
        d = D1
        while d <= D3:
            r = momentum_screener(panel(d))
            ranked = set(r["rankings"]["priceOnly"])
            self.assertEqual("X" in ranked, d < X_DELIST, d)
            self.assertEqual("Y" in ranked, Y_LISTED <= d - timedelta(days=10), d)
            self.assertTrue({"A", "B"} <= ranked, d)
            d += timedelta(days=1)

    def test_truncation_invariance_byte_identical(self):
        for as_of in (D1, D2, D3):
            full = momentum_screener(panel(as_of))
            cut = momentum_screener(panel(as_of, through=as_of))
            self.assertNotEqual(full["configurationSha256"], cut["configurationSha256"])  # inputs differ, so the echo must
            self.assertEqual(canonical(full), canonical(cut), as_of)

    def test_future_delisting_notice_does_not_change_earlier_rebalance(self):
        known = momentum_screener(panel(D1, through=D1))
        unknown = momentum_screener(panel(D1, through=D1, x_delist=None))
        self.assertEqual(canonical(known), canonical(unknown))

    def test_later_rebalance_does_not_mutate_earlier_result(self):
        c1 = panel(D1)
        first = canonical(momentum_screener(c1))
        momentum_screener(panel(D2)); momentum_screener(panel(D3))
        self.assertEqual(canonical(momentum_screener(c1)), first)
        self.assertEqual(c1, panel(D1))


class ChronologicalUniverseObservations(unittest.TestCase):
    def test_not_yet_listed_security_appears_in_excluded(self):
        """Observation: at d1 = 2027-03-01, security Y listed on 2027-03-05 (after asOf) is reported as
        {"id": "Y", "reason": "insufficient_listing_history"}. Its existence is therefore visible in a result dated
        before it listed; removing Y changes only the `excluded` list."""
        with_y = momentum_screener(panel(D1, through=D1))
        without_y = momentum_screener(panel(D1, through=D1, include_y=False))
        self.assertIn({"id": "Y", "reason": "insufficient_listing_history"}, with_y["excluded"])
        with_y["excluded"].remove({"id": "Y", "reason": "insufficient_listing_history"})
        self.assertEqual(canonical(with_y), canonical(without_y))

    def test_invalid_future_price_fails_an_earlier_run(self):
        """Observation: rows after asOf are invisible to the computation, but they are validated first. A close of
        "0" dated 2027-03-05 makes the 2027-03-01 run raise PRICE_DOMAIN, although truncating the panel at asOf
        computes normally."""
        c = panel(D1, through=D1)
        c["prices"].append(px("A", "2027-03-05", "0"))
        self.assertEqual(error_code(c), ("PRICE_DOMAIN", "prices.close"))
        self.assertIsNone(error_code(panel(D1, through=D1)))


class DateTypeAdversarialObservations(unittest.TestCase):
    PRICES = [px(s, d, c) for s in ("P", "Q") for d, c in (("2027-02-19", "100"), ("2027-02-27", "110"))]

    def test_date_objects_rejected_before_field_validation(self):
        """Observation: a datetime.date anywhere in the config fails JSON hashing first, so the error is
        INVALID_JSON_INPUT on field "config", not INVALID_DATE on the offending field."""
        self.assertEqual(error_code(cfg(self.PRICES, asOfDate=AS_OF)), ("INVALID_JSON_INPUT", "config"))
        prices = deepcopy(self.PRICES); prices[0]["date"] = date(2027, 2, 19)
        self.assertEqual(error_code(cfg(prices)), ("INVALID_JSON_INPUT", "config"))
        self.assertEqual(error_code(cfg(self.PRICES, asOfDate=datetime(2027, 3, 1, tzinfo=timezone.utc))), ("INVALID_JSON_INPUT", "config"))

    def test_timestamp_and_malformed_date_strings_rejected(self):
        for value in ("2027-03-01T00:00:00Z", "2027-03-01T23:30:00-05:00", "2027-03-01T00:30:00+01:00", "2027-03-01 00:00",
                      "2027-3-1", "2027-02-30", "20270301", " 2027-03-01"):
            self.assertEqual(error_code(cfg(self.PRICES, asOfDate=value)), ("INVALID_DATE", "asOfDate"), value)
            prices = deepcopy(self.PRICES); prices[0]["date"] = value
            self.assertEqual(error_code(cfg(prices)), ("INVALID_DATE", "prices.date"), value)

    def test_availability_instant_accepts_only_utc_z(self):
        self.assertEqual(instant("2027-03-01T23:30:00Z"), datetime(2027, 3, 1, 23, 30, tzinfo=timezone.utc))
        for value in ("2027-03-01T23:30:00+00:00", "2027-03-01T18:30:00-05:00", "2027-03-02T00:30:00+01:00", "2027-03-01", "2027-03-01T23:30Z"):
            with self.assertRaises(ValueError, msg=value):
                instant(value)

    def test_price_row_order_is_irrelevant(self):
        prices = self.PRICES + [px("P", "2027-02-23", "105"), px("Q", "2027-02-21", "90")]
        forward = momentum_screener(cfg(prices))
        backward = momentum_screener(cfg(list(reversed(prices))))
        self.assertEqual(canonical(forward), canonical(backward))

    def test_security_order_changes_excluded_order_only(self):
        """Observation: `securities` rows and rankings are sorted by id, but `excluded` follows input order."""
        securities = [sec("P"), sec("Q"), sec("R", delist="2027-01-01"), sec("S", delist="2027-01-01")]
        a = momentum_screener(cfg(self.PRICES, securities))
        b = momentum_screener(cfg(self.PRICES, list(reversed(securities))))
        self.assertEqual([e["id"] for e in a["excluded"]], ["R", "S"])
        self.assertEqual([e["id"] for e in b["excluded"]], ["S", "R"])
        self.assertEqual(a["securities"], b["securities"])

    def test_duplicate_price_dates(self):
        """Observation: an identical duplicate row on or before asOf raises DUPLICATE_PRICE; a duplicate dated after
        asOf (even with conflicting closes) is skipped without error."""
        self.assertEqual(error_code(cfg(self.PRICES + [px("P", "2027-02-19", "100")])), ("DUPLICATE_PRICE", "prices"))
        self.assertEqual(error_code(cfg(self.PRICES + [px("P", "2027-03-01", "1"), px("P", "2027-03-01", "1")], skipDays=0)), ("DUPLICATE_PRICE", "prices"))
        self.assertIsNone(error_code(cfg(self.PRICES + [px("P", "2027-03-02", "1"), px("P", "2027-03-02", "2")])))

    def test_unknown_security_prices_are_silently_ignored(self):
        """Observation: price rows for an id absent from `securities` produce no error and no output."""
        a = momentum_screener(cfg(self.PRICES))
        b = momentum_screener(cfg(self.PRICES + [px("ZZ", "2027-02-19", "1"), px("ZZ", "2027-02-27", "2")]))
        self.assertEqual(canonical(a), canonical(b))

    def market(self, prices):
        return {"indexId": "idx", "bearThreshold": "0", "prices": [{"date": d, "close": c} for d, c in prices]}

    def test_market_duplicate_dates_pick_highest_close(self):
        """Observation: unlike stock prices, duplicate market-index dates are accepted. Rows are sorted as
        (date, close) tuples, so the higher close on the duplicated start date (10, not 5) is used in either row
        order: 6/10 - 1 = -2/5."""
        for order in ((("2027-02-19", "10"), ("2027-02-19", "5")), (("2027-02-19", "5"), ("2027-02-19", "10"))):
            regime = momentum_screener(cfg(self.PRICES, market=self.market(order + (("2027-02-27", "6"),))))["crashRegime"]
            self.assertEqual(regime["marketLookbackReturn"]["exact"], {"numerator": "-2", "denominator": "5"})

    def test_market_future_close_not_validated_and_negative_close_accepted(self):
        """Observation: a market row after asOf with close "bad" is accepted (only its date is parsed), whereas a
        stock row after asOf is fully validated; a negative index close "-6" is accepted and yields -6/10 - 1 = -8/5."""
        ok = momentum_screener(cfg(self.PRICES, market=self.market((("2027-02-19", "10"), ("2027-02-27", "6"), ("2027-03-09", "bad")))))
        self.assertEqual(ok["crashRegime"]["status"], "computed")
        neg = momentum_screener(cfg(self.PRICES, market=self.market((("2027-02-19", "10"), ("2027-02-27", "-6")))))
        self.assertEqual(neg["crashRegime"]["marketLookbackReturn"]["exact"], {"numerator": "-8", "denominator": "5"})


if __name__ == "__main__":
    unittest.main()
