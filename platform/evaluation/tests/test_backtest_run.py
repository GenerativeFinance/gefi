"""Saved project backtests (#1548): funded, dated, reconciled and compared slot by slot. Synthetic data only."""
import copy
from datetime import date, timedelta
from fractions import Fraction as F
import json
import random
import unittest

from backtest_run import VERSION, _sha, compare, main, preview, run
from evaluation_study import Refused
from gefi_quant.cash import NumericalError

START = date(2027, 1, 4)


def feed(moves, volume="100000"):
    mid, rows = F(100), []
    for i, move in enumerate([0, *moves]):
        mid += F(move)
        rows.append({"date": (START + timedelta(i)).isoformat(), "mid": str(mid), "volume": volume})
    return rows


def trending(n):
    return [1 if (i // 12) % 2 == 0 else -1 for i in range(n)]


def choppy(n):
    return [(3, -3)[(i // 2) % 2] for i in range(n)]


def config(moves=None, **change):
    bars = {"AAA": feed(moves or trending(60))}
    given = {"schemaVersion": "gefi.backtest-input.v1", "feed": {"id": "feed-1", "vintage": "2027-04-01", "currency": "USD", "classification": "synthetic"},
             "strategy": {"rule": "time_series_momentum", "fastBars": 1, "slowBars": 2, "quantity": "10", "holdBars": 2, "shortAllowed": True},
             "plan": {"informationCutoff": "2027-12-31T00:00:00Z", "benchmarks": ["cash"], "openingCash": "100000", "maxParticipation": "0.1", "blockLength": 2,
                      "costs": {"id": "declared", "feeBps": "1", "halfSpreadBps": "2", "impactBpsPerParticipation": "10", "latencyBars": 1, "fundingBpsAnnual": "300", "borrowBpsAnnual": "500"}},
             "bars": bars, "universe": {name: [path[0]["date"], path[-1]["date"]] for name, path in bars.items()}, "maxOrders": 100}
    for path, value in change.items():
        target, *rest = path.split("__")
        if rest:
            given[target][rest[0]] = value
        else:
            given[target] = value
    return given


def request(given):
    return {"schemaVersion": "gefi.approved-calculation-input.v1", "projectId": "p1", "definitionId": "study", "version": 1, "materialSha256": "a" * 64, "approvedOnVersion": 1,
            "reviewerId": "reviewer", "dependencyId": "backtest-input", "modelVersion": VERSION, "inputSha256": _sha(given), "input": given}


def output(given):
    return run(request(given), {})


def ledger(given):
    """Money in and out of one account for every filled order, without `backtest.py`."""
    strategy, costs, bars, cash = given["strategy"], given["plan"]["costs"], given["bars"]["AAA"], F(given["plan"]["openingCash"])
    mids = [F(row["mid"]) for row in bars]
    for t in range(0, len(bars), strategy["holdBars"]):
        if t < strategy["slowBars"]:
            continue
        move = mids[t] - mids[t - strategy["slowBars"]]
        side = (move > 0) - (move < 0)
        enter, leave = t + costs["latencyBars"], t + strategy["holdBars"] + costs["latencyBars"]
        if not side or side < 0 and not strategy["shortAllowed"] or leave >= len(bars):
            continue
        quantity = F(strategy["quantity"])
        for bar, direction in ((enter, side), (leave, -side)):
            value = quantity * mids[bar]
            rate = F(costs["feeBps"]) + F(costs["halfSpreadBps"]) + F(costs["impactBpsPerParticipation"]) * quantity / F(bars[bar]["volume"])
            cash -= direction * value + value * rate / 10_000
        annual = F(costs["fundingBpsAnnual"] if side > 0 else costs["borrowBpsAnnual"])
        cash -= quantity * mids[enter] * annual / 10_000 * (leave - enter) / 360
    return cash


class Case(unittest.TestCase):
    def refuses(self, code, work):
        with self.assertRaises((Refused, NumericalError)) as caught:
            work()
        self.assertEqual(caught.exception.code, code)


class RunTests(Case):
    def test_reconciles_to_an_account_for_many_paths(self):
        rng = random.Random(1548)
        for i in range(25):
            given = config([rng.choice((-2, -1, 1, 2)) for _ in range(50)], strategy__holdBars=rng.choice((1, 2, 5)), strategy__shortAllowed=i % 2 == 0)
            result = output(given)
            self.assertEqual(F(result["result"]["measures"]["closingCash"]), ledger(given))
            self.assertEqual(sum(F(row["net"] or 0) for row in result["slots"]), ledger(given) - 100_000)
            self.assertEqual(F(result["summary"]["net"]), round((ledger(given) - 100_000) * 10**12) / F(10**12))

    def test_every_decision_date_is_listed_with_its_state(self):
        given = config(strategy__shortAllowed=False)
        result = output(given)
        self.assertEqual([row["date"] for row in result["slots"]], [row["date"] for row in given["bars"]["AAA"][::2]])
        states = {row["state"] for row in result["slots"]}
        self.assertLessEqual({"no_signal_yet", "flat", "traded"}, states)
        self.assertTrue(all((row["net"] is None) == (row["state"] not in ("flat", "traded", "no_signal_yet")) for row in result["slots"]))

    def test_later_prices_cannot_change_an_earlier_slot(self):
        given = config()
        changed = copy.deepcopy(given)
        for row in changed["bars"]["AAA"][40:]:
            row["mid"] = "1"
        a, b = output(given)["slots"], output(changed)["slots"]
        # A slot decided on bar t is settled by bar t + hold + latency.
        self.assertEqual(a[:19], b[:19])
        self.assertNotEqual(a, b)

    def test_crowded_and_unfunded_orders_are_left_out_with_a_reason(self):
        crowded = output(config(strategy__quantity="20000"))
        self.assertIn("over_capacity", {row["state"] for row in crowded["slots"]})
        self.assertEqual(crowded["result"]["counts"]["observed"], 0)
        poor = output(config(plan__openingCash="500"))
        self.assertEqual(poor["result"]["counts"]["observed"], 0)
        self.assertEqual({row["net"] for row in poor["slots"] if row["state"] not in ("flat", "no_signal_yet")}, {None})

    def test_refusals(self):
        cases = {"CHANGE_NEEDS_APPROVAL": lambda: run(request(config()), {"quantity": "1"}),
                 "INPUT_NOT_APPROVED": lambda: run(request(config()) | {"input": config(maxOrders=99)}, {}),
                 "DATA_NOT_PERMITTED": lambda: output(config(feed__classification="customer")),
                 "UNSUPPORTED_TREND_RULE": lambda: output(config(strategy__rule="exec")),
                 "BUDGET_EXCEEDED": lambda: output(config(maxOrders=2)),
                 "SAME_BAR_FILL": lambda: output(config(plan__costs=config()["plan"]["costs"] | {"latencyBars": 0})),
                 "COSTS_REQUIRED": lambda: output(config(plan__costs=config()["plan"]["costs"] | {"feeBps": "0", "halfSpreadBps": "0", "impactBpsPerParticipation": "0"})),
                 "AFTER_CUTOFF": lambda: output(config(plan__informationCutoff="2027-01-31T00:00:00Z")),
                 "BENCHMARK_REQUIRED": lambda: output(config(plan__benchmarks=[])),
                 "INPUT_FIELDS": lambda: output(config() | {"code": "print()"}),
                 "PLAN_INVALID": lambda: output(config(plan__informationCutoff="31 December 2020")),
                 "NUMBER_INVALID": lambda: output(config(plan__costs=config()["plan"]["costs"] | {"feeBps": "1e30000000"})),
                 "BAR_INVALID": lambda: output(config(bars={"AAA": [row | {"mid": "0"} for row in feed(trending(60))]})),
                 "INPUT_TOO_LARGE": lambda: output(config(trending(2_001)))}
        for code, work in cases.items():
            with self.subTest(code=code):
                self.refuses(code, work)

    def test_every_malformed_entry_is_refused_with_a_reason(self):
        costs = config()["plan"]["costs"]
        cases = [{"plan__costs": costs | {name: bad}} for name in costs if name != "id" for bad in ("", "1,5", "-1", None, "NaN")]
        cases += [{f"plan__{name}": bad} for name in ("openingCash", "maxParticipation", "blockLength") for bad in ("", "-1", None)]
        cases += [{f"strategy__{name}": bad} for name in ("quantity", "holdBars", "fastBars", "slowBars") for bad in ("", "-1", None)] + [{"maxOrders": None}, {"plan__costs": {}}, {"plan__costs": None}]
        for change in cases:
            with self.subTest(change=change), self.assertRaises((Refused, NumericalError)):
                preview(config(**change))

    def test_preview_says_the_same_whatever_the_opening_cash(self):
        # A trade's result could otherwise be found by moving the opening cash until a later order stops being funded.
        shown = [preview(config(plan__openingCash=cash)) for cash in ("1", "1010", "1049.5", "100000")]
        self.assertEqual(shown, [shown[0]] * 4)
        self.assertNotIn("not_funded", shown[0]["states"])
        self.assertIn("not_funded", {row["state"] for row in output(config(plan__openingCash="1010"))["slots"]})

    def test_preview_says_when_a_study_is_too_short_to_decide(self):
        shown = preview(config(plan__blockLength=5))
        self.assertEqual((shown["blocks"], shown["blocksNeeded"]), (shown["states"]["fillable"] // 5, 20))
        self.assertEqual(output(config(plan__blockLength=5))["result"]["status"], "inconclusive")

    def test_preview_counts_exclusions_and_says_nothing_about_performance(self):
        given = config(strategy__quantity="20000")
        shown = preview(given)
        slots = output(given)["slots"]
        self.assertEqual(shown["decisions"], len(slots))
        self.assertEqual(shown["states"]["over_capacity"], sum(row["state"] == "over_capacity" for row in slots))
        self.assertEqual(shown["spend"]["amount"], "0")
        for word in ("net", "gross", "status", "passed", "interval"):
            self.assertNotIn(f'"{word}"', json.dumps(shown))


class CompareTests(Case):
    def grid(self, **second):
        runs = []
        for name, moves in (("steady", trending(120)), ("delayed", choppy(120))):
            for build in ({}, {"strategy__rule": "channel_breakout", "strategy__slowBars": 6, **second}):
                runs.append({"key": f"{name}-{len(runs) % 2}", "output": output(config(moves, feed__id=name, **build))})
        return runs

    def test_two_feeds_by_two_builds_reverses_and_is_never_pooled(self):
        runs = self.grid()
        result = compare(runs)
        self.assertEqual([row["feed"]["id"] for row in result["feeds"]], ["steady", "delayed"])
        self.assertTrue(result["directionChanges"])
        self.assertIsNone(result["pooled"])
        for i, row in enumerate(result["feeds"]):
            a, b = runs[2 * i]["output"], runs[2 * i + 1]["output"]
            matched = {x["id"] for x in a["slots"] if x["net"]} & {x["id"] for x in b["slots"] if x["net"]}
            expected = sum(F(x["net"]) for x in b["slots"] if x["id"] in matched) - sum(F(x["net"]) for x in a["slots"] if x["id"] in matched)
            self.assertLess(abs(F(row["difference"]) - expected), F(1, 10**11))
            self.assertEqual((row["matchedSlots"], set(row["leftOut"])), (len(matched), {x["id"] for x in a["slots"]} - matched))
            low, high = row["meanDifferenceInterval"]["lower"], row["meanDifferenceInterval"]["upper"]
            self.assertIsNone(row["undecided"])
            self.assertEqual(row["leader"], None if low <= 0 <= high else row["runs"][low > 0])

    def test_a_long_block_names_no_leader_and_shows_no_interval(self):
        # One block as long as the run repeats a single mean, which used to exclude zero every time.
        runs = [{"key": row["key"], "output": output(config(moves, feed__id="steady", plan__blockLength=60, **build))} for row, moves, build in
                (({"key": "a"}, trending(120), {}), ({"key": "b"}, trending(120), {"strategy__rule": "channel_breakout", "strategy__slowBars": 6}))]
        row, = compare(runs)["feeds"]
        self.assertEqual((row["meanDifferenceInterval"], row["leader"]), (None, None))
        self.assertIn("at least 20 blocks", row["undecided"])
        for run_ in runs:
            self.assertEqual((run_["output"]["result"]["status"], run_["output"]["result"]["benchmarks"]["cash"]["uncertainty"]["interval"]), ("inconclusive", None))

    def test_order_reverses_only_between_two_named_leaders(self):
        runs = self.grid()
        self.assertTrue(compare(runs)["directionChanges"])
        # The same totals on too few blocks still differ in sign, and no longer count as a reversal.
        for row in runs:
            row["output"]["setup"]["plan"] = row["output"]["setup"]["plan"] | {"blockLength": 20}
        result = compare(runs)
        self.assertEqual(len({F(row["difference"]) > 0 for row in result["feeds"]}), 2)
        self.assertFalse(result["directionChanges"])

    def test_the_same_result_twice_has_no_leader(self):
        base = output(config())
        twin = copy.deepcopy(base)
        twin["strategy"]["fastBars"] = 2  # unused by this rule, so the figures are equal
        row, = compare([{"key": "a", "output": base}, {"key": "b", "output": twin}])["feeds"]
        self.assertEqual((row["difference"], row["leader"], row["largest"]), ("0.000000000000", None, []))

    def test_comparisons_that_would_mislead_are_refused(self):
        runs = self.grid()
        costs = config()["plan"]["costs"] | {"feeBps": "5"}
        for name, change in {"cost policy": {"plan__costs": costs}, "cutoff": {"plan__informationCutoff": "2027-11-30T00:00:00Z"}, "baseline": {"plan__benchmarks": ["hold:AAA"]},
                             "horizon": {"strategy__holdBars": 3}, "currency": {"feed__currency": "EUR"}}.items():
            with self.subTest(name=name):
                other = {"key": "other", "output": output(config(trending(120), feed__id="steady", strategy__slowBars=6, **change))}
                self.refuses("SETUP_DIFFERS", lambda: compare([runs[0], other]))
        shorter = {"key": "short", "output": output(config(trending(100), feed__id="steady", strategy__slowBars=6))}
        self.refuses("SETUP_DIFFERS", lambda: compare([runs[0], shorter]))
        for bad in (runs[:1], runs[:3], [runs[0], runs[0]], [runs[0], runs[2]], runs + runs[:1]):
            self.refuses("COMPARISON_INVALID", lambda: compare(bad))
        result = runs[1]["output"]["result"] | {"status": "incomplete"}
        unfinished = runs[1] | {"output": runs[1]["output"] | {"result": result}}
        self.refuses("RUN_INCOMPLETE", lambda: compare([runs[0], unfinished, *runs[2:]]))

    def test_entry_point(self):
        given = config()
        self.assertEqual(main({"operation": "run", "request": request(given), "changes": {}}), output(given))
        self.assertEqual(main({"operation": "preview", "input": given}), preview(given))


if __name__ == "__main__":
    unittest.main()
