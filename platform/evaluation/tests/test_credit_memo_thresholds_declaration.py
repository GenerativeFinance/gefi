"""GF-M77 credit-memo-facts-1.1.0 declaration held to its producer, the unchanged 1.0.0 study, the retained #582
threshold receipt and a hand-derived breach case, re-landed on main from #582/#585 (#189).

Source-bound facts on public synthetic documents only: no memo language, credit judgment or professional review.
"""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.credit_memo_facts import credit_memo_facts
from gefi_quant.credit_memo_thresholds import credit_memo_thresholds

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "credit-memo-facts-1.1.0"


def facts(result):
    return {f["id"]: f for f in result["groundingPayload"]["facts"]}


class CreditMemoThresholdsDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)

    def valid(self, validator, value):
        return not list(validator.iter_errors(value))

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"]),
                         ("unsupported_complete_workload", "deterministic"))
        self.assertEqual(self.declaration["evidence"]["revised"]["experimentStatus"], "not_run")

    def test_producer_and_historical_evidence_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{credit_memo_thresholds.__module__}.{credit_memo_thresholds.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        historical = self.declaration["evidence"]["historical"]
        for item in (producer, *producer["dependencies"], historical["producer"], historical["protocol"],
                     historical["inputs"], historical["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        observed = json.loads((PLATFORM / historical["observations"]["path"]).read_text())
        self.assertEqual(observed["moduleSha256"], historical["producer"]["sha256"])
        self.assertEqual(historical["producer"]["observedModuleSha256"], observed["moduleSha256"])
        plans = {p["id"]: p for p in json.loads((PLATFORM / "ci/financial-owner-reference-plans.json").read_text())}
        self.assertEqual(plans[historical["profile"]]["unitBinding"]["algorithmVersion"], historical["version"])
        protocol = json.loads((PLATFORM / historical["protocol"]["path"]).read_text())
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"]))
        self.assertNotEqual(producer["module"], "gefi_quant.credit_memo_facts")

    def test_retained_receipt_links_name_these_producer_bytes(self):
        receipts = self.declaration["evidence"]["retainedReceipts"]
        artifact = receipts["thresholdArtifact"]
        self.assertEqual(artifact["engineSha256"], self.declaration["producer"]["sha256"])
        evaluation = receipts["memoReviewEvaluation"]
        for item in (evaluation["protocol"], evaluation["result"]):
            with self.subTest(path=item["path"]):
                body = (PLATFORM / item["path"]).read_bytes()
                self.assertEqual(sha256(body).hexdigest(), item["sha256"])
                linked = json.loads(body)["references"]["thresholdEvidence"]
                self.assertEqual((linked["pullRequest"], linked["head"], linked["path"], linked["sha256"]),
                                 (artifact["pullRequest"], artifact["head"], artifact["artifactPath"],
                                  artifact["artifactSha256"]))

    def test_dependencies_are_the_producer_import_closure_and_pin_1_0_0(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"),
                                 str(PLATFORM / "services/quant-engine"), relative],
                                check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)
        pins = {d["path"]: d["sha256"] for d in producer["dependencies"]}
        historical = self.declaration["evidence"]["historical"]["producer"]
        self.assertEqual(pins[historical["path"]], historical["sha256"])

    def test_eight_frozen_gf_m77_cases_replay_and_conform_through_1_1_0(self):
        rows = replay(self.declaration["evidence"]["historical"]["profile"])
        protocol = json.loads((PLATFORM / self.declaration["evidence"]["historical"]["protocol"]["path"]).read_text())
        self.assertEqual(sorted(r["id"] for r in rows), sorted(protocol["population"]["caseIds"]))
        self.assertEqual(len(rows), 8)
        for row in rows:
            with self.subTest(case=row["id"]):
                supplied = deepcopy(row["input"])
                if "errorCode" in row["observed"]:
                    with self.assertRaises(NumericalError) as raised:
                        credit_memo_thresholds(supplied)
                    self.assertEqual(raised.exception.code, row["observed"]["errorCode"])
                    continue
                self.assertTrue(self.valid(self.inputs, supplied))
                result = credit_memo_thresholds(supplied)
                self.assertTrue(self.valid(self.outputs, result), list(self.outputs.iter_errors(result))[:1])
                self.assertEqual(supplied, row["input"])
                self.assertEqual(result["modelVersion"], NAME)
                original = credit_memo_facts(deepcopy(row["input"]))
                self.assertEqual(original, row["observed"])
                if result["computationStatus"] == "computed":
                    kept = original["groundingPayload"]["facts"]
                    self.assertEqual(result["groundingPayload"]["facts"][:len(kept)], kept)
                    for key in ("covenants", "identities", "documents", "contradictions", "reconciliationStatus"):
                        self.assertEqual(result[key], original[key], key)

    def test_hand_derived_example_reconciles(self):
        value, expected = self.example["input"], self.example["output"]
        self.assertTrue(self.valid(self.inputs, value))
        self.assertTrue(self.valid(self.outputs, expected), list(self.outputs.iter_errors(expected))[:1])
        self.assertEqual(credit_memo_thresholds(deepcopy(value)), expected)
        lines = {r["metric"]: int(r["amountMinor"]) for r in value["documents"][0]["lines"]}
        # Identity: revenue 1,000,000.00 - opex 600,000.00 = EBITDA 400,000.00.
        self.assertEqual(lines["revenue"] - lines["opex"] - lines["ebitda"], 0)
        # Max leverage: net debt 1,600,000.00 / EBITDA 400,000.00 = 4x against 3.5x, headroom -0.5 (breach).
        # Min interest cover: EBITDA 400,000.00 / interest 80,000.00 = 5x against 4x, headroom +1 (pass).
        terms = {c["id"]: c for c in value["covenants"]}
        leverage = Fraction(lines["net_debt"], lines["ebitda"])
        cover = Fraction(lines["ebitda"], lines["interest"])
        self.assertEqual((leverage, Fraction(terms["max-leverage"]["threshold"])), (4, Fraction(7, 2)))
        self.assertEqual((cover, Fraction(terms["interest-cover"]["threshold"])), (5, 4))
        status = {c["id"]: c["status"] for c in expected["covenants"]}
        self.assertEqual(status, {"max-leverage": "breached", "interest-cover": "passed"})
        selected = facts(expected)
        for name, ratio in (("max-leverage", leverage), ("interest-cover", cover)):
            with self.subTest(covenant=name):
                self.assertEqual(Fraction(selected[f"covenant-{name}"]["value"]), ratio)
                term = selected[f"covenant-{name}-limit"]
                self.assertEqual(Fraction(term["value"]), Fraction(terms[name]["threshold"]))
                self.assertEqual((term["basis"], term["severity"], term["unit"]), ("requirement", "critical", "ratio"))
                self.assertIn("limit_" + terms[name]["comparison"], term["qualifiers"])
                self.assertNotIn("adverse", term["qualifiers"])
        self.assertIn("adverse", selected["covenant-max-leverage"]["qualifiers"])
        self.assertEqual(expected["judgment"], "professional_review_required")
        original = credit_memo_facts(deepcopy(value))["groundingPayload"]["facts"]
        self.assertEqual(expected["groundingPayload"]["facts"][:len(original)], original)
        self.assertEqual(len(expected["groundingPayload"]["facts"]) - len(original), 2)

    def test_forged_outputs_fail_the_schema(self):
        good = self.example["output"]
        forgeries = []
        f = deepcopy(good); facts(f)["covenant-max-leverage-limit"].update(basis="historical"); forgeries.append(f)
        f = deepcopy(good); facts(f)["covenant-max-leverage-limit"].update(value=None); forgeries.append(f)
        f = deepcopy(good); f["judgment"] = "approved"; forgeries.append(f)
        f = deepcopy(good); f["modelVersion"] = "credit-memo-facts-1.0.0"; forgeries.append(f)
        for i, forged in enumerate(forgeries):
            with self.subTest(forgery=i):
                self.assertFalse(self.valid(self.outputs, forged))

    def test_refusals_and_blocks(self):
        data = deepcopy(self.example["input"])
        data["covenants"][0]["threshold"] = "3.5e0"
        self.assertFalse(self.valid(self.inputs, data))
        with self.assertRaises(NumericalError):
            credit_memo_thresholds(data)
        data = deepcopy(self.example["input"])
        data["requestedAssurance"] = "proof_required"
        result = credit_memo_thresholds(data)
        self.assertTrue(self.valid(self.outputs, result))
        self.assertEqual(result["code"], "UNSUPPORTED_CAPABILITY")
        self.assertNotIn("groundingPayload", result)
        # Conflicting same-period sources leave the ratio unavailable but keep the supplied term.
        data = deepcopy(self.example["input"])
        conflicting = deepcopy(data["documents"][0])
        conflicting["id"] = "conflicting"
        next(r for r in conflicting["lines"] if r["metric"] == "ebitda")["amountMinor"] = "20000000"
        data["documents"].append(conflicting)
        result = credit_memo_thresholds(data)
        self.assertTrue(self.valid(self.outputs, result))
        self.assertIsNone(facts(result)["covenant-max-leverage"]["value"])
        self.assertEqual(facts(result)["covenant-max-leverage-limit"]["value"], "3.5")
        self.assertEqual(result["reconciliationStatus"], "unavailable")


if __name__ == "__main__":
    unittest.main()
