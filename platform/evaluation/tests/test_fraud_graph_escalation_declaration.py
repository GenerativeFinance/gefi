"""The fraud-graph-escalation-1.0.0 declaration against its producer (#123)."""
import copy
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator

from gefi_quant import fraud_graph_escalation as fe

DECLARATIONS = Path(__file__).resolve().parents[2] / "services/quant-engine/declarations"
DECLARATION = json.loads((DECLARATIONS / f"{fe.VERSION}.json").read_text())
EXAMPLE = json.loads((DECLARATIONS / f"{fe.VERSION}-example.json").read_text())
INPUT, OUTPUT = (Draft202012Validator(DECLARATION[k]) for k in ("inputSchema", "outputSchema"))


def run(**change):
    c = copy.deepcopy(EXAMPLE["input"])
    policy = change.pop("policy", {})
    c.update(change)
    c["reviewPolicy"].update(policy)
    return c, json.loads(json.dumps(fe.review_escalation(c)))


class DeclarationTests(unittest.TestCase):
    def test_example_is_reproduced(self):
        self.assertEqual(json.loads(json.dumps(fe.review_escalation(copy.deepcopy(EXAMPLE["input"])))), EXAMPLE["output"])
        self.assertEqual(EXAMPLE["entry"], DECLARATION["producer"]["entry"])

    def test_every_outcome_fits_the_schemas(self):
        cases = {"escalate_to_review": {}, "do_not_escalate": {"policy": {"reviewAtOrAbovePoints": 7}},
                 "undetermined_stale_graph": {"policy": {"reviewAtOrAbovePoints": 7, "maxGraphAgeSeconds": 3599}},
                 "blocked": {"requestedAssurance": "proof_required"}}
        for want, change in cases.items():
            with self.subTest(want):
                c, r = run(**change)
                self.assertEqual(r.get("outcome", r["computationStatus"]), want)
                INPUT.validate(c)
                OUTPUT.validate(r)

    def test_output_schema_refuses_contradictions(self):
        _, stale = run(policy={"reviewAtOrAbovePoints": 7, "maxGraphAgeSeconds": 3599})
        _, fresh = run(policy={"reviewAtOrAbovePoints": 7})
        for r, change in ((stale, {"outcome": "do_not_escalate"}), (fresh, {"outcome": "undetermined_stale_graph"}),
                          (fresh, {"outcome": "escalate_to_review"}), (fresh, {"outcomeReasons": ["policy:ruleScore"]}),
                          (fresh, {"outcome": "block"}), (fresh, {"modelVersion": "fraud-graph-1.0.0"})):
            with self.subTest(change):
                self.assertTrue(OUTPUT.is_valid(r))
                self.assertFalse(OUTPUT.is_valid({**r, **change}))

    def test_input_schema_has_no_policy_defaults(self):
        for key in EXAMPLE["input"]["reviewPolicy"]:
            c = copy.deepcopy(EXAMPLE["input"])
            del c["reviewPolicy"][key]
            self.assertFalse(INPUT.is_valid(c), key)


if __name__ == "__main__":
    unittest.main()
