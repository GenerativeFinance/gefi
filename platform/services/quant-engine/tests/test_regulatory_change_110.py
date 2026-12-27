"""regulatory-change-1.1.0: a change that happens again is reported again (#1236)."""

import copy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.regulatory_change import regulatory_change as version_100
from gefi_quant.regulatory_change import score_change_summary as score_100
from gefi_quant.regulatory_change_110 import regulatory_change, score_change_summary
from test_regulatory_change import BASE, CASES

EARLY, LATE = "2027-01-01", "2027-07-01"


def snapshot(number, retrieved, effective):
    """The document with a reporting rule and an effective date that both change."""
    s = copy.deepcopy(BASE["current"])
    s.update(snapshotId=f"snap-{number}", documentVersion=f"v{number}")
    s.update(retrievedAt=retrieved, effectiveDate=effective)
    s["passages"][0]["text"] = f"Report from {effective}."
    return s


def compare(before, after, emitted=()):
    c = copy.deepcopy(BASE)
    c.update(predecessor=before, current=after, asOfDate=after["retrievedAt"])
    return {**c, "emittedEventKeys": list(emitted)}


HISTORY = [
    snapshot(1, "2026-09-21", EARLY),
    snapshot(2, "2026-10-01", LATE),
    snapshot(3, "2026-11-01", EARLY),
    snapshot(4, "2026-12-01", LATE),
]
CHANGES = ["passage_modified", "effective_date_changed"]


class RepeatedChangeTests(unittest.TestCase):
    def follow(self, run):
        """Event kinds and task count for each step, remembering every key."""
        emitted, steps = [], []
        for before, after in zip(HISTORY, HISTORY[1:]):
            result = run(compare(before, after, emitted))
            emitted += [e["eventKey"] for e in result["events"]]
            steps.append(([e["kind"] for e in result["events"]], len(result["reviewTasks"])))
        return steps

    def test_a_change_that_happens_again(self):
        self.assertEqual(self.follow(version_100), [(CHANGES, 1), (CHANGES, 1), ([], 0)])
        self.assertEqual(self.follow(regulatory_change), [(CHANGES, 1)] * 3)

    def test_the_same_change_captured_twice(self):
        first = regulatory_change(compare(*HISTORY[:2]))
        keys = [e["eventKey"] for e in first["events"]]
        again = {**HISTORY[1], "snapshotId": "snap-2b", "retrievedAt": "2026-10-02"}
        result = regulatory_change(compare(HISTORY[0], again, keys))
        self.assertEqual((result["events"], result["reviewTasks"]), ([], []))
        self.assertEqual(result["suppressedDuplicateEventKeys"], keys)
        # One known key hides one event, and its review task with it.
        result = regulatory_change(compare(HISTORY[0], again, keys[:1]))
        self.assertEqual([e["kind"] for e in result["events"]], CHANGES[1:])
        self.assertEqual(result["reviewTasks"], [])

    def test_tasks_name_their_event(self):
        result = regulatory_change(compare(*HISTORY[:2]))
        self.assertEqual(result["reviewTasks"][0]["eventKey"], result["events"][0]["eventKey"])

    def test_everything_else_is_version_100(self):
        for case in [*CASES, {"input": {**BASE, "requestedAssurance": "proof_required"}}]:
            c = copy.deepcopy(case["input"])
            old, new = version_100(c), regulatory_change(c)
            self.assertEqual(c, case["input"])
            self.assertEqual(new.pop("modelVersion"), "regulatory-change-1.1.0")
            old.pop("modelVersion")
            for result in (old, new):
                for row in result.get("events", []) + result.get("reviewTasks", []):
                    row.pop("eventKey")
            self.assertEqual(new, old)

    def test_refusals(self):
        for emitted in ("key", ["a", "a"]):
            with self.assertRaises(NumericalError) as caught:
                regulatory_change({**BASE, "emittedEventKeys": emitted})
            self.assertEqual(caught.exception.code, "EMITTED_KEYS")
        c = copy.deepcopy(BASE)
        del c["emittedEventKeys"]
        with self.assertRaises(NumericalError) as caught:
            regulatory_change(c)
        self.assertEqual(caught.exception.code, "INPUT_FIELDS")

    def test_scores_use_the_same_changes(self):
        emitted = []
        for before, after in zip(HISTORY[:3], HISTORY[1:3]):
            emitted += [e["eventKey"] for e in regulatory_change(compare(before, after))["events"]]
        candidate = {"summarizerId": "candidate-a", "claims": []}
        request = {"comparison": compare(*HISTORY[2:], emitted), "candidate": candidate}
        score = score_change_summary(request)
        self.assertEqual(score["scorerVersion"], "regulatory-change-1.1.0")
        self.assertEqual(score["missedChangedPassages"], ["p1"])
        self.assertEqual(score["missedEffectiveDateEvents"], [LATE])
        # When every change was reported before, there is nothing left to find.
        keys = [e["eventKey"] for e in regulatory_change(compare(*HISTORY[2:]))["events"]]
        request["comparison"] = compare(*HISTORY[2:], keys)
        self.assertEqual(score_change_summary(request)["missedChangedPassages"], [])
        request = {"comparison": BASE, "candidate": candidate}
        old = score_100(request)
        self.assertEqual({**score_change_summary(request), "scorerVersion": old["scorerVersion"]}, old)
        request["comparison"] = {**BASE, "requestedAssurance": "proof_required"}
        self.assertEqual(score_change_summary(request)["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
