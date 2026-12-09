"""Collected independent roll/cash reference cases; synthetic development only."""
from copy import deepcopy
from decimal import localcontext, ROUND_FLOOR
from fractions import Fraction as F
import json
import unittest
from unittest.mock import patch

from gefi_quant.cash import NumericalError
from gfm51_roll_development import (
    EVAL, cash_ledger, check_producer, configuration, display, evaluate,
    independent, load, trend_following, validate,
)


def number(value):
    return F(int(value["numerator"]), int(value["denominator"]))


class TrendRollDevelopmentTests(unittest.TestCase):
    def setUp(self):
        self.plan, self.fixture = load()

    def panel(self, key):
        return next(x for x in self.fixture["panels"] if x["id"] == key)

    def test_complete_retained_exercise_reproduces_without_the_registered_runner(self):
        archive = json.loads((EVAL / "results/gfm51-roll-development/development-1.json").read_bytes())
        actual = evaluate(self.plan, self.fixture)
        self.assertEqual(actual, {k: v for k, v in archive.items() if k != "execution"})
        self.assertFalse(actual["holdoutExecuted"])
        self.assertEqual(actual["empiricalPerformance"], "not_measured")
        self.assertEqual(sum(len(p["conventions"]) for p in actual["panels"]), 15)

    def test_hand_outgoing_loss_and_incoming_short_do_not_book_the_mark_gap(self):
        panel = self.panel("front-reversal")
        oracle = independent(self.plan, self.fixture, panel, 4)
        ledger = cash_ledger(self.plan, self.fixture, panel, 4, oracle["positions"])
        before, roll, after = ledger["rows"][3:6]
        # Outgoing126->120 on one long contract: -60USD. Entry at126 costs0.63.
        self.assertEqual((before["contract"], before["positionContracts"]), ("front", 1))
        self.assertEqual(number(before["grossPnlUSD"]), -60)
        self.assertEqual(number(before["costUSD"]), F(63, 100))
        # At the roll close, close one FRONT at120 and open one short DEFERRED
        # at164; mark next day165: -10USD and (120+164)*10*5/10000=1.42fees.
        self.assertEqual((roll["contract"], roll["previousContracts"], roll["positionContracts"]), ("deferred", 1, -1))
        self.assertEqual(number(roll["grossPnlUSD"]), -10)
        self.assertEqual(number(roll["costUSD"]), F(142, 100))
        self.assertEqual(number(roll["cashAfterUSD"]), F(9992795, 100))
        self.assertEqual(number(after["grossPnlUSD"]), -10)
        self.assertEqual(oracle["returns"][4], F(120, 126) - 1)
        self.assertNotEqual(oracle["returns"][4], F(164, 126) - 1)
        self.assertNotEqual(number(before["grossPnlUSD"]), 440)  # mark gap is not P&L

    def test_unchanged_exposure_still_requires_two_contract_roll_legs(self):
        panel = self.panel("deferred-reversal")
        oracle = independent(self.plan, self.fixture, panel, 6)
        money = cash_ledger(self.plan, self.fixture, panel, 6, oracle["positions"])
        row = money["rows"][6]
        self.assertEqual((row["previousContracts"], row["positionContracts"], row["contractLegs"]), (1, 1, 2))
        self.assertEqual(oracle["rows"][6]["cost"], 0)
        self.assertEqual(number(row["costUSD"]), F(11, 10))
        self.assertEqual(number(row["grossPnlUSD"]), 20)

    def test_flat_roll_has_no_contracts_and_no_fabricated_roll_fee(self):
        panel = self.panel("flat-then-trend")
        for roll in (4, 6):
            oracle = independent(self.plan, self.fixture, panel, roll)
            row = cash_ledger(self.plan, self.fixture, panel, roll, oracle["positions"])["rows"][roll]
            self.assertEqual((row["previousContracts"], row["positionContracts"], row["contractLegs"]), (0, 0, 0))
            self.assertEqual(number(row["costUSD"]), 0)

    def test_parallel_price_level_gap_preserves_normalized_returns_not_dollar_notional(self):
        panel = self.panel("parallel-rising")
        rows = [independent(self.plan, self.fixture, panel, roll) for roll in (4, 6, 8)]
        self.assertTrue(all(x["returns"] == rows[0]["returns"] for x in rows))
        self.assertTrue(all(x["positions"] == rows[0]["positions"] for x in rows))
        money = [cash_ledger(self.plan, self.fixture, panel, roll, oracle["positions"])
                 for roll, oracle in zip((4, 6, 8), rows)]
        self.assertNotEqual(money[0]["grossPnlUSD"], money[1]["grossPnlUSD"])
        self.assertEqual(rows[0]["returns"][4], F(1, 10))

    def test_cash_and_fixed_order_attribution_reconcile_for_every_convention(self):
        report = evaluate(self.plan, self.fixture)
        negatives = 0
        for panel in report["panels"]:
            for row in panel["conventions"]:
                cash = row["fixedContractCash"]
                gross, fees, net = (number(cash[k]) for k in ("grossPnlUSD", "costUSD", "netPnlUSD"))
                self.assertEqual(gross - fees, net)
                self.assertEqual(number(cash["endingCashUSD"]) - 100000, net)
                for entry in cash["rows"]:
                    self.assertEqual(number(entry["cashBeforeUSD"]) + number(entry["grossPnlUSD"]) - number(entry["costUSD"]), number(entry["cashAfterUSD"]))
                a = row["rollSensitivityVsNominal"]
                self.assertEqual(sum(number(a[k]) for k in ("heldPriceEffectUSD", "signalEffectUSD", "feeEffectUSD")), number(a["netPnlDeltaUSD"]))
                self.assertEqual(number(a["bridgeResidualUSD"]), 0)
                negatives += net < 0
        self.assertGreater(negatives, 0)  # losing authored panel remains visible

    def test_fixed_parameters_costs_and_lag_never_tuned_and_inputs_immutable(self):
        before = deepcopy((self.plan, self.fixture))
        result = evaluate(self.plan, self.fixture)
        for panel in result["panels"]:
            for row in panel["conventions"]:
                cfg = row["configuration"]
                for key in ("parameters", "executionLagBars", "costBpsPerUnitTurnover"):
                    self.assertEqual(cfg[key], self.plan["fixed"][key])
                for bar in row["producer"]["bars"][:3]:
                    self.assertIsNone(bar["signal"])
                    self.assertEqual(F(bar["exposureOverNextInterval"]), 0)
        self.assertEqual((self.plan, self.fixture), before)

    def test_future_quotes_cannot_change_earlier_signals_or_cash(self):
        panel = self.panel("front-reversal")
        cfg = configuration(self.plan, self.fixture, panel, 4)
        original = trend_following(cfg)
        changed = deepcopy(cfg)
        for bar in changed["bars"][9:]:
            bar["close"] = str(F(bar["close"]) * 3)
        self.assertEqual(original["bars"][:9], trend_following(changed)["bars"][:9])

    def test_producer_round_trip_mismatch_is_refused(self):
        panel = self.panel("front-reversal")
        actual = trend_following(configuration(self.plan, self.fixture, panel, 4))
        oracle = independent(self.plan, self.fixture, panel, 4)
        for mutate in (lambda x: x["bars"][4].update(exposureOverNextInterval="1"),
                       lambda x: x["bars"].pop(),
                       lambda x: x["bars"][4].update(date="2027-01-01"),
                       lambda x: x["strategy"].update(intervals=11),
                       lambda x: x["strategy"].update(netReturn="0"),
                       lambda x: x.update(modelVersion="trend-following-unknown")):
            bad = json.loads(json.dumps(actual)); mutate(bad)
            with self.assertRaises(ValueError):
                check_producer(bad, oracle, F(self.plan["criteria"]["roundedProducerTolerance"]))

    def test_missing_roll_close_and_disordered_timestamp_refuse(self):
        panel = self.panel("front-reversal")
        for mutate in (lambda x: x["bars"][4].update(rollFromClose=None),
                       lambda x: x["bars"][4].update(date=x["bars"][3]["date"])):
            bad = configuration(self.plan, self.fixture, panel, 4); mutate(bad)
            with self.assertRaises(NumericalError):
                trend_following(bad)

    def test_invalid_financial_units_marks_and_fixed_settings_refuse(self):
        for mutate in (lambda x: x.update(currency="EUR"),
                       lambda x: x.update(multiplier="0"),
                       lambda x: x["panels"][0]["front"].__setitem__(2, "0"),
                       lambda x: x["panels"][0]["front"].pop()):
            bad = deepcopy(self.fixture); mutate(bad)
            with self.assertRaises(ValueError): validate(self.plan, bad)
        bad = deepcopy(self.plan); bad["fixed"]["executionLagBars"] = 2
        with self.assertRaises(ValueError): validate(bad, self.fixture)

    def test_source_and_fixture_digest_mismatch_refuses_before_execution(self):
        with patch("gfm51_roll_development.digest", return_value="0" * 64):
            with self.assertRaisesRegex(ValueError, "fixture digest mismatch"): load()
        from gfm51_roll_development import digest
        with patch("gfm51_roll_development.digest", side_effect=lambda path: digest(path) if "fixtures" in str(path) else "0" * 64):
            with self.assertRaisesRegex(ValueError, "producer source mismatch"): load()

    def test_display_rounding_is_half_even_independent_of_caller_context(self):
        with localcontext() as context:
            context.rounding = ROUND_FLOOR
            self.assertEqual(display(F(1, 2000000000000)), "0.000000000000")
            self.assertEqual(display(F(3, 2000000000000)), "0.000000000002")


if __name__ == "__main__":
    unittest.main()
