"""Existing GF-M11 candidate interface; synthetic development checks, no holdout scoring."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
sys.path.insert(0, str(QUANT))
from gefi_quant.cash import NumericalError
from gefi_quant.tm_claim_review import VERSION, explain_alert_with_claim_review

DECLARATION = QUANT / "declarations" / (VERSION + ".json")
EXAMPLE = QUANT / "declarations" / (VERSION + "-example.json")


class ClaimReviewDeclaration(unittest.TestCase):
    def setUp(self):
        self.declaration = json.loads(DECLARATION.read_bytes())
        self.example = json.loads(EXAMPLE.read_bytes())
        self.input = Draft202012Validator(self.declaration["inputSchema"], format_checker=FormatChecker())
        self.output = Draft202012Validator(self.declaration["outputSchema"], format_checker=FormatChecker())

    def test_closed_schemas_example_and_complete_source_closure(self):
        for schema in (self.declaration["inputSchema"], self.declaration["outputSchema"]):
            Draft202012Validator.check_schema(schema)
        self.input.validate(self.example["input"])
        observed = explain_alert_with_claim_review(self.example["input"])
        self.output.validate(observed)
        self.assertEqual(observed, self.example["output"])
        producer = self.declaration["producer"]
        for pin in [producer, *producer["dependencies"], self.declaration["evidence"]["historical"],
                    self.declaration["evidence"]["historicalFreeze"]]:
            self.assertEqual(hashlib.sha256((PLATFORM / pin["path"]).read_bytes()).hexdigest(), pin["sha256"])
        spec = importlib.util.spec_from_file_location("import_closure", PLATFORM / "ci/import_closure.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        actual = module.closure(QUANT, PLATFORM / producer["path"])
        self.assertEqual(actual, sorted(p["path"].removeprefix("services/quant-engine/")
                                       for p in producer["dependencies"]))

    def test_independent_development_labels_and_integer_reconciliation(self):
        out = explain_alert_with_claim_review(self.example["input"])
        # Authored from the four synthetic source rows, not from a checker verdict or blind set.
        expected = {
            "D1": set(), "D2": {"transaction_mismatch"}, "D3": set(),
            "D4": {"counterparty_relationship_mismatch"}, "D5": set(),
            "D6": {"rule_condition_mismatch"}, "D7": {"speculative_claim_requires_review"},
            "D8": set(), "D9": {"unverified_source_claim"},
            "D10": {"speculative_claim_requires_review"}, "D11": {"submission_claim"},
            "D12": {"invalid_citation", "transaction_mismatch", "unsupported_number"},
        }
        for row in out["draftCheck"]["sentences"]:
            self.assertEqual({f["kind"] for f in row["findings"]}, expected[row["id"]])
            self.assertEqual(row["accepted"], not expected[row["id"]])
        facts = {f["id"]: f["values"] for f in out["facts"]}
        self.assertEqual(facts["agg:inbound"]["totalMinor"], "37500")  # 12500 + 25000
        self.assertEqual(facts["agg:outbound"]["totalMinor"], "5000")
        self.assertEqual(facts["rule:RS"]["observed"], "42500")  # magnitudes, withheld99900 excluded
        self.assertEqual(out["reconciliation"][0]["recomputed"], "3")  # RC sorts before RS
        self.assertEqual(out["admission"]["withheldTransactionIds"], ["XD"])
        self.assertEqual(out["draftCheck"]["manualClaimReviewCount"], 5)
        self.assertEqual(out["draftCheck"]["rejectedSentences"], 8)

    def test_absent_null_and_invalid_shapes_are_not_interchangeable(self):
        for key in ("draft", "informationCutoff", "availableEvidence", "requestedAssurance"):
            c = copy.deepcopy(self.example["input"])
            del c[key]
            with self.assertRaises(ValidationError):
                self.input.validate(c)
            with self.assertRaises(NumericalError) as error:
                explain_alert_with_claim_review(c)
            self.assertEqual(error.exception.code, "INPUT_FIELDS")
        c = copy.deepcopy(self.example["input"])
        c["draft"] = None
        self.input.validate(c)
        out = explain_alert_with_claim_review(c)
        self.output.validate(out)
        self.assertIsNone(out["draftCheck"])
        c["alert"]["minorDigits"] = True
        with self.assertRaises(ValidationError):
            self.input.validate(c)

    def test_calendar_and_cross_field_failures_remain_explicit(self):
        for path, value, code in [
            (("transactions", 0, "valueDate"), "2026-02-30", "INVALID_DATE"),
            (("transactions", 0, "recordedDate"), "2026-06-02", "RECORDED_BEFORE_VALUE_DATE"),
            (("transactions", 0, "amountMinor"), "0", "ZERO_AMOUNT"),
            (("transactions", 0, "currency"), "EUR", "CURRENCY_MISMATCH"),
            (("alert", "rules", 0, "threshold"), "-1", "NEGATIVE_DOMAIN"),
        ]:
            c = copy.deepcopy(self.example["input"])
            target = c
            for key in path[:-1]:
                target = target[key]
            target[path[-1]] = value
            with self.assertRaises(NumericalError) as error:
                explain_alert_with_claim_review(c)
            self.assertEqual(error.exception.code, code)

    def test_null_party_and_trace_are_unknown_not_zero_or_same(self):
        c = copy.deepcopy(self.example["input"])
        c["transactions"][2]["counterpartyId"] = None
        c["alert"]["rules"][0]["reportedValue"] = None
        out = explain_alert_with_claim_review(c)
        self.output.validate(out)
        d3 = next(s for s in out["draftCheck"]["sentences"] if s["id"] == "D3")
        self.assertEqual(d3["findings"], [{"kind": "relationship_claim_requires_review", "token": None}])
        rs = next(r for r in out["reconciliation"] if r["ruleId"] == "RS")
        self.assertIsNone(rs["reported"])
        self.assertEqual(rs["status"], "not_reported")

    def test_proof_refusal_and_output_cannot_claim_acceptance_or_submission(self):
        c = copy.deepcopy(self.example["input"])
        c["requestedAssurance"] = "proof_required"
        self.input.validate(c)
        out = explain_alert_with_claim_review(c)
        self.output.validate(out)
        self.assertEqual((out["modelVersion"], out["computationStatus"], out["code"]),
                         (VERSION, "blocked", "UNSUPPORTED_CAPABILITY"))
        for key, value in [("modelVersion", "tm-explainer-1.2.0"), ("experimentStatus", "passed"),
                           ("submissionAction", "filed"), ("dispositionAltered", True)]:
            changed = copy.deepcopy(self.example["output"])
            changed[key] = value
            with self.assertRaises(ValidationError):
                self.output.validate(changed)
        changed = copy.deepcopy(self.example["output"])
        changed["draftCheck"]["sentences"][0]["findings"] = [{"kind": "unregistered_success", "token": None}]
        with self.assertRaises(ValidationError):
            self.output.validate(changed)

    def test_input_immutability_configuration_binding_and_signed_limits(self):
        c = copy.deepcopy(self.example["input"])
        before = copy.deepcopy(c)
        out = explain_alert_with_claim_review(c)
        self.assertEqual(c, before)
        canonical = json.dumps(c, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
        self.assertEqual(out["configurationSha256"], hashlib.sha256(canonical).hexdigest())
        c["transactions"][0]["description"] = "Different caller input, still not copied."
        self.assertNotEqual(explain_alert_with_claim_review(c)["configurationSha256"], out["configurationSha256"])
        for value in (str(2**63), str(-(2**63))):
            c = copy.deepcopy(before)
            c["transactions"][0]["amountMinor"] = value
            with self.assertRaises(NumericalError) as error:
                explain_alert_with_claim_review(c)
            self.assertEqual(error.exception.code, "AMOUNT_RANGE")


if __name__ == "__main__":
    unittest.main()
