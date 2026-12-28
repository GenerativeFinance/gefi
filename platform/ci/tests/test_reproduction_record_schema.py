"""#1270, #1565: the reproduction record. The rows here are fictional; no reproduction has been done."""
import copy
import json
import unittest
from pathlib import Path

from jsonschema import Draft202012Validator

SCHEMA = json.loads((Path(__file__).resolve().parents[2] / "docs/financial/reproductions/record.schema.json").read_text(encoding="utf-8"))
ISSUE = "https://github.com/GenerativeFinance/gefi/issues/1565"


def record():
    sha = "a" * 64
    recalculation = {"method": "by hand", "inputs": "fictional", "unit": "USD minor units", "asOf": "2026-01-01", "recorded": "500", "recalculated": "500", "matches": True}
    control = {"change": "fictional", "commands": ["pnpm evidence:verify x.tar"], "refused": True, "itemNamed": "records/manifest.json"}
    return {
        "version": "gefi.reproduction-record.v1", "kind": "human_engineer", "date": "2027-02-01",
        "reproducer": {"role": "independent engineer", "authoredRuns": False, "authoredExports": False, "requestedReview": False, "authorization": ISSUE, "statement": "Fictional."},
        "producers": ["fictional session"], "secondEngineerCriterion": "met",
        "environment": {"os": "x", "arch": "x", "node": "x", "python": "x", "cleanCheckout": True, "projectAccess": False, "coaching": False},
        "models": [{"experimentId": m, "exportSha256": sha, "contentsSha256": sha, "commit": "b" * 40, "commands": ["verify", "reproduce"], "declaredReplayClass": "exact_replay",
                    "outcome": "identical", "differingItem": None, "reason": None, "recordedOutputSha256": sha, "observedOutputSha256": sha, "environmentDiffers": False}
                   for m in ("GF-M31", "GF-M32", "GF-M38")],
        "recalculations": [{"figure": "pricing", **recalculation}, {"figure": "first_runway_breach", **recalculation}],
        "negativeControls": [{"control": "changed_input", **control}, {"control": "missing_dependency", **copy.deepcopy(control)}],
        "undocumentedSteps": [], "attempts": [{"number": 1, "outcome": "reproduced"}], "discrepancies": [], "effortMinutes": 90,
        "decision": "reproduced", "decisionReason": "Fictional.",
    }


def change(value, path, new):
    *parents, last = path
    for key in parents:
        value = value[key]
    if new is KeyError:
        del value[last]
    else:
        value[last] = new


class ReproductionRecord(unittest.TestCase):
    def valid(self, *changes):
        value = record()
        for path, new in changes:
            change(value, path, new)
        return Draft202012Validator(SCHEMA).is_valid(value)

    def test_schema_and_complete_record(self):
        Draft202012Validator.check_schema(SCHEMA)
        self.assertEqual([e.message for e in Draft202012Validator(SCHEMA).iter_errors(record())], [])

    def test_an_ai_rehearsal_never_meets_the_human_criterion(self):
        ai = ((("kind",), "ai_rehearsal"), (("reproducer", "session"), "fictional session"))
        self.assertFalse(self.valid(*ai))
        self.assertTrue(self.valid(*ai, (("secondEngineerCriterion",), "open")))
        self.assertFalse(self.valid(ai[0], (("secondEngineerCriterion",), "open")), "the session must be named")
        self.assertFalse(self.valid(ai[1]), "a person is not a session")
        self.assertFalse(self.valid((("reproducer", "authorization"), KeyError)), "a person needs an authorization")

    def test_independence_and_a_clean_start_are_required(self):
        for path in (("reproducer", "authoredRuns"), ("reproducer", "authoredExports"), ("reproducer", "requestedReview"), ("environment", "projectAccess"), ("environment", "coaching")):
            self.assertFalse(self.valid((path, True)), path)
        self.assertFalse(self.valid((("environment", "cleanCheckout"), False)))

    def test_reproduced_needs_every_part(self):
        for changes in (
            [(("models", 1, "outcome"), "different"), (("models", 1, "differingItem"), "runtime")],
            [(("models", 1, "outcome"), "inconclusive"), (("models", 1, "reason"), "x")],
            [(("recalculations", 0, "matches"), False)], [(("recalculations", 1, "matches"), False)], [(("recalculations",), [])],
            [(("negativeControls", 0, "refused"), False)], [(("negativeControls", 1, "refused"), False)], [(("negativeControls", 1, "itemNamed"), None)], [(("negativeControls",), [])],
            [(("undocumentedSteps",), [{"step": "x", "issue": ISSUE}])],
            [(("discrepancies",), [{"description": "x", "issue": ISSUE, "resolved": False}])],
        ):
            self.assertFalse(self.valid(*changes), changes)
            self.assertFalse(self.valid(*changes, (("decision",), "not_reproduced")), "an unreproduced pack cannot meet the criterion")
            self.assertTrue(self.valid(*changes, (("decision",), "not_reproduced"), (("secondEngineerCriterion",), "open")), changes)

    def test_each_model_appears_once_with_its_evidence(self):
        self.assertFalse(self.valid((("models", 2, "experimentId"), "GF-M31")))
        self.assertFalse(self.valid((("models", 2), KeyError)))
        self.assertFalse(self.valid((("models", 0, "observedOutputSha256"), None)))
        self.assertFalse(self.valid((("models", 0, "declaredReplayClass"), "approximate_rerun")), "an approximate rerun is never identical")
        lost = (("decision",), "not_reproduced"), (("secondEngineerCriterion",), "open")
        self.assertFalse(self.valid((("models", 0, "outcome"), "different"), *lost), "a difference names its item")
        self.assertFalse(self.valid((("models", 0, "outcome"), "not_reproducible"), *lost), "a refusal gives its reason")

    def test_the_record_is_closed(self):
        for path in (("certified",), ("models", 0, "accuracy"), ("reproducer", "name"), ("reproducer", "email")):
            self.assertFalse(self.valid((path, "x")), path)


if __name__ == "__main__":
    unittest.main()
