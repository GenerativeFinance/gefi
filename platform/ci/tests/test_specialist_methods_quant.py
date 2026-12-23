"""Quant specialist methods (#1652), against published values, exact bounds and the #1642 and #1644 oracles."""
from datetime import datetime, timedelta
from decimal import Decimal
from fractions import Fraction as F
import itertools
import random
import unittest

import int08_derivatives_oracle as options
import int08_pit_backtest_oracle as pit

from intelligence.local_runtime.common import Refusal, canonical
from intelligence.specialist_methods import quant as q


def value(raw):
    return None if raw is None else F(int(raw["numerator"]), int(raw["denominator"]))


def option(kind="call", forward="100", strike="100", discount="1", years="1", **rest):
    return {"currency": "USD", "option_kind": kind, "forward_minor": forward, "strike_minor": strike,
            "discount": discount, "years": years, **rest}


def stamp(day):
    return (datetime(2025, 1, 1) + timedelta(days=day)).strftime("%Y-%m-%dT00:00:00Z")


def record(series, period, revision, published, available, amount):
    return {"series": series, "period_end": stamp(period), "revision": revision, "published_at": stamp(published),
            "available_at": stamp(available), "value": amount}


class Case(unittest.TestCase):
    def refuses(self, reason, method, args):
        with self.assertRaises(Refusal) as caught:
            method(args)
        self.assertEqual(caught.exception.reason, reason)


class PricingTests(Case):
    def price(self, **kwargs):
        result = q.option_price(option(**kwargs))
        canonical(result)
        return value(result["price"])

    def test_at_the_money_price_from_the_normal_table(self):
        # F = K = 100, D = T = 1, vol 0.2: 100 * (2 N(0.1) - 1), and N(0.1) = 0.539827837277 in standard tables.
        self.assertAlmostEqual(float(self.price(volatility="0.2")), 100 * (2 * 0.539827837277 - 1), places=9)

    def test_price_matches_the_independent_decimal_oracle(self):
        grid = itertools.product(("call", "put"), ("60", "100", "250"), ("80", "100.5"), ("0.9", "1.02"), ("0.02", "3"), ("0.01", "0.35", "4"))
        for kind, f, k, d, t, vol in grid:
            want = options.black76_price_decimal(*map(Decimal, (f, k, d, t, vol)), kind)
            got = self.price(kind=kind, forward=f, strike=k, discount=d, years=t, volatility=vol)
            self.assertLessEqual(abs(got - F(want)), F(1, 10**12), (kind, f, k, d, t, vol))

    def test_parity_bounds_and_monotonicity(self):
        for f, k, d, t in itertools.product(("50", "100", "101"), ("100", "300"), ("0.95", "1.1"), ("0.1", "10")):
            shared = {"forward": f, "strike": k, "discount": d, "years": t}
            last = {"call": F(-1), "put": F(-1)}
            for vol in ("0", "0.05", "0.5", "2"):
                call, put = (self.price(kind=kind, volatility=vol, **shared) for kind in ("call", "put"))
                self.assertLessEqual(abs(call - put - F(d) * (F(f) - F(k))), F(2, 10**12))
                for kind, price in (("call", call), ("put", put)):
                    result = q.option_price(option(kind, f, k, d, t, volatility=vol))
                    self.assertLessEqual(value(result["lower_bound"]) - F(1, 10**12), price)
                    self.assertLessEqual(price, value(result["upper_bound"]) + F(1, 10**12))
                    self.assertGreaterEqual(price, last[kind])
                    last[kind] = price

    def test_zero_volatility_and_expiry_are_exactly_intrinsic(self):
        for zero in ({"volatility": "0"}, {"volatility": "0.4", "years": "0"}):
            self.assertEqual(self.price(forward="105", discount="0.96", **zero), F("4.8"))
            self.assertEqual(self.price(kind="put", forward="105", discount="0.96", **zero), 0)

    def test_inputs_outside_the_profile_refuse(self):
        for change, reason in (({"forward": "0"}, "option_inputs_outside_profile"), ({"discount": "-1"}, "option_inputs_outside_profile"),
                               ({"years": "101"}, "option_inputs_outside_profile"), ({"volatility": "-0.1"}, "volatility_outside_profile"),
                               ({"volatility": 0.2}, "exact_decimal_required"), ({"kind": "digital"}, "option_kind_invalid"),
                               ({"model": "heston"}, "input_shape_invalid")):
            with self.subTest(reason=reason, change=str(change)):
                self.refuses(reason, q.option_price, option(**{"volatility": "0.2", **change}))


class CalibrationTests(Case):
    def test_calibration_recovers_the_volatility_that_made_the_quote(self):
        for kind, k, vol, years in itertools.product(("call", "put"), ("80", "100", "130"), ("0.15", "0.8"), ("0.25", "2")):
            exact_price = value(q.option_price(option(kind, strike=k, years=years, volatility=vol))["price"])
            quote = f"{round(exact_price * 10**6)}"
            quote = f"{int(quote) // 10**6}.{int(quote) % 10**6:06d}"  # a quote on a 1e-6 tick
            got = q.calibrate_volatility(option(kind, strike=k, years=years, premium_minor=quote, tick_minor="0.000001"))
            canonical(got)
            self.assertEqual(got["state"], "identified")
            low, high = value(got["volatility_minimum"]), value(got["volatility_maximum"])
            self.assertTrue(low <= F(vol) <= high, (kind, k, vol, years))
            status, independent = options.implied_vol(float(F(quote)), 100.0, float(k), 1.0, float(years), kind)
            self.assertIn(status, ("converged", "iteration_limit"))
            self.assertTrue(float(low) - 1e-9 <= independent <= float(high) + 1e-9)

    def test_quotes_at_or_beyond_a_bound_never_yield_a_volatility(self):
        # Forward 105, strike 100, discount 0.96: a call is worth between 4.8 and 100.8.
        for premium, tick, state in (("4.79", "0.01", "outside_bounds"), ("100.81", "0.01", "outside_bounds"), ("4.8", "0.01", "not_identified"),
                                     ("100.8", "0.01", "not_identified"), ("4.805", "0.01", "not_identified"), ("4.81", "0.01", "identified"),
                                     ("100.79", "0.01", "above_search_limit")):
            got = q.calibrate_volatility(option(forward="105", discount="0.96", years="0.1", premium_minor=premium, tick_minor=tick))
            self.assertEqual(got["state"], state, premium)
            self.assertEqual(got["volatility_minimum"] is None and got["volatility_maximum"] is None, state != "identified")

    def test_invalid_quotes_refuse(self):
        self.refuses("expired_option_has_no_volatility", q.calibrate_volatility, option(years="0", premium_minor="1", tick_minor="0.01"))
        self.refuses("quote_outside_profile", q.calibrate_volatility, option(premium_minor="1", tick_minor="0"))
        self.refuses("quote_outside_profile", q.calibrate_volatility, option(premium_minor="-1", tick_minor="0.01"))


class VintageTests(Case):
    def panel(self, records, cutoff=60, required=("cpi", "gdp"), age=45):
        return {"cutoff": stamp(cutoff), "required_series": list(required), "max_age_days": age, "records": records}

    def test_panel_uses_the_newest_period_then_its_newest_visible_revision(self):
        rows = [record("cpi", 10, "first", 20, 20, "2"), record("cpi", 10, "revised", 50, 50, "2.5"),
                record("cpi", 30, "first", 45, 46, "3"), record("cpi", 30, "revised", 55, 61, "99"),
                record("gdp", 5, "first", 30, 30, "1")]
        got = q.vintage_panel(self.panel(rows))
        self.assertEqual([(r["state"], r["period_end"], r["revision"], value(r["value"])) for r in got["series"]],
                         [("available", stamp(30), "first", 3), ("stale", stamp(5), "first", None)])
        self.assertEqual(got["state"], "incomplete")
        self.assertEqual(q.vintage_panel(self.panel(rows, age=55))["state"], "complete")
        self.assertEqual(q.vintage_panel(self.panel(rows, cutoff=61))["series"][0]["revision"], "revised")
        self.assertEqual(q.vintage_panel(self.panel(rows, cutoff=19))["series"][0]["state"], "unavailable")

    def test_records_from_the_future_cannot_change_a_past_panel(self):
        rng = random.Random(1652)
        for _ in range(60):
            rows, seen = [], set()
            for number in range(rng.randrange(1, 14)):
                series, period = rng.choice(("cpi", "gdp")), rng.randrange(0, 80)
                published = period + rng.randrange(0, 30)
                available = published + rng.randrange(0, 10)
                if (series, period, published, available) not in seen:
                    seen.add((series, period, published, available))
                    rows.append(record(series, period, f"r{number}", published, available, str(rng.randrange(100))))
            past = q.vintage_panel(self.panel(rows, age=3660))
            known = [r for r in rows if r["available_at"] <= stamp(60)]
            future = [{**r, "value": "-7777"} for r in rows if r["available_at"] > stamp(60)]
            future.append(record("cpi", 59, "late", 60, 61, "8888"))
            self.assertEqual(q.vintage_panel(self.panel(known + future, age=3660)), past)
            rng.shuffle(rows)
            self.assertEqual(q.vintage_panel(self.panel(rows, age=3660)), past)
            # The #1644 oracle picks the latest revision per (series, period); the panel is its newest period.
            chosen = pit.select_as_of(
                [{"publishedAt": r["published_at"], "availableAt": r["available_at"], "recordId": r["revision"], "payload": r} for r in rows],
                stamp(60), lambda payload: (payload["series"], payload["period_end"]))
            for row in past["series"]:
                periods = [key[1] for key in chosen if key[0] == row["series"]]
                want = chosen[(row["series"], max(periods))]["payload"] if periods else None
                self.assertEqual((row["revision"], value(row["value"])), (want["revision"], F(want["value"])) if want else (None, None))

    def test_ambiguous_and_impossible_clocks_refuse(self):
        tie = [record("cpi", 10, "a", 20, 20, "1"), record("cpi", 10, "b", 20, 20, "2")]
        self.refuses("vintage_ambiguous", q.vintage_panel, self.panel(tie))
        self.refuses("vintage_clock_invalid", q.vintage_panel, self.panel([record("cpi", 21, "a", 20, 20, "1")]))
        self.refuses("vintage_clock_invalid", q.vintage_panel, self.panel([record("cpi", 10, "a", 20, 19, "1")]))
        self.refuses("required_series_duplicate", q.vintage_panel, self.panel(tie[:1], required=("cpi", "cpi")))
        self.refuses("timestamp_invalid", q.vintage_panel, {**self.panel(tie[:1]), "cutoff": "2025-02-30T00:00:00Z"})


class SplitLeakageTests(Case):
    def split(self, decision, start, end, training=((-20, -5),)):
        return {"decision_at": stamp(decision), "outcome_start": stamp(start), "outcome_end": stamp(end),
                "training": [{"features_as_of": stamp(a), "label_available_at": stamp(b)} for a, b in training]}

    def test_a_label_known_only_after_the_decision_is_leakage(self):
        clean = q.split_leakage({"splits": [self.split(0, 1, 5), self.split(10, 11, 15, ((0, 10),))]})
        self.assertEqual((clean["state"], clean["findings"]), ("clean", []))
        got = q.split_leakage({"splits": [self.split(0, 1, 5, ((-20, -5), (-3, 1), (2, 9)))]})
        canonical(got)
        self.assertEqual([(f["training_row"], f["reason"]) for f in got["findings"]],
                         [(1, "training_label_after_decision"), (2, "training_features_after_decision"), (2, "training_label_after_decision")])

    def test_schedules_agree_with_the_independent_contract(self):
        names = {"PERIOD_ORDER": "decision_not_after_previous", "OUTCOME_NOT_AFTER_AS_OF": "outcome_starts_before_decision_is_past",
                 "OUTCOME_WINDOW": "outcome_window_inverted"}
        rng, seen = random.Random(7), set()
        for _ in range(300):
            days = [(d := 10 * i + rng.randrange(0, 13), d + rng.randrange(0, 8), d + rng.randrange(0, 14)) for i in range(3)]
            want = pit.schedule_violation([{"asOf": stamp(a)[:10], "outcomeStart": stamp(b)[:10], "outcomeEnd": stamp(c)[:10]} for a, b, c in days])
            got = q.split_leakage({"splits": [self.split(*row) for row in days]})["findings"]
            self.assertEqual(got[0]["reason"] if got else None, names.get(want))
            seen.add(want)
        self.assertEqual(seen, {None, *names})

    def test_missing_training_evidence_is_not_clean(self):
        self.refuses("training_population_invalid", q.split_leakage, {"splits": [self.split(0, 1, 5, ())]})
        self.refuses("population_size_invalid", q.split_leakage, {"splits": []})
        self.refuses("training_label_clock_invalid", q.split_leakage, {"splits": [self.split(0, 1, 5, ((-5, -5),))]})


if __name__ == "__main__":
    unittest.main()
