import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.cap_table import cap_table
from record_model_evidence import assert_subset

CASES = json.loads(Path(__file__).with_name("cap-table-fixtures.json").read_text())[
    "cases"
]


class CapTableTests(unittest.TestCase):
    def test_hand_replay_pool_timing_and_share_conservation(self):
        for case in CASES:
            result = cap_table(case["input"])
            assert_subset(case["expected"], result, 0)
            self.assertEqual(result["ownershipResidualShares"], "0")
            for event in result["trace"]:
                self.assertEqual(event["outstandingResidualShares"], "0")
                self.assertEqual(event["fullyDilutedResidualShares"], "0")
            fractions = [
                r["knownFullyDilutedOwnership"] for r in result["ownership"]
            ] + [result["unallocatedPoolOwnership"]]
            self.assertEqual(
                sum(
                    Fraction(int(r["numerator"]), int(r["denominator"]))
                    for r in fractions
                ),
                1,
            )

    def test_idempotent_event_and_conflicting_duplicate(self):
        config = copy.deepcopy(CASES[2]["input"])
        config["events"].append(copy.deepcopy(config["events"][0]))
        result = cap_table(config)
        self.assertEqual(result["knownFullyDilutedShares"], "2400")
        self.assertEqual(result["trace"][-1]["status"], "duplicate_ignored")
        config["events"][-1]["payload"]["shares"] = "101"
        with self.assertRaisesRegex(NumericalError, "EVENT_ID_CONFLICT"):
            cap_table(config)

    def test_overdrawn_transfer_unvested_and_fractional_split(self):
        for index, key, value in [
            (1, "shares", "1001"),
            (2, "shares", "41"),
            (3, "vestedShares", "31"),
        ]:
            config = copy.deepcopy(CASES[2]["input"])
            config["events"][index]["payload"][key] = value
            with self.assertRaises(NumericalError):
                cap_table(config)
        config = copy.deepcopy(CASES[2]["input"])
        config["events"][-1]["payload"] = {"numerator": 3, "denominator": 1}
        with self.assertRaisesRegex(
            NumericalError, "FRACTIONAL_SHARE_OR_STRIKE_UNSUPPORTED"
        ):
            cap_table(config)

    def test_unresolved_instruments_not_complete_fully_diluted(self):
        config = copy.deepcopy(CASES[0]["input"])
        config["events"] = []
        config["unresolvedInstruments"] = [
            {"id": "safe", "kind": "unknown_conversion_terms"}
        ]
        result = cap_table(config)
        self.assertEqual(result["unresolvedInstrumentCount"], 1)
        self.assertEqual(
            result["fullyDilutedStatus"], "unavailable_unresolved_instruments"
        )
        config["events"] = CASES[0]["input"]["events"]
        with self.assertRaisesRegex(NumericalError, "ROUND_TERMS_REQUIRED"):
            cap_table(config)

    def test_immutable_simulation_and_invalid_contract(self):
        config = copy.deepcopy(CASES[2]["input"])
        original = copy.deepcopy(config)
        cap_table(config)
        self.assertEqual(config, original)
        config["securityPolicy"] = "assume_preferred_is_common"
        with self.assertRaises(NumericalError):
            cap_table(config)


if __name__ == "__main__":
    unittest.main()
