from fractions import Fraction
import json
import unittest
from hashlib import sha256

from market_replay_view import PLAN, STORED, build, encode, pinned


def record(report, case_id, part="outcome"):
    return json.loads(next(case for case in report["cases"] if case["id"] == case_id)[part]["json"])


def exact(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def target(report, case_id):
    path = record(report, case_id, "input")["path"]
    return next(cycle for cycle in record(report, case_id)["result"]["cycles"] if cycle["path"] == path)


class MarketReplayViewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = build()

    def test_the_stored_file_is_a_fresh_replay(self):
        self.assertEqual(STORED.read_text(), encode(self.report))

    def test_each_record_matches_its_digest(self):
        self.assertEqual(len(self.report["cases"]), 14)
        for case in self.report["cases"]:
            for part in ("input", "outcome"):
                self.assertEqual(case[part]["sha256"], sha256(case[part]["json"].encode()).hexdigest())

    def test_a_digest_that_is_not_the_running_code_is_refused(self):
        producers = json.loads(PLAN.read_text())["producers"]
        self.assertEqual(len(producers), 4)
        for producer in producers:
            self.assertEqual(pinned(producer)["sha256"], producer["sha256"])
            with self.assertRaisesRegex(ValueError, "Update sourceRevision and sha256"):
                pinned({**producer, "sha256": "0" * 64})
        with self.assertRaisesRegex(ValueError, "not one of the files"):
            pinned({**producers[0], "path": "evaluation/replay_cost_ledger.py"})

    def test_window_hand_values(self):
        # Asserted by hand in tests/test_market_replay_funding.py: +10% then -10% links to -1%, and the repeat counts once.
        repeat = record(self.report, "windows-repeat")["result"]
        self.assertEqual((repeat["receivedRows"], repeat["plannedWindows"], repeat["distinctPopulatedWindows"], repeat["duplicateRows"]), (3, 2, 2, 1))
        self.assertEqual(exact(repeat["linkedWindowReturnFraction"]), Fraction(-1, 100))
        missing = record(self.report, "windows-missing")["result"]
        self.assertEqual(([row["status"] for row in missing["windows"]], missing["linkedWindowReturnFraction"]), (["missing", "scored"], None))
        spent = record(self.report, "windows-exhausted")["result"]
        self.assertEqual((spent["status"], spent["firstExhaustedWindow"], spent["linkedWindowReturnFraction"]), ("equity_exhausted", "up", None))
        self.assertEqual(spent["windows"][1]["status"], "excluded_after_equity_exhaustion")
        gap = record(self.report, "windows-carried-gap")["result"]
        self.assertEqual((gap["status"], gap["linkedWindowReturnFraction"], gap["windows"][1]["carriedEquityGapMinor"]), ("carried_equity_unexplained", None, "-5500"))

    def test_window_refusals_and_the_lock(self):
        self.assertEqual(record(self.report, "windows-conflict"), {"status": "refused", "code": "REPLAY_OBSERVATION_CONFLICT", "field": "observations.2"})
        self.assertEqual(record(self.report, "windows-plan-changed"), {"status": "refused", "code": "REPLAY_SCHEDULE_CHANGED", "field": "lockedScheduleSha256"})
        locks = {record(self.report, case["id"], "input")["lockedScheduleSha256"] for case in self.report["cases"] if case["kind"] == "windows"}
        self.assertEqual(locks, {record(self.report, "windows-repeat")["result"]["lockedScheduleSha256"]})

    def test_funding_hand_values(self):
        # 100,000.00 cash at 100.10 a share with the fee buys 999 shares and leaves 0.10.
        fee = record(self.report, "funding-fee")["result"]
        self.assertEqual((fee["fundedShares"], fee["residualShares"], exact(fee["cashAfterMinor"])), (999, 1, 10))
        self.assertEqual(record(self.report, "funding-lots")["result"]["fundedShares"], 950)
        self.assertEqual(record(self.report, "funding-no-depth")["result"]["fundedShares"], 0)

    def test_quote_hand_values(self):
        # USD 1,000 -> EUR 820 -> GBP 635.2 -> USD 1,016.32, as in tests/test_fx_depth_admission_reference.py.
        fresh = target(self.report, "quote-fresh")
        self.assertEqual((fresh["status"], exact(fresh["fullFillStartAmount"])), ("eligible_paper_quote", Fraction("1016.32")))
        stale = target(self.report, "quote-stale")
        self.assertEqual((stale["reason"], stale["staleQuoteIds"], stale["depthEvaluated"]), ("PARENT_STALE_QUOTE", ["gb-us"], False))
        self.assertFalse({"fullFillStartAmount", "netBps", "partial"} & set(stale))
        gap = target(self.report, "quote-clock-gap")
        self.assertEqual((gap["reason"], gap["bookSkewMs"], gap["depthEvaluated"]), ("BOOK_CLOCK_SKEW", 80, False))
        self.assertEqual(target(self.report, "quote-too-large")["reason"], "SIZE_EXCEEDS_DISPLAYED_DEPTH")
        held = target(self.report, "quote-no-exit")["partial"]
        self.assertEqual((held["status"], exact(held["cashInStartCurrency"]), exact(held["residualInventory"]["GBP"]), held["portfolioPnlStartCurrency"]),
                         ("incomplete_unmarked", 0, Fraction("635.2"), None))


if __name__ == "__main__":
    unittest.main()
