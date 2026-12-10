"""Collected replay of the preregistered GF-M48 construction-capitalization v1 synthetic protocol."""
import copy
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import gfm48_construction_capitalization as scorer  # noqa: E402

PROTOCOL = json.loads((scorer.ROOT / scorer.PROTOCOL_PATH).read_bytes())
FIXTURE = json.loads((scorer.ROOT / PROTOCOL["fixtures"]["path"]).read_bytes())
ATTEMPT = json.loads((scorer.RESULTS / "attempt-1.json").read_bytes())
DETERMINISTIC = ("protocol", "experimentId", "producerVersion", "producerSha256", "pinsVerified", "status",
                 "criteria", "cases", "refusals", "admission", "experimentStatusPerCall")


class ConstructionCapitalizationProtocol(unittest.TestCase):
    def test_registration_pins_and_scope(self):
        self.assertTrue(PROTOCOL["declaredBeforeExecution"])
        self.assertEqual(PROTOCOL["engine"], "gefi_quant.debt_construction.construction_capitalization")
        for pin in [PROTOCOL["producer"], *PROTOCOL["dependencies"], PROTOCOL["fixtures"]]:
            with self.subTest(pin["path"]):
                self.assertEqual(scorer.sha(pin["path"]), pin["sha256"])
        self.assertEqual(PROTOCOL["admission"].split(".")[0], "Not admitted")
        self.assertEqual({c["id"] for c in PROTOCOL["criteria"]},
                         {"exact-rows", "independent-recomputation", "closure", "capitalization-timing",
                          "commitment-bound", "denied-draw", "half-even", "blocked-prefix", "explicit-refusal",
                          "v1-preserved"})

    def test_retained_attempt_replays_exactly(self):
        replay = scorer.score()
        self.assertEqual(ATTEMPT["attempt"], 1)
        self.assertEqual({k: replay[k] for k in DETERMINISTIC}, {k: ATTEMPT[k] for k in DETERMINISTIC})
        self.assertEqual(replay["status"], "passed")
        self.assertEqual(replay["admission"], "not_admitted")
        self.assertEqual(replay["experimentStatusPerCall"], "not_run")
        self.assertTrue(all(c["status"] == "passed" and c["measured"] > 0 for c in replay["criteria"]))

    def test_every_case_and_refusal_is_scored(self):
        self.assertEqual([c["id"] for c in ATTEMPT["cases"]], [c["id"] for c in FIXTURE["cases"]])
        self.assertEqual([r["id"] for r in ATTEMPT["refusals"]], [r["id"] for r in FIXTURE["refusals"]])
        for case in FIXTURE["cases"]:
            with self.subTest(case["id"]):
                recorded = next(c for c in ATTEMPT["cases"] if c["id"] == case["id"])
                self.assertEqual(recorded["inputSha256"], scorer.canonical_digest(case["input"]))

    def test_hand_expectations_close_by_integer_arithmetic(self):
        # Independent of the producer: each expected row balances on its own.
        for case in FIXTURE["cases"]:
            for row in case["expected"]["periods"]:
                with self.subTest(case=case["id"], start=row["startDate"]):
                    v = {k: int(x) for k, x in row.items() if k.endswith("Minor")}
                    self.assertEqual(v["openingCashMinor"] + v["sponsorFundingMinor"] + v["drawMinor"]
                                     - v["constructionCapexMinor"] - v["cashInterestPaidMinor"], v["closingCashMinor"])
                    self.assertEqual(v["openingPrincipalMinor"] + v["drawMinor"] + v["capitalizedInterestMinor"],
                                     v["closingPrincipalMinor"])
                    self.assertEqual(v["accruedInterestMinor"], v["capitalizedInterestMinor"] + v["cashInterestDueMinor"])
                    self.assertEqual(v["cashInterestDueMinor"], v["cashInterestPaidMinor"] + v["unpaidInterestMinor"])
                    self.assertEqual(v["fundingShortfallMinor"],
                                     max(0, -v["closingCashMinor"]) + v["unpaidInterestMinor"])
                    self.assertEqual(v["closingPrincipalMinor"] + v["undrawnCapacityMinor"],
                                     int(case["input"]["commitmentMinor"]))

    def test_scorer_detects_same_period_capitalization(self):
        # Control: a contract that capitalizes into the same period's base would give a different P2 accrual.
        case = next(c for c in FIXTURE["cases"] if c["id"] == "timing-two-period")
        rows = case["expected"]["periods"]
        wrong = scorer.half_even(Fraction(int(rows[1]["closingPrincipalMinor"]) * 100_000, 5_000_000))
        self.assertNotEqual(str(wrong), rows[1]["accruedInterestMinor"])
        altered = copy.deepcopy(case["input"])
        altered["annualCouponPpm"] = 100_100  # P1 accrual 20,020 instead of 20,000
        self.assertNotEqual(scorer.recompute(altered), [{k: r[k] for k in scorer.MONEY_FIELDS} for r in rows])

    def test_half_even_helper(self):
        self.assertEqual([scorer.half_even(Fraction(n, 2)) for n in (1, 3, 5, 7, -1, -3)], [0, 2, 2, 4, 0, -2])

    def test_scorer_refuses_to_overwrite_a_retained_attempt(self):
        with self.assertRaises(SystemExit):
            scorer.main(["--write", "1"])
        self.assertEqual(hashlib.sha256((scorer.RESULTS / "attempt-1.json").read_bytes()).hexdigest(),
                         hashlib.sha256(json.dumps(ATTEMPT, indent=2).encode() + b"\n").hexdigest())


if __name__ == "__main__":
    unittest.main()
