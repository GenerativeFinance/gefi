"""Model-owned replay controls; numerical fixtures are not empirical holdouts."""
from copy import deepcopy
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import unittest

import gfm63_calendar_rule_replay as study


class FixedCalendarReplayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol, cls.fixtures = study.load()
        cls.result = study.run(cls.protocol, cls.fixtures)

    def source(self, identifier):
        return deepcopy(next(r for r in self.fixtures["episodes"] if r["id"] == identifier))

    def observed(self, identifier):
        return next(r for r in self.result["observations"] if r["id"] == identifier)

    def test_independent_builder_reproduces_frozen_inputs_and_references(self):
        path = study.PLATFORM / self.protocol["fixture"]["builderPath"]
        self.assertEqual(sha256(path.read_bytes()).hexdigest(), self.protocol["fixture"]["builderSha256"])
        spec = importlib.util.spec_from_file_location("independent_calendar_fixtures", path)
        builder = importlib.util.module_from_spec(spec); spec.loader.exec_module(builder)
        self.assertEqual(builder.build(), self.fixtures)
        self.assertNotIn("gefi_quant", path.read_text().split("import argparse", 1)[1])

    def test_registered_reference_and_identity_criteria_are_collected_nonempty(self):
        self.assertEqual(self.result["status"], "passed", self.result["criterionOutcomes"])
        self.assertEqual(len(self.result["metrics"]), 8)
        self.assertTrue(all(m["value"] == 0 and m["denominator"] > 0 for m in self.result["metrics"]))
        self.assertEqual(len(self.result["observations"]), 8)
        self.assertTrue(all(c["passed"] for c in self.result["independentChecks"]))
        self.assertEqual(self.result["admission"], "not_admitted")

    def test_seasonal_reversal_and_negative_pnl_are_preserved(self):
        row = self.observed("held-seasonal-reversal")
        self.assertEqual(study.fraction(row["strategy"]["summary"]["grossMajor"]), -3000)
        self.assertEqual(study.fraction(row["strategy"]["summary"]["netMajor"]), -3108)
        self.assertEqual(study.fraction(row["baseline"]["summary"]["netMajor"]), -6074)
        self.assertEqual(study.fraction(row["grossRollContributionMajor"]), 3000)
        self.assertEqual(study.fraction(row["netRollContributionMajor"]), 2966)

    def test_unequal_contract_sizes_reconcile_units_and_actual_per_contract_fees(self):
        row = self.observed("held-contract-sizes")
        self.assertEqual(row["entryDecision"]["plan"]["quantities"], {"NEAR": 1, "FAR": 2, "NEXT": 4})
        summary = row["strategy"]["summary"]
        self.assertEqual(study.fraction(summary["feesMajor"]), 28)
        self.assertEqual(study.fraction(summary["totalCostsMajor"]), 124)
        self.assertEqual(study.fraction(summary["netMajor"]), 1876)
        self.assertEqual(self.result["controls"]["naiveUnequalContractCounts"]["errorCode"], "UNIT_MISMATCH")
        for ledger in row["strategy"]["ledgers"]:
            self.assertEqual(study.fraction(ledger["summary"]["unitResidual"]), 0)

    def test_exclusive_delivery_cutoff_breach_and_known_date_recovery(self):
        row = self.observed("held-delivery-breach")
        self.assertEqual(row["status"], "excluded_contract")
        self.assertIsNone(row["strategy"])
        self.assertEqual(row["cutoffControl"]["errorCode"], "CONTRACT_EXIT_OR_DELIVERY_WINDOW")
        changed = self.source("held-delivery-breach")
        changed["contracts"]["NEAR"]["exitBeforeDate"] = "2027-05-07"
        # RollMay6 becomes safe, but no-roll exitMay7 still fails the exclusive cutoff.
        recovered = study.episode(changed, study.Recorder())
        self.assertEqual(recovered["status"], "completed")
        self.assertIsNone(recovered["baseline"])
        self.assertIsNone(recovered["netRollContributionMajor"])

    def test_signed_and_zero_marks_remain_in_pnl_with_log_carry_unavailable(self):
        row = self.observed("held-signed-zero-marks")
        self.assertEqual(study.fraction(row["strategy"]["summary"]["grossMajor"]), 2000)
        self.assertEqual(study.fraction(row["strategy"]["summary"]["netMajor"]), 1892)
        self.assertEqual(study.fraction(row["grossRollContributionMajor"]), 4000)
        for ledger in row["strategy"]["ledgers"]:
            for key in ("entryCurve", "exitCurve"):
                self.assertEqual(ledger[key]["logCarry"], {"status": "unavailable", "value": None, "reason": "NONPOSITIVE_FUTURES_PRICE"})
        # A price-level shift is neither necessary nor allowed to manufacture a log.
        inputs = [c["input"] for c in self.result["producerCalls"] if c["engine"] == "marks" and c["input"]["entryDate"] == "2027-07-06"]
        self.assertEqual(inputs[0]["near"]["entryPrice"], "0")

    def test_liquidity_denominators_and_unresolved_holdings_are_visible(self):
        self.assertEqual(self.result["population"]["heldoutStates"], {
            "completed": 3, "excluded_contract": 1, "excluded_entry_liquidity": 1, "blocked_roll_liquidity": 1})
        row = self.observed("held-roll-thin")
        self.assertIsNone(row["strategy"])
        self.assertIsNotNone(row["baseline"])
        self.assertEqual(row["openContracts"], {"NEAR": -1, "FAR": 1})
        self.assertEqual(study.fraction(row["knownCostsThroughBlockMajor"]), 38)
        self.assertIsNone(row["netRollContributionMajor"])
        self.assertNotIn("held-roll-thin", self.result["descriptive"]["heldoutPaired"]["pairedIds"])
        self.assertIn("held-roll-thin", self.result["descriptive"]["heldoutStability"]["ids"])

    def test_roll_level_gap_is_not_recognized_as_profit(self):
        row = self.observed("dev-level-gap")
        self.assertEqual(study.fraction(row["rollGapPerUnit"]), 4)
        self.assertEqual(study.fraction(row["strategy"]["summary"]["grossMajor"]), 0)
        self.assertEqual(study.fraction(row["grossRollContributionMajor"]), 0)
        self.assertEqual(study.fraction(row["netRollContributionMajor"]), -34)

    def test_heldout_stability_is_fixed_contract_and_does_not_drop_blocked_positions(self):
        report = self.result["descriptive"]
        held = report["heldoutStability"]
        self.assertEqual((held["episodes"], held["transitions"]), (4, 12))
        self.assertEqual(study.fraction(held["persistenceMAE"]), 1)
        self.assertEqual(study.fraction(held["withinOneUnitFraction"]), study.F(5, 6))
        self.assertEqual(study.fraction(report["heldoutToDevelopmentMAERatio"]), 12)
        self.assertEqual(held["nonzeroLevelSignChanges"], 1)
        self.assertIsNone(held["uncertainty"])
        paired = report["heldoutPaired"]
        self.assertEqual(study.fraction(paired["strategy"]["grossMajor"]), 1000)
        self.assertEqual(study.fraction(paired["strategy"]["totalCostsMajor"]), 340)
        self.assertEqual(study.fraction(paired["strategy"]["netMajor"]), 660)
        self.assertEqual(study.fraction(paired["baseline"]["netMajor"]), -6226)

    def test_future_marks_cannot_change_entry_or_the_roll_schedule(self):
        row = self.source("held-contract-sizes")
        original = study.entry_signature(row)
        for mark in row["marks"][1:]:
            for quote in mark["quotes"]:
                quote.update(bid="-100", ask="200", bidSize=0, askSize=0)
        self.assertEqual(study.entry_signature(row), original)

    def test_closed_contract_later_marks_do_not_enter_rolled_pnl(self):
        row = self.source("dev-smooth")
        original = study.episode(row, study.Recorder())
        row["marks"][3]["quotes"][0].update(bid="5000.99", ask="5001.01")
        changed = study.episode(row, study.Recorder())
        self.assertEqual(changed["strategy"]["summary"], original["strategy"]["summary"])
        self.assertNotEqual(changed["baseline"]["summary"], original["baseline"]["summary"])

    def test_unavailable_exit_retains_the_rolled_position_and_known_costs(self):
        row = self.source("dev-smooth")
        row["marks"][3]["quotes"][2]["askSize"] = 0
        observed = study.episode(row, study.Recorder())
        self.assertEqual(observed["status"], "blocked_exit_liquidity")
        self.assertIsNone(observed["strategy"])
        self.assertEqual(observed["openContracts"], {"NEXT": -1, "FAR": 1})
        self.assertEqual(study.fraction(observed["knownCostsThroughBlockMajor"]), 74)

    def test_availability_floor_and_missing_adv_are_not_assumed_fills(self):
        row = self.source("dev-smooth")
        row["marks"][0]["quotes"][0]["availableAt"] = "2026-01-04T16:00:01Z"
        self.assertEqual(study.episode(row, study.Recorder())["status"], "excluded_entry_liquidity")
        row = self.source("dev-smooth")
        row["marks"][2]["quotes"][2]["availableAt"] = "2026-01-06T16:00:01Z"
        self.assertEqual(study.episode(row, study.Recorder())["status"], "blocked_roll_liquidity")
        row = self.source("dev-smooth"); row["averageDailyVolume"].pop("NEAR")
        self.assertEqual(study.episode(row, study.Recorder())["status"], "excluded_entry_liquidity")

    def test_nonintegral_multiplier_invalid_date_and_missing_timestamp_refuse(self):
        row = self.source("dev-smooth"); row["contracts"]["NEXT"]["multiplier"] = "333"
        with self.assertRaisesRegex(ValueError, "non_integral"):
            study.plan(row)
        row = self.source("dev-smooth"); row["contracts"]["NEXT"]["deliveryStart"] = "2026-02-30"
        with self.assertRaises(ValueError):
            study.plan(row)
        with self.assertRaises(ValueError):
            study.instant("2026-01-04")

    def test_corrupted_signed_net_and_legacy_cost_are_detected(self):
        def corrupt(name, supplied, output):
            if name == "marks" and "summary" in output:
                output["summary"]["exactNetMajor"] = study.ratio(study.fraction(output["summary"]["exactNetMajor"]) + 1)
            return output
        out = study.run(self.protocol, self.fixtures, corrupt)
        self.assertEqual(out["criterionOutcomes"]["ledger-attribution-errors"], "failed")
        self.assertEqual(out["status"], "failed")
        def corrupt_cost(name, supplied, output):
            if name == "attribution":
                output["totalCost"]["exact"] = study.ratio(study.fraction(output["totalCost"]["exact"]) + 1)
            return output
        self.assertEqual(study.run(self.protocol, self.fixtures, corrupt_cost)["status"], "failed")

    def test_fabricated_nonpositive_log_is_detected(self):
        def corrupt(name, supplied, output):
            if name == "marks" and "entryCurve" in output and study.F(supplied["near"]["entryPrice"]) <= 0:
                output["entryCurve"]["logCarry"] = {"status": "available", "value": 0, "reason": None}
            return output
        out = study.run(self.protocol, self.fixtures, corrupt)
        self.assertEqual(out["criterionOutcomes"]["signed-carry-errors"], "failed")

    def test_recorded_final_attempt_replays_without_rewriting_any_receipt(self):
        path = study.HERE / "results/gfm63-fixed-calendar-replay/final-attempt-1.json"
        self.assertTrue(path.is_file(), "retained registered attempt required")
        report = json.loads(path.read_bytes())
        self.assertEqual(report["evaluation"], self.result)
        self.assertEqual(report["protocolSha256"], sha256(study.PROTOCOL.read_bytes()).hexdigest())
        for source, expected in report["sourceSha256"].items():
            self.assertEqual(sha256((study.PLATFORM / source).read_bytes()).hexdigest(), expected)
        for source, expected in self.protocol["previousReceiptsSha256"].items():
            self.assertEqual(sha256((study.PLATFORM / source).read_bytes()).hexdigest(), expected)


if __name__ == "__main__":
    unittest.main()
