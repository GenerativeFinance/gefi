"""The bias-control layer (ADR-0003, #1548) on synthetic data: what a producer sees, and what it cannot change."""
from copy import deepcopy
from datetime import date, timedelta
from fractions import Fraction as F
import hashlib
import json
import random
import unittest

from backtest import block_bootstrap, execute_trades
from bias_control import MIN_BLOCKS, VERSION, block_interval, data_digest, forecast_study, run, strategy_study
from harness import Sample
from test_evaluation_study import BARS, CATALOGUE, COSTS, day, forecast_case, request

COMMON = {"version": VERSION, "studyId": "synthetic", "researchProtocolSha256": "a" * 64}


def constant(value):
    return lambda train: lambda rows: {row["id"]: value for row in rows}


def last_seen(train):
    """The latest outcome the producer was allowed to train on."""
    return lambda rows: {row["id"]: train[-1].actual for row in rows}


class Layer(unittest.TestCase):
    def attempt(self, plan, asked, digest, study, *inputs, tamper=None, planned=None):
        body = json.dumps(plan).encode()
        sha = hashlib.sha256(body).hexdigest()
        kind = plan["modelClass"]
        catalogue = deepcopy(CATALOGUE)
        catalogue["protocols"][sha] = kind
        catalogue["snapshots"][digest] = {"revoked": False, "purposes": ["research"], "labels": True}
        asked = asked | {"protocol": {"id": "p", "version": "1", "sha256": sha}, "snapshots": [{"id": "s", "sha256": digest}], "baseline": asked["baseline"] | {"id": plan["benchmarks"][0] if plan["benchmarks"] else "none"}}
        return run(asked, lambda: catalogue, [], "a1", study, tamper or body, *inputs)


class Forecasts(Layer):
    def setUp(self):
        case = forecast_case()
        # An outcome the producer can learn from the feature, so an honest model can win.
        self.samples = [Sample(**row | {"actual": row["features"][0] % 7 + row["actual"] / 10}) for row in case["samples"]]
        self.vintages, self.folds = case["vintages"], case["folds"]

    def plan(self, **change):
        return COMMON | {"modelClass": "predictive_evaluation", "informationCutoff": day(60), "benchmarks": ["mean", "last"], "folds": self.folds,
                         "comparison": {"loss": "squared", "intervalLevel": .9, "blockLength": 1, "bootstrapReps": 200, "dmLags": 0, "tailLevel": .9, "worstK": 3}} | change

    def go(self, model, plan=None, samples=None, benchmarks=None, digest=None, **more):
        samples = samples or self.samples
        return self.attempt(plan or self.plan(), request("predictive_evaluation", 30), digest or data_digest(samples, self.vintages), forecast_study, samples, self.vintages, model,
                            benchmarks or {"mean": constant(3.0), "last": last_seen}, **more)

    def test_an_honest_model_is_compared_with_every_registered_benchmark(self):
        result = self.go(lambda train: lambda rows: {row["id"]: row["features"][0] % 7 for row in rows})["result"]
        self.assertEqual((result["status"], list(result["benchmarks"]), result["counts"]["observed"]), ("passed", ["mean", "last"], 30))
        self.assertEqual({row["status"] for row in result["benchmarks"].values()}, {"passed"})
        self.assertEqual((result["plan"]["researchProtocolSha256"], result["controls"]["embargoSeconds"], result["promotesModel"]), ("a" * 64, 86400, False))

    def test_losing_to_one_benchmark_is_not_a_pass(self):
        # 3.0 beats a poor first benchmark and ties with the second, which stays in the result.
        result = self.go(constant(3.0), benchmarks={"mean": constant(50.0), "last": constant(3.0)})["result"]
        self.assertEqual((result["status"], [row["status"] for row in result["benchmarks"].values()]), ("inconclusive", ["passed", "inconclusive"]))

    def test_the_producer_sees_no_outcome_no_purged_row_and_no_later_feature(self):
        asked = []

        def spy(train):
            def predict(rows):
                asked.append((train, rows))
                return {row["id"]: 0.0 for row in rows}
            return predict
        self.go(spy)
        self.assertEqual([len(rows) for _, rows in asked], [1] * 30)
        by_id = {row.id: row for row in self.samples}
        for train, (row,) in asked:
            self.assertEqual(set(row), {"id", "asset", "predictionAt", "features"})
            origin = day(11 + (int(row["id"][1:]) - 11) // 5 * 5)
            # The outcome of day n is known on n + 1, and the embargo adds a day.
            self.assertEqual(max(int(sample.id[1:]) for sample in train), int(origin[8:10]) - 2 if origin < day(32) else max(n for n in range(1, 41) if day(n + 2) <= origin))
            self.assertNotIn(by_id[row["id"]], train)

    def test_changing_the_future_changes_no_earlier_forecast(self):
        def record(samples):
            made = {}

            def model(train):
                level = sum(row.actual for row in train) / len(train)

                def predict(rows):
                    made.update({row["id"]: level + row["features"][0] for row in rows})
                    return {row["id"]: made[row["id"]] for row in rows}
                return predict
            self.assertEqual(self.go(model, samples=samples)["outcome"], "completed")
            return made
        before = record(self.samples)
        # Outcomes from day 20 on, and features from day 25 on, are replaced.
        after = record([Sample(**vars(row) | {"actual": 1e6 if n >= 20 else row.actual, "features": (-1e6,) if n >= 25 else row.features}) for n, row in enumerate(self.samples, 1)])
        same = [name for name in before if before[name] == after[name]]
        # Day 24 is forecast in the window that opens on day 21, which trains on outcomes known by day 20.
        self.assertEqual(same, [f"d{n}" for n in range(11, 25)])

    def test_settings_come_only_from_the_registered_plan(self):
        body = json.dumps(self.plan(comparison=self.plan()["comparison"] | {"loss": "absolute"})).encode()
        self.assertEqual(self.go(constant(0.0), tamper=body)["reason"], "PLAN_NOT_REGISTERED")
        for change, code in (({"extra": 1}, "PLAN_INVALID"), ({"version": "x"}, "PLAN_INVALID"), ({"benchmarks": []}, "BENCHMARK_REQUIRED"), ({"benchmarks": ["mean", "mean"]}, "BENCHMARK_REQUIRED"),
                             ({"comparison": {"loss": "squared"}}, "PLAN_INVALID"), ({"informationCutoff": day(40)}, "AFTER_CUTOFF"),
                             ({"informationCutoff": "31 December 2024"}, "PLAN_INVALID"),
                             ({"folds": self.folds | {"horizonSeconds": 3600}}, "LEAKAGE_OR_FOLD_ERROR")):
            with self.subTest(change=change):
                self.assertEqual(self.go(constant(0.0), plan=self.plan(**change))["reason"], code)

    def test_a_benchmark_cannot_be_dropped_swapped_or_left_with_a_gap(self):
        for benchmarks in ({"mean": constant(3.0)}, {"mean": constant(3.0), "other": last_seen}, {"mean": constant(3.0), "last": lambda train: lambda rows: {}}):
            self.assertEqual(self.go(constant(0.0), benchmarks=benchmarks)["reason"], "BENCHMARK_REQUIRED")

    def test_unpinned_data_and_uncovered_overlap_are_refused(self):
        changed = [Sample(**vars(self.samples[0]) | {"actual": 9.0}), *self.samples[1:]]
        self.assertEqual(self.go(constant(0.0), samples=changed, digest=data_digest(self.samples, self.vintages))["reason"], "DATA_NOT_PINNED")
        # Outcomes that take four days overlap four at a time; a block of three would count them as more independent than they are.
        longer = [Sample(**vars(row) | {"label_end": day(n + 4)}) for n, row in enumerate(self.samples, 1)]
        plan = self.plan(folds=self.folds | {"horizonSeconds": 4 * 86400})
        self.assertEqual(self.go(constant(0.0), plan=plan, samples=longer)["reason"], "OVERLAP_NOT_COVERED")
        plan["comparison"] = plan["comparison"] | {"blockLength": 4, "dmLags": 3}
        self.assertEqual(self.go(constant(0.0), plan=plan, samples=longer)["result"]["controls"]["openOutcomesAtOnce"], 4)

    def test_a_missing_forecast_stays_in_the_count_and_a_stray_one_is_refused(self):
        result = self.go(lambda train: lambda rows: {row["id"]: 3.0 for row in rows if row["id"] != "d12"})["result"]
        self.assertEqual((result["status"], result["exclusions"]), ("incomplete", [{"id": "d12", "reason": "no_forecast"}]))
        self.assertEqual(self.go(lambda train: lambda rows: {"d40": 1.0})["reason"], "POPULATION_INVALID")

    def test_too_few_blocks_cannot_decide(self):
        honest = lambda train: lambda rows: {row["id"]: row["features"][0] % 7 for row in rows}
        wide = self.plan(comparison=self.plan()["comparison"] | {"blockLength": 2})
        self.assertEqual(self.go(honest, plan=wide)["result"]["status"], "inconclusive")
        self.assertEqual(self.go(honest)["result"]["status"], "passed")
        # A missing forecast still outranks it.
        gap = self.go(lambda train: lambda rows: {row["id"]: 3.0 for row in rows if row["id"] != "d12"}, plan=wide)["result"]
        self.assertEqual(gap["status"], "incomplete")


class Blocks(unittest.TestCase):
    def test_noise_rarely_names_a_winner(self):
        """400 samples of pure noise at each size. Without the floor, a block as long as the data named one every time."""
        def named(n, block, floor):
            rng, count = random.Random(n * 100 + block), 0
            for seed in range(400):
                interval = block_bootstrap([rng.gauss(0, 1) for _ in range(n)], block, 200, seed, 0.95)
                if floor:
                    interval, reason = block_interval(interval, n, block)
                    if reason:
                        continue
                count += not interval["lower"] <= 0 <= interval["upper"]
            return count / 400
        self.assertEqual((named(12, 12, False), named(12, 12, True), named(12, 3, True)), (1.0, 0.0, 0.0))
        self.assertGreater(named(12, 3, False), 0.1)
        self.assertLess(named(MIN_BLOCKS * 3, 3, True), 0.12)

    def test_a_block_over_half_the_data_has_no_interval(self):
        interval = {"lower": 1.0, "upper": 1.0}
        self.assertIsNone(block_interval(interval, 11, 6)[0])
        self.assertEqual(block_interval(interval, 12, 6)[0], interval)
        self.assertEqual(block_interval(interval, 20, 1), (interval, None))


class Strategy(Layer):
    FLAT = [row | {"mid": "50"} for row in BARS]
    UNIVERSE = {"A": ["2024-01-01", "2024-12-31"], "I": ["2024-01-01", "2024-12-31"]}

    def plan(self, **change):
        return COMMON | {"modelClass": "strategy_backtesting", "informationCutoff": "2024-03-31T00:00:00Z", "benchmarks": ["cash", "hold:I"], "costs": COSTS, "openingCash": "1500", "maxParticipation": "0.05", "blockLength": 2} | change

    def go(self, decide, plan=None, bars=None, universe=None, planned=20, digest=None):
        bars, universe = bars or {"A": BARS, "I": self.FLAT}, universe or self.UNIVERSE
        return self.attempt(plan or self.plan(), request("strategy_backtesting", planned), digest or data_digest(bars, universe), strategy_study, bars, universe, decide)

    @staticmethod
    def every_third(quantity="10", per_day=1, asset="A"):
        def decide(history):
            t = len(next(iter(history.values()))) - 1
            return [{"id": f"t{t}-{k}", "asset": asset, "direction": "long", "quantity": quantity, "holdBars": 2} for k in range(per_day)] if t % 3 == 0 and t < 15 else []
        return decide

    def test_net_of_costs_against_cash_and_a_held_index(self):
        days = [(date(2024, 1, 1) + timedelta(n)).isoformat() for n in range(70)]
        bars = {"A": [{"date": name, "mid": str(101 + n), "volume": "1000"} for n, name in enumerate(days)], "I": [{"date": name, "mid": "50", "volume": "1000"} for name in days]}
        plan = self.plan(openingCash="5000", blockLength=1)

        def decide(history):
            t = len(history["A"]) - 1
            return [{"id": f"t{t:02d}", "asset": "A", "direction": "long", "quantity": "10", "holdBars": 2}] if t % 3 == 0 and t < 63 else []
        result = self.go(decide, plan=plan, bars=bars, planned=21)["result"]
        net = sum(F(20) - F((102 + 3 * i + 104 + 3 * i) * 10 * 15, 10000) for i in range(21))
        self.assertEqual((result["status"], F(result["measures"]["net"]), list(result["benchmarks"])), ("passed", net, ["cash", "hold:I"]))
        # A flat index held for the same money only pays costs: 0.15% of 1,020 twice for the first trade.
        own = execute_trades([{"id": "x", "asset": "I", "direction": "long", "quantity": F(1020, 50), "entrySignal": 0, "exitSignal": 2}], {"I": self.FLAT}, COSTS)["trades"][0]["net"]
        self.assertEqual(F(own), -F(2 * 1020 * 15, 10000))
        # Holding the traded asset itself is a tie, so nothing was shown beyond owning it.
        self.assertEqual(self.go(decide, plan=plan | {"benchmarks": ["cash", "hold:A"]}, bars=bars, planned=21)["result"]["status"], "inconclusive")

    def test_splitting_an_order_buys_no_extra_capacity(self):
        # 5% of 1,000 is 50 shares a bar: 50 in one order fits, 60 does not, and three of 20 stop at two.
        plan = self.plan(openingCash="100000", blockLength=9)
        self.assertEqual(self.go(self.every_third("50"), plan=plan)["result"]["counts"]["excluded"], 0)
        self.assertEqual(self.go(self.every_third("60"), plan=plan)["result"]["counts"]["excluded"], 5)
        result = self.go(self.every_third("20", per_day=3), plan=plan)["result"]
        self.assertEqual((result["counts"]["planned"], result["counts"]["observed"], result["exclusions"][0]), (15, 10, {"id": "t0-2", "reason": "over_capacity"}))

    def test_an_unfilled_order_leaves_the_volume_to_the_next_one(self):
        # A bar holds 50 shares. The first order costs 4,080 and cannot be paid for; the second costs 1,020 and can.
        def decide(history):
            t = len(history["A"]) - 1
            return [{"id": name, "asset": "A", "direction": "long", "quantity": quantity, "holdBars": 2} for name, quantity in (("a", "40"), ("b", "10"), ("c", "45"))] if t == 0 else []
        result = self.go(decide, plan=self.plan(blockLength=3))["result"]
        self.assertEqual([row["id"] for row in result["measures"]["trades"]], ["b"])
        self.assertEqual(result["exclusions"], [{"id": "a", "reason": "not_funded"}, {"id": "c", "reason": "over_capacity"}])

    def test_funding_agrees_with_the_study_it_feeds(self):
        """The study applies its own cash rule afterwards, so any disagreement would show as a second exclusion."""
        rng, seen = random.Random(4), set()
        for case in range(60):
            orders = {t: [{"id": f"{t:02d}-{k}", "asset": rng.choice("AI"), "direction": rng.choice(("long", "short")), "quantity": str(rng.randint(1, 30)), "holdBars": rng.randint(1, 4)} for k in range(rng.randint(0, 3))] for t in range(20)}
            plan = self.plan(openingCash=str(rng.randint(500, 6000)), blockLength=20)
            result = self.go(lambda history: orders[len(history["A"]) - 1], plan=plan, planned=60)["result"]
            names = [row["id"] for row in result["exclusions"]]
            self.assertEqual(len(names), len(set(names)))
            admitted = [row for row in result["exclusions"] if row["reason"] in ("not_funded", "over_capacity")]
            self.assertEqual(result["exclusions"][:len(admitted)], admitted)
            self.assertEqual(sorted(names + [row["id"] for row in result["measures"]["trades"]]), sorted(row["id"] for day in orders.values() for row in day))
            seen |= {row["reason"] for row in result["exclusions"]}
        self.assertEqual(seen, {"not_funded", "over_capacity", "no_eligible_price"})

    def test_a_decision_sees_bars_up_to_its_own_date_and_only_eligible_assets(self):
        seen = []

        def decide(history):
            seen.append({asset: [row["date"] for row in path] for asset, path in history.items()})
            return []
        universe = self.UNIVERSE | {"I": ["2024-01-01", "2024-03-05"]}
        self.go(decide, universe=universe)
        self.assertEqual([len(row["A"]) for row in seen], list(range(1, 21)))
        self.assertEqual([("I" in row) for row in seen], [True] * 5 + [False] * 15)

    def test_changing_later_prices_changes_no_earlier_order(self):
        def orders(bars):
            made = []

            def decide(history):
                path = history["A"]
                rising = len(path) > 1 and F(path[-1]["mid"]) > F(path[-2]["mid"])
                made.append(rising)
                return []
            self.go(decide, bars=bars)
            return made
        changed = {"A": [row | {"mid": "1"} if n >= 12 else row for n, row in enumerate(BARS)], "I": self.FLAT}
        before, after = orders({"A": BARS, "I": self.FLAT}), orders(changed)
        self.assertEqual((before[:12], before != after), (after[:12], True))

    def test_refusals(self):
        free = COSTS | {"feeBps": "0", "halfSpreadBps": "0"}
        for plan, code in ((self.plan(costs=free), "COSTS_REQUIRED"), (self.plan(costs=COSTS | {"latencyBars": 0}), "SAME_BAR_FILL"), (self.plan(informationCutoff="2024-03-10T00:00:00Z"), "AFTER_CUTOFF"),
                           (self.plan(informationCutoff="not a date"), "PLAN_INVALID"), (self.plan(informationCutoff="31 December 2020"), "PLAN_INVALID"),
                           (self.plan(maxParticipation="2"), "PLAN_INVALID"), (self.plan(benchmarks=["cash", "hold:Z"]), "BENCHMARK_REQUIRED")):
            with self.subTest(code=code):
                self.assertEqual(self.go(self.every_third(), plan=plan)["reason"], code)
        self.assertEqual(self.go(self.every_third(per_day=3), plan=self.plan(openingCash="100000"))["reason"], "OVERLAP_NOT_COVERED")
        self.assertEqual(self.go(self.every_third(), planned=4)["reason"], "BUDGET_EXCEEDED")
        self.assertEqual(self.go(self.every_third(asset="Z"))["reason"], "ORDER_INVALID")
        self.assertEqual(self.go(self.every_third(), bars={"A": BARS, "I": self.FLAT[1:]})["reason"], "CALENDAR_MISMATCH")
        self.assertEqual(self.go(self.every_third(), bars={name: [row | {"date": row["date"].replace("-", "")} for row in path] for name, path in (("A", BARS), ("I", self.FLAT))}, universe={"A": ["20240101", "20241231"], "I": ["20240101", "20241231"]})["reason"], "CALENDAR_MISMATCH")
        self.assertEqual(self.go(self.every_third(), digest="b" * 64)["reason"], "DATA_NOT_PINNED")

    def test_no_order_is_a_result_without_a_pass(self):
        result = self.go(lambda history: [])["result"]
        self.assertEqual((result["status"], result["counts"]["planned"]), ("inconclusive", 0))


if __name__ == "__main__":
    unittest.main()
