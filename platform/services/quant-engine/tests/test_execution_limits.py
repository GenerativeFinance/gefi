"""GF-M73 simulator, learned schedule and paper book: limits and accounting, worked out by hand."""
from fractions import Fraction as F
import unittest
from unittest import mock

from gefi_quant import execution_policy
from gefi_quant.cash import NumericalError
from gefi_quant.execution_policy import LCG_A, LCG_C, MASK, _bin, _Lcg, train_and_evaluate_policy
from gefi_quant.execution_sim import MAX_SHARES, compare_schedules, simulate_execution
from gefi_quant.paper_book_execution import replay_paper_execution
from test_execution_policy import config as policy, scenario
from test_execution_sim import bucket, compare_config, config as simulation, fr
from test_paper_book_execution import exact, quote, worked_input


class LimitTestCase(unittest.TestCase):
    def refused(self, code, call, *args):
        with self.assertRaises(NumericalError) as raised:
            call(*args)
        self.assertEqual(raised.exception.code, code)


class SimulatorTests(LimitTestCase):
    def test_missing_entries_are_zero(self):
        r = simulate_execution(simulation(schedule=[50]))
        self.assertEqual([(b["executedShares"], b["state"]) for b in r["buckets"]], [(50, "executed"), (0, "no_fill")])

    def test_cost_of_a_part_that_was_traded(self):
        # 50 shares at 1010 against 1000: 500 on 50,000 is 100 basis points. On the whole order of 100,000 it is 50.
        r = simulate_execution(simulation(schedule=[0, 50]))
        self.assertEqual(fr(r["executionShortfallBps"]), 100)

    def test_all_breaches_are_added(self):
        # Above the volume cap once, a negative entry once, and one entry after the last period.
        r = simulate_execution(simulation(schedule=[-5, 101, 7]))
        self.assertEqual(r["totalViolations"], 3)

    def test_differences_from_a_comparison(self):
        # Prices 1000 then 1010. All 100 shares are planned for the last period, or 50 and 50.
        cases = [{"id": name, "buckets": [bucket(0, 1000, "1000"), bucket(1, volume, last)],
                  "temporaryImpact": "0", "permanentImpact": "0"} for name, volume, last in (("up", 1000, "1010"), ("dry", None, "1020"))]
        c = {**compare_config([0, 100]), "forecastVolumes": [1000, 1000], "scenarios": cases}
        c["order"]["quantity"] = 100
        r = compare_schedules(c)["suppliedMinusBaseline"]["twap"]
        # Worst case, "dry": 100 missed shares at 20 against 50. That is 200 less 100 basis points.
        self.assertEqual(fr(r["worstTotalShortfallBps"]), 100)
        c["scenarios"] = [{**cases[0], "buckets": [bucket(0, None, "1000"), bucket(1, 1000, "1010")]}]
        # Only the plan for the last period completes when the first period has no volume.
        self.assertEqual(fr(compare_schedules(c)["suppliedMinusBaseline"]["twap"]["completionRate"]), 1)

    def test_input_limits(self):
        self.refused("IMPACT_RANGE", simulate_execution, simulation(eta="-0.1"))
        self.assertEqual(simulate_execution(simulation(schedule=[0] * 1000))["filledShares"], 0)
        self.refused("SCHEDULE_LENGTH", simulate_execution, simulation(schedule=[0] * 1001))
        self.refused("INVALID_SCHEDULE", simulate_execution, simulation(schedule=[MAX_SHARES + 1]))
        self.refused("FORECAST_PROFILE_ZERO", compare_schedules, {**compare_config([1]), "forecastVolumes": [0] * 4})
        self.refused("SCENARIO_COUNT", compare_schedules, {**compare_config([1]), "scenarios": compare_config([1])["scenarios"][:1] * 51})


def three_periods(**learning):
    """Buy 100, at most 50 a period. Prices are 1000, 1000 and 1100, and trading 50 of 1,000 shares adds 1%."""
    c = policy([scenario("t", ["1000", "1000", "1100"], (1000,) * 3, eta="0.2")],
               [scenario("h", ["1000", "1000", "1200"], (1000,) * 3, eta="0.2")],
               **{"remainingBins": 3, "actionGrid": ["0", "1"], "curveChunk": 1, **learning})
    return {**c, "forecastVolumes": [1000] * 3, "participationCap": "0.05"}


class PolicyTests(LimitTestCase):
    def test_values_of_each_choice(self):
        # 50 shares cost 500 at 1010 and 5,550 at 1111, and 50 missed shares cost 5,000: 50, 555 and 500 basis points.
        # Second period, 100 left: wait -555 - 500; trade -50 - 555. With 50 left: wait -555; trade -50.
        # First period: wait 0 plus the better -605; trade -50 plus the better -50.
        rows = train_and_evaluate_policy(three_periods(episodes=200))["training"]["qTable"]
        values = {(r["bucket"], r["remainingBin"]): r["actionValues"] for r in rows if any(r["visits"])}
        self.assertEqual(values, {(0, 2): [-605.0, -100.0], (1, 1): [-555.0, -50.0], (1, 2): [-1055.0, -605.0]})

    def test_untrained_states_are_counted(self):
        # Without exploring, two rounds wait first. After the third round the plan trades first, and then
        # reaches the second period with 50 left, which was never trained.
        for episodes, expected in ((2, 0), (3, 1)):
            r = train_and_evaluate_policy(three_periods(episodes=episodes, epsilon="0"))
            self.assertEqual(r["heldOut"]["results"][0]["unvisitedStateDecisions"], expected)

    def test_zero_chance_never_explores(self):
        # This seed makes the next random number exactly zero.
        generator = _Lcg(-LCG_C * pow(LCG_A, -1, MASK + 1) & MASK)
        self.assertFalse(generator.explore(F(0)))
        self.assertEqual(generator.x, 0)

    def test_groups_of_what_is_left(self):
        self.assertEqual([_bin(left, 100, 2) for left in (1, 49, 50, 99, 100)], [0, 0, 1, 1, 1])

    def test_worst_case_is_the_highest_cost(self):
        held = [scenario("low", ["1000", "1200"]), scenario("high", ["1000", "1400"])]
        r = train_and_evaluate_policy(policy(held=held))["heldOut"]["summary"]["schedules"]["twap"]
        # 50 of 100 shares at 1400 against 1000 cost 2,000 basis points.
        self.assertEqual(fr(r["worstTotalShortfallBps"]), 2000)

    def test_two_calculations_must_agree(self):
        run = execution_policy._run
        with mock.patch.object(execution_policy, "_run", lambda *a: {**run(*a), "filledShares": -1}):
            self.refused("SIMULATOR_CONSISTENCY", train_and_evaluate_policy, policy())

    def test_input_limits(self):
        self.refused("LEARNING_RATE_RANGE", train_and_evaluate_policy, policy(learningRate="1.1"))
        self.refused("ACTION_GRID_ORDER", train_and_evaluate_policy, policy(actionGrid=["0.5", "0.5"]))
        many = [scenario(f"t{i}", ["1000", "1100"]) for i in range(21)]
        self.refused("SCENARIO_COUNT", train_and_evaluate_policy, policy(many))
        self.assertEqual(len(train_and_evaluate_policy(policy(many[:20]))["training"]["scenarioIds"]), 20)


class PaperBookTests(LimitTestCase):
    def test_sale_after_prices_fell(self):
        c = worked_input()
        c["order"]["side"] = "sell"
        c["book"][0]["quote"] = quote(88, 92, 10, 10)
        r = replay_paper_execution(c)["runs"][0]["schedules"]["supplied"]
        # Four shares at 88. The middle price of 90 is 10 below the arrival price. One share was held before.
        self.assertEqual((r["buckets"][0]["filledShares"], r["buckets"][0]["positionShares"]), (4, -3))
        self.assertEqual(exact(r["buckets"][0]["executionCostMinor"]), 40 + 8 + F("3.52"))
        # Half of the volume of 6 allows three more shares in the third period. The middle price is 108, so 24 better.
        self.assertEqual((r["filledShares"], exact(r["marketMovementMinor"])), (7, 40 - 24))

    def test_equal_bid_and_ask(self):
        c = worked_input()
        c["book"][0]["quote"] = quote(100, 100, 10, 10)
        r = replay_paper_execution(c)["runs"][0]["schedules"]["supplied"]["buckets"][0]
        self.assertEqual((r["filledShares"], exact(r["fillPriceMinor"])), (4, 100))

    def test_input_limits(self):
        def change(**values):
            return {**worked_input(), **values}
        self.refused("BPS_RANGE", replay_paper_execution, change(feeBps="10001"))
        self.refused("BOOK_LENGTH", replay_paper_execution, change(book=worked_input()["book"][:1] * 101))
        self.refused("HORIZON_MISMATCH", replay_paper_execution, change(schedule=[4, 0, 4]))
        nine = {"book": worked_input()["book"][:1] * 9, "schedule": [0] * 9, "forecastVolumes": [1] * 9}
        self.assertEqual(len(replay_paper_execution(change(**nine, latencyBuckets=list(range(8))))["runs"]), 8)
        self.refused("LATENCY_COUNT", replay_paper_execution, change(**nine, latencyBuckets=list(range(9))))


if __name__ == "__main__":
    unittest.main()
