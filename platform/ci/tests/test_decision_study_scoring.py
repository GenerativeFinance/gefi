"""#1531: the decision-study scorer, on synthetic attempts only. No participant took part in anything here."""
import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "evaluation"))
import decision_study_scoring as d  # noqa: E402


def attempt(session=1, **changes):
    row = {"session": f"S-{session:03d}", "origin": "synthetic", "round": 1, "role": "analyst", "task": "bounded-cash", "variant": "a",
           "revision": "0" * 40, "outcome": "correct", "assistance": "A0", "claimedComplete": True, "interruptions": 0, "recoveries": 0,
           "filesGenerated": 0, "filesMatched": 0, "confidence": 4, "criticalErrors": [], "reason": None}
    return row | changes


def not_run(session=1, reason="No build could run this task", **changes):
    return attempt(session, outcome="not_run", assistance=None, claimedComplete=False, confidence=None, reason=reason, **changes)


def measured(rows, task="bounded-cash", round_="1", role="analyst"):
    return d.score(rows)["tasks"][task]["byRound"][round_][role]


class DecisionStudyScoringTest(unittest.TestCase):
    def refuses(self, rows, text):
        with self.assertRaisesRegex(d.StudyError, text):
            d.score(rows)

    def test_assisted_and_abandoned_attempts_stay_in_the_denominator(self):
        rows = [attempt(1), attempt(2, assistance="A1"), attempt(3, assistance="A2"), attempt(4, assistance="A3"),
                attempt(5, outcome="abandoned", claimedComplete=False, confidence=None), attempt(6, outcome="incorrect", confidence=2)]
        self.assertEqual(measured(rows)["correctUnassisted"], {"status": "measured", "numerator": 2, "denominator": 6})

    def test_a_task_that_was_not_run_is_not_an_attempt(self):
        result = d.score([attempt(1), not_run(2)])["tasks"]["bounded-cash"]
        self.assertEqual(result["byRound"]["1"]["analyst"]["correctUnassisted"]["denominator"], 1)
        self.assertEqual(result["notRun"], {"No build could run this task": 1})

    def test_zero_denominators_are_unavailable_and_a_real_zero_is_measured(self):
        for name, value in measured([]).items():
            self.assertEqual(value, {"status": "unavailable", "numerator": 0, "denominator": 0}, name)
        got = measured([attempt(1, interruptions=2, claimedComplete=False)])
        self.assertEqual(got["recovery"], {"status": "measured", "numerator": 0, "denominator": 2})
        self.assertEqual(got["falseCompletion"]["status"], "unavailable")
        self.assertEqual(d.score([])["tasks"]["old-review"]["status"], "untested")

    def test_the_other_rates_use_their_own_denominators(self):
        rows = [attempt(1, interruptions=3, recoveries=2, filesGenerated=2, filesMatched=1),
                attempt(2, outcome="incorrect", confidence=5), attempt(3, outcome="incorrect", confidence=3, claimedComplete=False),
                attempt(4, outcome="incorrect", confidence=None)]
        got = {k: (v["numerator"], v["denominator"]) for k, v in measured(rows).items()}
        self.assertEqual(got, {"correctUnassisted": (1, 4), "falseCompletion": (2, 3), "recovery": (2, 3), "matchedFiles": (1, 2), "confidentlyWrong": (1, 3)})

    def test_each_critical_error_stops_only_its_task(self):
        for error in d.CRITICAL:
            tasks = d.score([attempt(1, outcome="incorrect", criticalErrors=[error]), attempt(2, task="old-review")])["tasks"]
            self.assertEqual((tasks["bounded-cash"]["status"], tasks["old-review"]["status"]), ("stopped", "tested"))
            self.assertEqual(tasks["bounded-cash"]["criticalErrors"], {error: 1})

    def test_a_clean_second_round_does_not_hide_a_first_round_stop(self):
        rows = [attempt(1, outcome="incorrect", criticalErrors=["destructive_overwrite"]), attempt(2, round=2)]
        self.assertEqual(d.score(rows)["tasks"]["bounded-cash"]["status"], "stopped")

    def test_rounds_and_roles_are_not_pooled(self):
        rows = [attempt(1), attempt(2, role="reviewer", outcome="incorrect"), attempt(3, round=2)]
        self.assertEqual(measured(rows)["correctUnassisted"]["denominator"], 1)
        self.assertEqual(measured(rows, role="reviewer")["correctUnassisted"]["numerator"], 0)
        self.assertEqual(measured(rows, round_="2")["correctUnassisted"]["denominator"], 1)

    def test_variant_balance_is_reported_for_each_round_and_role(self):
        def balance(*rows):
            return d.score(list(rows))["tasks"]["bounded-cash"]["variantsBalanced"]
        nothing = {"analyst": None, "reviewer": None}
        self.assertEqual(balance(attempt(1), attempt(2, variant="b")), {"1": {"analyst": True, "reviewer": None}, "2": nothing})
        by_role = [attempt(1), attempt(2), attempt(3, role="reviewer", variant="b"), attempt(4, role="reviewer", variant="b")]
        self.assertEqual(balance(*by_role)["1"], {"analyst": False, "reviewer": False})
        by_round = [attempt(1), attempt(2), attempt(3, round=2, variant="b"), attempt(4, round=2, variant="b")]
        self.assertEqual([balance(*by_round)[n]["analyst"] for n in "12"], [False, False])
        self.assertEqual(balance(not_run(1)), {"1": nothing, "2": nothing})

    def test_session_limits(self):
        four = [attempt(1, task=t) for t in d.TASKS[:4]]
        d.score(four)
        d.score(four + [not_run(1, task=d.TASKS[4])])
        self.refuses(four + [attempt(1, task=d.TASKS[4])], "more than 4 tasks")
        self.refuses([attempt(1), attempt(1)], "already has this task")
        self.refuses([attempt(1), attempt(1, task="old-review", role="reviewer")], "one session has one role")
        self.refuses([attempt(1), attempt(2, origin="participant")], "cannot be scored together")

    def test_invalid_records_are_refused(self):
        for changes, text in [
            ({"session": "Jane"}, "pseudonym"), ({"session": 7}, "pseudonym"), ({"task": "PD01"}, "unknown task"), ({"outcome": ["correct"]}, "unknown outcome"),
            ({"round": True}, "round"), ({"revision": "main"}, "full commit"), ({"interruptions": -1}, "whole number"), ({"filesGenerated": True}, "whole number"),
            ({"recoveries": 1}, "more recoveries"), ({"filesMatched": 1}, "more matching"), ({"claimedComplete": 1}, "true or false"),
            ({"assistance": None}, "A0 to A3"), ({"confidence": 6}, "1 to 5"), ({"confidence": True}, "1 to 5"),
            ({"criticalErrors": ["destructive_overwrite"]}, "is not correct"), ({"criticalErrors": ["typo"], "outcome": "incorrect"}, "critical error"),
            ({"outcome": "abandoned"}, "abandoned"), ({"email": "x@example.com"}, "exactly"),
        ]:
            with self.subTest(changes=changes):
                self.refuses([attempt() | changes], text)
        self.refuses([not_run(reason=" ")], "needs a reason")
        self.refuses([not_run() | {"interruptions": 1}], "no observations")
        self.refuses({"attempts": []}, "must be a list")

    def test_output_has_no_session_id_and_makes_no_decision(self):
        result = d.score([attempt(123)])
        self.assertNotIn("S-123", json.dumps(result))
        self.assertIsNone(result["decision"])
        self.assertEqual(result["origin"], "synthetic")

    def test_the_command_prints_aggregates_or_refuses(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "attempts.json"
            for text, code in ((json.dumps([attempt()]), 0), (json.dumps([attempt(round=3)]), 2), ("not json", 2)):
                path.write_text(text, encoding="utf-8")
                with contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()):
                    self.assertEqual(d.main([str(path)]), code)
                self.assertEqual(bool(out.getvalue()), code == 0)


if __name__ == "__main__":
    unittest.main()
