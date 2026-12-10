import copy
import json
import unittest
from unittest.mock import patch

import gfm58_frozen_pairs as study


class FrozenPairsStudyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol = json.loads(study.PROTOCOL.read_bytes())
        cls.tapes = study.make_tapes(cls.protocol)
        cls.report = study.execute()

    def test_retained_attempt_and_input_bindings_replay(self):
        self.assertEqual(study.encode(self.report), study.RETAINED.read_bytes())
        self.assertEqual(self.report["protocolSha256"], study.digest(study.PROTOCOL.read_bytes()))
        self.assertEqual(self.report["sampleSize"], 6)
        self.assertEqual(self.report["registeredEmpiricalExperiment"], "not_run")
        self.assertEqual(self.report["syntheticOutcome"], "inconclusive")
        self.assertLess(self.report["bootstrap95PercentileInterval"][0], 0)
        self.assertGreater(self.report["bootstrap95PercentileInterval"][1], 0)
        for case, tape in self.tapes.items():
            self.assertEqual(self.report["cases"][case]["tapeSha256"], study.digest(study.encode(tape)))

    def test_future_price_changes_neither_fit_nor_earlier_entries(self):
        tape = copy.deepcopy(self.tapes["reversion-a"])
        first_decision = self.report["cases"]["reversion-a"]["trades"][0]["decisionBar"]
        fit, plan, _ = study.frozen_positions(tape, self.protocol)
        for bar in range(first_decision + 1, len(tape["closesUtc"])):
            tape["prices"]["x"][bar] += 300 + bar
            tape["prices"]["y"][bar] += 40 + bar * bar
        changed_fit, replanned, _ = study.frozen_positions(tape, self.protocol)
        self.assertEqual(fit, changed_fit)
        keys = ("decisionBar", "entryBar", "direction", "hedgeRatio")
        self.assertEqual([plan[0][k] for k in keys], [replanned[0][k] for k in keys])
        self.assertLess(fit["lastUtc"], plan[0]["decisionUtc"])
        self.assertEqual(fit["beta"], 1.25)

    def test_delay_and_recall_remain_separate_from_primary_cases(self):
        cases = self.report["cases"]
        ordinary, delayed, recalled = (
            cases[k]["trades"][0] for k in ("reversion-a", "delayed-fill", "borrow-recall")
        )
        self.assertEqual(delayed["decisionUtc"], ordinary["decisionUtc"])
        self.assertEqual((ordinary["entryBar"] - ordinary["decisionBar"],
                          delayed["entryBar"] - delayed["decisionBar"]), (1, 3))
        self.assertEqual(recalled["exitReason"], "borrow_recalled")
        self.assertEqual(recalled["recalledLegs"], ["y"])
        self.assertEqual(recalled["exitUtc"], "2026-01-13T21:00:00+00:00")
        self.assertLess(recalled["exitUtc"], recalled["scheduledExitUtc"])
        self.assertEqual(cases["borrow-recall"]["schedule"], cases["reversion-a"]["schedule"])
        self.assertTrue(set(("delayed-fill", "borrow-recall")).isdisjoint(self.report["primaryCases"]))

    def test_break_and_both_unrelated_controls_are_retained(self):
        cases = self.report["cases"]
        self.assertLess(cases["structural-break"]["metrics"]["netPnl"], 0)
        self.assertEqual(cases["structural-break"]["trades"][0]["exitReason"], "stop")
        self.assertTrue(cases["unrelated-a"]["trades"])
        self.assertEqual(cases["unrelated-b"]["trades"], [])
        self.assertTrue({"unrelated-a", "unrelated-b"}.issubset(self.report["primaryCases"]))

    def test_opening_rate_is_applied_to_the_next_close_for_each_leg(self):
        tape = copy.deepcopy(self.tapes["reversion-a"])
        lo = self.report["cases"]["reversion-a"]["trades"][0]["entryBar"]
        baseline = study.evaluate_case(tape, self.protocol)
        tape["terms"]["y"]["borrowPerBar"][lo] = "0.0112"
        tape["terms"]["x"]["fundingPerBar"][lo] = "0.0204"
        changed = study.evaluate_case(tape, self.protocol)
        bar = lo + 1 - self.protocol["formationBars"]
        borrow_delta = 0.01 * tape["prices"]["y"][lo]
        funding_delta = 0.02 * 1.25 * tape["prices"]["x"][lo]
        for key, expected in (("borrowCost", borrow_delta), ("fundingCost", funding_delta)):
            self.assertAlmostEqual(changed["ledger"][bar][key] - baseline["ledger"][bar][key], expected)
            self.assertEqual(changed["ledger"][bar - 1][key], baseline["ledger"][bar - 1][key])
            self.assertEqual(changed["ledger"][bar + 1][key], baseline["ledger"][bar + 1][key])
        legs = changed["trades"][0]["independentPerLeg"]
        self.assertEqual((legs["y"]["fundingCost"], legs["x"]["borrowCost"]), (0, 0))

    def test_modified_ledger_and_clock_fail_closed(self):
        original = study.pairs_financing._finance_schedule

        def substituted_ledger(*args):
            trades, rows = original(*args)
            rows[2]["fundingCost"] += 0.1
            return trades, rows

        tape = copy.deepcopy(self.tapes["reversion-a"])
        with patch.object(study.pairs_financing, "_finance_schedule", side_effect=substituted_ledger):
            with self.assertRaisesRegex(ValueError, "fundingCost"):
                study.evaluate_case(tape, self.protocol)
        tape["closesUtc"] = tape["closesUtc"].copy()
        tape["closesUtc"][9] = tape["closesUtc"][8]
        with self.assertRaisesRegex(ValueError, "misaligned"):
            study.evaluate_case(tape, self.protocol)


if __name__ == "__main__":
    unittest.main()
