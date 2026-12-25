"""#1516: the continuation rules on synthetic records. No partner, price or real figure appears here."""
import copy
import io
import json
import sys
import tempfile
import unittest
from collections import Counter
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "evaluation"))
import pilot_continuation as pc  # noqa: E402

VENTURE, CASH = pc.WORKFLOWS


def records():
    """Five complete sessions where both arms are correct and the pack is ten minutes faster."""
    return {
        "origin": "synthetic", "approval": None,
        "observations": [{"session": f"S-{n:03d}", "workflow": w, "arm": arm, "outcome": "correct", "minutes": 40 if arm == "status_quo" else 30,
                          "reviewMinutes": 10, "materialErrors": 0, "reason": None, **{f: False for f in pc.FLAGS}}
                         for n in range(1, 6) for w in pc.WORKFLOWS for arm in pc.ARMS],
        "sessions": [{"session": f"S-{n:03d}", "repeatIntent": 5, "procurementBlockers": [], "blockersAsked": True} for n in range(1, 6)],
        "offers": [{"kind": kind, "costs": {c: "estimated" for c in pc.COSTS}, "quoted": 0, "accepted": 0, "paid": 0, "repeated": 0} for kind in pc.OFFERS],
    }


def cell(data, session, workflow, arm):
    return next(o for o in data["observations"] if (o["session"], o["workflow"], o["arm"]) == (session, workflow, arm))


def not_run(row):
    row.update(outcome="not_run", minutes=None, reviewMinutes=None, materialErrors=None, reason="participant left")


class PilotContinuation(unittest.TestCase):
    def suggest(self, data, workflow=VENTURE):
        result = pc.score(data)["workflows"][workflow]
        return result["rulesSuggest"], result["reasons"]

    def refused(self, change, text):
        data = records()
        change(data)
        with self.assertRaisesRegex(pc.RecordError, text):
            pc.score(data)

    def test_assignment_alternates_and_opposes_the_arms(self):
        plan = pc.assignment()
        self.assertEqual([row["session"] for row in plan], [f"S-{n:03d}" for n in range(1, 6)])
        self.assertEqual([row["order"][0][0] for row in plan], [VENTURE, CASH, VENTURE, CASH, VENTURE])
        for row in plan:
            (first, a, b), (second, c, d) = row["order"]
            self.assertEqual({first, second}, set(pc.WORKFLOWS))
            self.assertEqual((a, b), (d, c))
        for workflow in pc.WORKFLOWS:
            starts = Counter(arm for row in plan for w, arm, _ in row["order"] if w == workflow)
            self.assertEqual(sorted(starts.values()), [2, 3])

    def test_a_complete_favourable_set_only_suggests(self):
        result = pc.score(records())
        self.assertEqual(self.suggest(records()), ("consider_limited_continuation", []))
        self.assertIsNone(result["decision"])
        self.assertFalse(result["planApproved"])

    def test_stop_events(self):
        for flag in pc.FLAGS:
            data = records()
            cell(data, "S-002", VENTURE, "pack").update({flag: True, "outcome": "incorrect"})
            self.assertEqual(self.suggest(data), ("stop", [flag]))
            self.assertEqual(self.suggest(data, CASH)[0], "consider_limited_continuation", "only the affected workflow stops")
        # The usual method's own miss is reported, and does not stop the pack. A disclosure does.
        for flag, expected in (("missedFundingGap", "consider_limited_continuation"), ("wrongResultApproved", "consider_limited_continuation"), ("disclosedOutsideScope", "stop")):
            data = records()
            cell(data, "S-002", VENTURE, "status_quo").update({flag: True, "outcome": "incorrect"})
            self.assertEqual(self.suggest(data)[0], expected, flag)
        self.assertEqual(pc.score(data)["workflows"][VENTURE]["stopEvents"]["disclosedOutsideScope"], 1)

    def test_missing_pairs_narrow_and_stay_visible(self):
        data = records()
        not_run(cell(data, "S-005", VENTURE, "status_quo"))
        self.assertEqual(self.suggest(data)[0], "consider_limited_continuation")
        cell(data, "S-004", VENTURE, "pack").update(outcome="abandoned", reason="stopped after an hour")
        self.assertEqual(self.suggest(data), ("narrow", ["too_few_pairs"]))
        result = pc.score(data)["workflows"][VENTURE]
        self.assertEqual(result["pairs"], {"usable": 3, "planned": 5, "medianTimeImproved": True})
        self.assertEqual((result["arms"]["status_quo"]["not_run"], result["arms"]["pack"]["abandoned"]), (1, 1))

    def test_a_fast_wrong_or_unreviewed_answer_is_no_time_saving(self):
        for change in ({"outcome": "incorrect", "minutes": 1, "materialErrors": 1}, {"minutes": 1, "reviewMinutes": None}):
            data = records()
            for n in (1, 2):
                cell(data, f"S-{n:03d}", VENTURE, "pack").update(change)
            self.assertEqual(pc.score(data)["workflows"][VENTURE]["pairs"]["usable"], 3)
            self.assertEqual(self.suggest(data), ("narrow", ["too_few_pairs"]))

    def test_equal_time_is_not_an_improvement(self):
        data = records()
        for n in range(1, 6):
            cell(data, f"S-{n:03d}", VENTURE, "pack")["minutes"] = 40
        self.assertEqual(self.suggest(data), ("narrow", ["time_not_improved"]))
        for row in data["observations"]:
            not_run(row)
        self.assertEqual(self.suggest(data), ("narrow", ["too_few_pairs", "time_not_improved"]))
        self.assertIsNone(pc.score(data)["workflows"][VENTURE]["pairs"]["medianTimeImproved"])

    def test_unknown_cost_or_open_procurement_narrows(self):
        data = records()
        data["offers"][1]["costs"]["reviewer"] = "unknown"
        self.assertEqual(self.suggest(data), ("narrow", ["cost_basis_unknown"]))
        for change in ({"blockersAsked": False}, {"procurementBlockers": ["data_terms"]}):
            data = records()
            data["sessions"][0].update(change)
            self.assertEqual(self.suggest(data), ("narrow", ["procurement_unresolved"]))

    def test_interest_is_never_revenue(self):
        data = records()
        data["offers"][0].update(quoted=3, accepted=1)
        offer = pc.score(data)["offers"]["workspace_allowance"]
        self.assertEqual((offer["quoted"], offer["accepted"], offer["paid"], offer["repeated"]), (3, 1, 0, 0))
        self.refused(lambda d: d["offers"][0].update(quoted=1, accepted=0, paid=1), "none exceeds the one before")

    def test_output_has_counts_only(self):
        data = records()
        not_run(cell(data, "S-003", CASH, "pack"))
        text = json.dumps(pc.score(data))
        for private in ("S-0", "participant left", "minutes", "Minutes"):
            self.assertNotIn(private, text)

    def test_invalid_records_are_refused(self):
        first = lambda d: d["observations"][0]
        self.refused(lambda d: d["observations"].pop(), "every planned arm needs a row")
        self.refused(lambda d: d["observations"].append(copy.deepcopy(first(d))), "already has this arm")
        self.refused(lambda d: first(d).update(partner="x"), "exactly the plan's fields")
        self.refused(lambda d: first(d).update(outcome="not_run", reason="x"), "observed nothing")
        self.refused(lambda d: (not_run(first(d)), first(d).update(reason=" ")), "needs a reason")
        self.refused(lambda d: first(d).update(outcome="abandoned"), "needs a reason")
        self.refused(lambda d: first(d).update(materialErrors=1), "no material error")
        self.refused(lambda d: first(d).update(outcome="incorrect", wrongResultApproved=True, reviewMinutes=None), "needs a review")
        self.refused(lambda d: first(d).update(minutes=True), "whole numbers")
        self.refused(lambda d: first(d).update(minutes=0), "whole numbers")
        self.refused(lambda d: d["sessions"].pop(), "one row per planned session")
        self.refused(lambda d: d["sessions"][0].update(repeatIntent=6), "1 to 5")
        self.refused(lambda d: d["sessions"][0].update(procurementBlockers=["Acme"]), "unknown or repeated blocker")
        self.refused(lambda d: d["sessions"][0].update(procurementBlockers=["other"], blockersAsked=False), "need blockersAsked")
        self.refused(lambda d: d["offers"].reverse(), "both offers")
        self.refused(lambda d: d["offers"][0]["costs"].pop("support"), "each cost line is separate")
        self.refused(lambda d: d["offers"][0]["costs"].update(support=1200), "the amount stays in the private store")

    def test_participant_records_need_an_approved_plan(self):
        self.refused(lambda d: d.update(origin="participant"), "need the owner's approval")
        data = records()
        data.update(origin="participant", approval={"date": "2027-03-01", "planRevision": "a" * 40})
        self.assertTrue(pc.score(data)["planApproved"])
        self.refused(lambda d: d.update(approval={"date": "soon", "planRevision": "a" * 40}), "the approved plan's commit")

    def test_command(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "records.json"
            path.write_text(json.dumps(records()))
            with redirect_stdout(io.StringIO()) as out:
                self.assertEqual(pc.main([str(path)]), 0)
            self.assertIsNone(json.loads(out.getvalue())["decision"])
            for bad in ("[]", "{", json.dumps({**records(), "sessions": [1]}), json.dumps({**records(), "observations": None})):
                path.write_text(bad)
                with redirect_stderr(io.StringIO()):
                    self.assertEqual(pc.main([str(path)]), 2)


if __name__ == "__main__":
    unittest.main()
