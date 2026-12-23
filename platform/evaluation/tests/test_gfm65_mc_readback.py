"""S10-T09 (Refs #177): exact readback of the GF-M65 intensity Monte Carlo producer.

Ledger conservation, quote identities and fill causality are checked on per-step records the readback rebuilds
from the configuration, because the producer emits none (asserted in ``test_producer_emits_no_per_step_records``);
every summary statistic the producer does emit is compared with the rebuild. All fixtures are synthetic.
"""
from copy import deepcopy
from fractions import Fraction
import decimal
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.market_making_stochastic import market_making_stochastic
import gfm65_mc_readback as R


def base(**change):
    c = {"instrumentId": "SYN", "tickSize": "0.01", "quoteSize": 1, "inventoryLimit": 3, "riskAversion": "0.1", "volatility": "2",
         "intensityA": "140", "liquidityK": "1.5", "horizonSeconds": "1", "steps": 40, "initialCash": "0", "initialInventory": 0,
         "midModel": {"type": "arithmetic_brownian", "startMid": "100"}, "paths": 6, "seed": 7,
         "strategies": [{"id": "as", "type": "avellaneda_stoikov"}, {"id": "sym", "type": "symmetric_fixed", "halfSpread": "0.75"}],
         "requestedAssurance": "none"}
    c.update(change)
    return c


def supplied(prices, **change):
    return base(steps=len(prices) - 1, midModel={"type": "supplied_path", "prices": prices, "sourceId": "syn-path"}, **change)


FIXTURES = {
    "brownian-seed-7": base(),
    "brownian-seed-11-size-3-cash": base(seed=11, quoteSize=3, inventoryLimit=9, initialCash="250.5", initialInventory=-3),
    "brownian-high-gamma-wide-tick": base(seed=5, riskAversion="0.9", tickSize="0.05", liquidityK="0.8", intensityA="40"),
    "supplied-flat": supplied(["100"] * 31, paths=4),
    "supplied-jump-skewed": supplied(["100"] * 15 + ["101.5"] * 16, initialInventory=3, paths=3),
    "supplied-zero-half-spread": supplied(["100", "100.02", "99.98", "100", "100.04", "100"] * 4 + ["100"],
                                          strategies=[{"id": "z", "type": "symmetric_fixed", "halfSpread": "0"},
                                                      {"id": "as", "type": "avellaneda_stoikov"}]),
}


def run(c):
    out = market_making_stochastic(deepcopy(c))
    return out, R.readback(c, out)


class ReadbackAgreesWithProducer(unittest.TestCase):
    def test_all_fixtures_reconcile_exactly(self):
        for name, c in FIXTURES.items():
            with self.subTest(name):
                out, r = run(c)
                self.assertEqual(r["mismatches"], [])
                self.assertGreater(sum(p["fillCount"] for rows in r["rebuilt"].values() for p in rows), 0)

    def test_producer_emits_no_per_step_records(self):
        # Documented limitation: summaries only. If this fails the producer began emitting records; read them back.
        out = market_making_stochastic(base())
        self.assertEqual(R.missing_per_step_records(out), list(R.ABSENT_PER_STEP_RECORDS))
        self.assertEqual({k for s in out["strategies"] for k in s}, R.SUMMARY_KEYS)
        self.assertEqual(set(out) - {"model", "modelVersion", "configurationSha256", "experimentStatus", "assurance",
                                     "sourceIdentityStatus", "artifactType", "artifactVersion", "executionStatus",
                                     "computationStatus", "priceUnit", "timeUnit", "stepSeconds", "paths", "randomness",
                                     "fillModel", "midModel", "strategies", "pairedDifferences", "permittedUse",
                                     "limitations", "input"}, set())
        self.assertEqual(out["modelVersion"], R.VERSION)


class LedgerConservation(unittest.TestCase):
    def test_per_step_cash_inventory_and_wealth_identities(self):
        _, r = run(FIXTURES["brownian-seed-11-size-3-cash"])
        c = FIXTURES["brownian-seed-11-size-3-cash"]
        for rows in r["rebuilt"].values():
            for path in rows:
                wealth = Fraction(c["initialCash"]) + c["initialInventory"] * path["initialMid"]
                for row in path["steps"]:
                    fills = [f for f in path["fills"] if f["step"] == row["step"]]
                    signed = [(f["size"] if f["side"] == "bid" else -f["size"], f["price"]) for f in fills]
                    self.assertEqual(row["cashAfter"] - row["cashBefore"], -sum(q * px for q, px in signed))
                    self.assertEqual(row["inventoryAfter"] - row["inventoryBefore"], sum(q for q, _ in signed))
                    self.assertEqual(row["cashBefore"] + row["inventoryBefore"] * row["mid"], wealth)
                    wealth = row["cashAfter"] + row["inventoryAfter"] * row["midNext"]
                self.assertEqual(wealth - Fraction(c["initialCash"]) - c["initialInventory"] * path["initialMid"], path["pnl"])
                self.assertEqual(path["pnl"], path["capture"] + path["inventoryPnl"])

    def test_flat_mid_pnl_is_exact_spread_capture(self):
        _, r = run(FIXTURES["supplied-flat"])
        for path in r["rebuilt"]["sym"]:
            self.assertEqual(path["inventoryPnl"], 0)
            self.assertEqual(path["pnl"], Fraction(3, 4) * path["fillCount"])


class QuoteIdentities(unittest.TestCase):
    def test_reservation_and_spread_follow_documented_formula(self):
        _, r = run(FIXTURES["brownian-high-gamma-wide-tick"])
        c, g, s2 = FIXTURES["brownian-high-gamma-wide-tick"], Fraction("0.9"), Fraction(4)
        with decimal.localcontext() as ctx:
            ctx.prec = 60
            self._check(r, c, g, s2, decimal.Decimal("2.125").ln())  # ln(1 + gamma/k) = ln(1 + 0.9/0.8)

    def _check(self, r, c, g, s2, ln):
        for path in r["rebuilt"]["as"]:
            for row in path["steps"]:
                tau = Fraction(1) - row["step"] * Fraction(1, c["steps"])
                self.assertEqual(row["tau"], tau)
                self.assertGreater(tau, 0)
                res = row["mid"] - row["inventoryBefore"] * g * s2 * tau
                self.assertLess(abs(row["reservation"] - decimal.Decimal(res.numerator) / decimal.Decimal(res.denominator)), 1e-40)
                spread = g * s2 * tau
                expected = decimal.Decimal(spread.numerator) / decimal.Decimal(spread.denominator) + 2 / decimal.Decimal("0.9") * ln
                self.assertLess(abs(row["spread"] - expected), 1e-25)
                self.assertLess(row["bid"], row["ask"])
                tick = Fraction("0.05")
                self.assertEqual((row["bid"] / tick).denominator, 1)
                self.assertEqual((row["ask"] / tick).denominator, 1)
                self.assertLessEqual(row["bid"], Fraction(row["reservation"] - row["spread"] / 2))
                self.assertGreaterEqual(row["ask"], Fraction(row["reservation"] + row["spread"] / 2))

    def test_never_crossed_and_zero_spread_widened_to_one_tick(self):
        _, r = run(FIXTURES["supplied-zero-half-spread"])
        for path in r["rebuilt"]["z"]:
            for row in path["steps"]:
                self.assertEqual(row["ask"] - row["bid"], Fraction("0.01"))
                self.assertEqual(row["bid"], row["mid"])
        for rows in r["rebuilt"].values():
            self.assertTrue(all(row["bid"] < row["ask"] for p in rows for row in p["steps"]))

    def test_inventory_skew_quotes_outside_mid_variant(self):
        # Variant characterised: bid < mid < ask does not hold under skew; the ask sits below mid at q = +3.
        _, r = run(FIXTURES["supplied-jump-skewed"])
        rows = [row for p in r["rebuilt"]["as"] for row in p["steps"]]
        self.assertTrue(any(row["ask"] < row["mid"] for row in rows if row["inventoryBefore"] >= 3))
        self.assertTrue(all(row["bid"] < row["ask"] for row in rows))


class FillCausality(unittest.TestCase):
    def test_fills_use_only_the_quote_posted_at_their_step_and_its_mid(self):
        _, r = run(FIXTURES["brownian-seed-7"])
        for rows in r["rebuilt"].values():
            for path in rows:
                for f in path["fills"]:
                    row = path["steps"][f["step"]]
                    q = next(e for e in row["sides"] if e["side"] == f["side"])
                    self.assertTrue(q["posted"] and q["filled"])
                    self.assertEqual((f["price"], f["quoteId"], f["time"]), (q["price"], q["quoteId"], row["time"]))
                    self.assertEqual(q["delta"], row["mid"] - q["price"] if f["side"] == "bid" else q["price"] - row["mid"])
                    if row["midNext"] != row["mid"]:
                        later = row["midNext"] - q["price"] if f["side"] == "bid" else q["price"] - row["midNext"]
                        self.assertNotEqual(q["probability"], R.fill_probability(R.params(FIXTURES["brownian-seed-7"]), later))

    def test_inventory_limit_never_breached_even_within_a_step(self):
        c = base(inventoryLimit=1, seed=3)
        _, r = run(c)
        self.assertEqual(r["mismatches"], [])
        for rows in r["rebuilt"].values():
            for path in rows:
                self.assertLessEqual(path["maxAbsInventory"], 1)
                self.assertTrue(all(abs(f["inventoryAfter"]) <= 1 for f in path["fills"]))
                self.assertTrue(any(not e["posted"] for row in path["steps"] for e in row["sides"]))

    def test_ask_posting_depends_on_same_step_bid_fill(self):
        # Characterised: the producer re-checks the ask limit after a same-step bid fill. A pre-step rule disagrees.
        c = base(inventoryLimit=1, seed=3)
        out = market_making_stochastic(deepcopy(c))
        self.assertEqual(R.readback(c, out, "sequential")["mismatches"], [])
        pre = R.reconstruct(c, "pre_step")
        diff = R.compare_with_producer(c, out, pre)
        self.assertTrue(any("fillRatePerPostedQuote" in m for m in diff), diff)


class Reproducibility(unittest.TestCase):
    def test_same_seed_identical_and_different_seed_different_with_invariants(self):
        c = base()
        a, b = market_making_stochastic(deepcopy(c)), market_making_stochastic(deepcopy(c))
        self.assertEqual(a["strategies"], b["strategies"])
        self.assertEqual(R.reconstruct(c), R.reconstruct(c))
        pnls = set()
        for seed in (1, 2, 3, 4):
            out, r = run(base(seed=seed))
            self.assertEqual(r["mismatches"], [])
            pnls.add(tuple(p["pnl"] for p in r["rebuilt"]["as"]))
        self.assertEqual(len(pnls), 4)

    def test_common_random_numbers_shared_across_strategies(self):
        c = base(strategies=[{"id": "x", "type": "avellaneda_stoikov"}, {"id": "y", "type": "avellaneda_stoikov"}])
        out, r = run(c)
        self.assertEqual(r["mismatches"], [])
        for x, y in zip(r["rebuilt"]["x"], r["rebuilt"]["y"]):
            self.assertEqual((x["pnl"], [(f["step"], f["side"], f["price"]) for f in x["fills"]]),
                             (y["pnl"], [(f["step"], f["side"], f["price"]) for f in y["fills"]]))
        self.assertEqual(out["pairedDifferences"][0]["pnlDifference"]["standardDeviation"], 0.0)


class AdversarialInputs(unittest.TestCase):
    def code(self, c):
        with self.assertRaises(NumericalError) as e:
            market_making_stochastic(c)
        return e.exception.code

    def test_domain_refusals(self):
        cases = {
            "gamma-zero": (base(riskAversion="0"), "PARAMETER_DOMAIN"),
            "gamma-negative": (base(riskAversion="-0.1"), "PARAMETER_DOMAIN"),
            "sigma-negative": (base(volatility="-2"), "PARAMETER_DOMAIN"),
            "k-zero": (base(liquidityK="0"), "PARAMETER_DOMAIN"),
            "k-negative": (base(liquidityK="-1.5"), "PARAMETER_DOMAIN"),
            "A-negative": (base(intensityA="-1"), "PARAMETER_DOMAIN"),
            "horizon-zero": (base(horizonSeconds="0"), "PARAMETER_DOMAIN"),
            "horizon-negative": (base(horizonSeconds="-1"), "PARAMETER_DOMAIN"),
            "tick-zero": (base(tickSize="0"), "PARAMETER_DOMAIN"),
            "start-mid-zero": (base(midModel={"type": "arithmetic_brownian", "startMid": "0"}), "PARAMETER_DOMAIN"),
            "nan-string-mid": (base(midModel={"type": "arithmetic_brownian", "startMid": "NaN"}), "INVALID_DECIMAL"),
            "nan-float-mid": (base(midModel={"type": "arithmetic_brownian", "startMid": float("nan")}), "INVALID_JSON_INPUT"),
            "inf-string-gamma": (base(riskAversion="Infinity"), "INVALID_DECIMAL"),
            "nan-in-supplied-path": (supplied(["100", "NaN", "100"]), "INVALID_DECIMAL"),
            "path-length": (base(midModel={"type": "supplied_path", "prices": ["100"] * 3, "sourceId": "p"}), "PATH_LENGTH"),
            "steps-zero": (base(steps=0), "INVALID_INTEGER"),
        }
        for name, (c, expected) in cases.items():
            with self.subTest(name):
                self.assertEqual(self.code(c), expected)

    def test_tau_never_reaches_zero_on_the_grid(self):
        # T - t <= 0 is unreachable: the producer quotes at steps 0..N-1 only and horizon must be > 0.
        _, r = run(base(steps=5, paths=2, horizonSeconds="0.000001"))
        self.assertEqual(r["mismatches"], [])
        self.assertEqual(min(row["tau"] for p in r["rebuilt"]["as"] for row in p["steps"]), Fraction(1, 5_000_000))

    def test_zero_sigma_and_zero_intensity_are_accepted(self):
        out, r = run(base(volatility="0", paths=2))
        self.assertEqual(r["mismatches"], [])
        self.assertTrue(all(row["mid"] == 100 for p in r["rebuilt"]["as"] for row in p["steps"]))
        out, r = run(base(intensityA="0", paths=2))
        self.assertEqual((r["mismatches"], out["strategies"][0]["fillsPerPath"]), ([], 0.0))

    def test_non_positive_later_mid_is_quoted_at_non_positive_prices(self):
        # Characterised: only the start mid is checked; later supplied mids may be <= 0 and quotes are not floored.
        c = supplied(["100", "0.5", "-5", "-5", "1"], paths=2, intensityA="5")
        out, r = run(c)
        self.assertEqual(out["computationStatus"], "computed_provisional")
        self.assertEqual(r["mismatches"], [])
        self.assertTrue(any(row["bid"] <= 0 for p in r["rebuilt"]["sym"] for row in p["steps"]))

    def test_proof_required_is_blocked(self):
        out = market_making_stochastic(base(requestedAssurance="proof_required"))
        self.assertEqual((out["computationStatus"], out["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))


class NegativeControls(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.c = FIXTURES["brownian-seed-7"]
        cls.out, cls.r = run(cls.c)
        cls.path = next(p for p in cls.r["rebuilt"]["as"] if len(p["fills"]) >= 2)

    def corrupt(self, change):
        path = deepcopy(self.path)
        change(path)
        return R.verify_records(self.c, path)

    def test_clean_copy_passes(self):
        self.assertEqual(R.verify_records(self.c, deepcopy(self.path)), [])

    def test_corrupted_cash_is_caught(self):
        t = self.path["fills"][0]["step"]
        bad = self.corrupt(lambda p: p["steps"][t].update(cashAfter=p["steps"][t]["cashAfter"] + Fraction(1, 100)))
        self.assertTrue(any("cash change" in m for m in bad), bad)

    def test_corrupted_quote_is_caught(self):
        bad = self.corrupt(lambda p: p["steps"][4].update(bid=p["steps"][4]["bid"] - Fraction(1, 100)))
        self.assertTrue(any("quote identity" in m for m in bad), bad)

    def test_corrupted_reservation_is_caught(self):
        bad = self.corrupt(lambda p: p["steps"][2].update(reservation=-p["steps"][2]["reservation"]))
        self.assertTrue(any("quote identity" in m for m in bad), bad)

    def test_corrupted_fill_timestamp_is_caught(self):
        def move(p):
            f = p["fills"][0]
            f["step"] += 1
            f["time"] += Fraction(1, self.c["steps"])
        bad = self.corrupt(move)
        self.assertTrue(any("fill" in m for m in bad), bad)

    def test_fill_time_alone_corrupted_is_caught(self):
        bad = self.corrupt(lambda p: p["fills"][0].update(time=p["fills"][0]["time"] + Fraction(1, 10**9)))
        self.assertTrue(any("own step" in m for m in bad), bad)

    def test_fill_against_next_mid_is_caught(self):
        def lookahead(p):
            row = p["steps"][self.path["fills"][0]["step"]]
            e = next(e for e in row["sides"] if e["side"] == self.path["fills"][0]["side"])
            e["delta"] = row["midNext"] - e["price"] if e["side"] == "bid" else e["price"] - row["midNext"]
        bad = self.corrupt(lookahead)
        self.assertTrue(any("quote-time distance" in m for m in bad), bad)

    def test_corrupted_producer_summaries_are_caught(self):
        for path, value in ((("pnl", "mean"), 1e-6), (("spreadCapture", "max"), 1e-6), (("fillsPerPath",), 1.0)):
            with self.subTest(path):
                out = deepcopy(self.out)
                target = out["strategies"][0]
                for key in path[:-1]:
                    target = target[key]
                target[path[-1]] += value
                self.assertTrue(R.compare_with_producer(self.c, out, self.r["rebuilt"]))


if __name__ == "__main__":
    unittest.main()
