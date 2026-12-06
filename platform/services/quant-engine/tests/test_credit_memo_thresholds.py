"""Independent arithmetic and source-preservation checks for additive1.1 facts."""
import copy
from fractions import Fraction
import json
import hashlib
import subprocess
import sys
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.credit_memo_facts import credit_memo_facts
from gefi_quant.credit_memo_thresholds import credit_memo_thresholds
from gefi_quant.grounding import domain_digest
from reference_study import replay

STUDIES = Path(__file__).parent / "reference_studies"
CASES = json.loads((STUDIES / "credit-memo-facts-2026-12-04-inputs.json").read_text())["cases"]


class CreditMemoThresholdTests(unittest.TestCase):
    def test_original_experiment_and_producer_replay_unchanged(self):
        rows = replay("credit-memo-facts-2026-12-04")
        self.assertEqual(len(rows), 8)
        for row in rows:
            if "modelVersion" in row["observed"]:
                self.assertEqual(row["observed"]["modelVersion"], "credit-memo-facts-1.0.0")

    def test_every_frozen_input_keeps_original_facts_and_exact_supplied_thresholds(self):
        tested = 0
        for case in CASES:
            config, before = copy.deepcopy(case["input"]), copy.deepcopy(case["input"])
            try:
                old = credit_memo_facts(config)
            except NumericalError as error:
                with self.assertRaises(NumericalError) as raised:
                    credit_memo_thresholds(config)
                self.assertEqual(raised.exception.code, error.code)
                continue
            new = credit_memo_thresholds(config)
            self.assertEqual(config, before)
            self.assertEqual(new["modelVersion"], "credit-memo-facts-1.1.0")
            if old["computationStatus"] != "computed":
                self.assertNotIn("groundingPayload", new)
                continue
            tested += 1
            original = old["groundingPayload"]["facts"]
            self.assertEqual(new["groundingPayload"]["facts"][:len(original)], original)
            self.assertEqual(new["covenants"], old["covenants"])
            self.assertEqual(new["suppliedCovenantDefinitions"], config["covenants"])
            facts = {f["id"]: f for f in new["groundingPayload"]["facts"]}
            for cov in config["covenants"]:
                term = facts[f"covenant-{cov['id']}-limit"]
                self.assertEqual(Fraction(term["value"]), Fraction(cov["threshold"]))
                self.assertEqual((term["basis"], term["severity"], term["unit"]), ("requirement", "critical", "ratio"))
                self.assertIn("limit_" + cov["comparison"], term["qualifiers"])
                self.assertIn("test_basis_" + cov["basis"], term["qualifiers"])
            self.assertEqual(new["groundingPayloadSha256"], domain_digest("grounding-payload", new["groundingPayload"]))
        self.assertGreaterEqual(tested, 5)

    def test_breach_recomputes_independently_and_changed_term_changes_source(self):
        config = copy.deepcopy(next(c["input"] for c in CASES if c["id"] == "leverage-breach"))
        output = credit_memo_thresholds(config)
        lines = {r["metric"]: int(r["amountMinor"]) for r in config["documents"][0]["lines"]}
        ratio, threshold = Fraction(lines["net_debt"], lines["ebitda"]), Fraction(config["covenants"][0]["threshold"])
        self.assertEqual((ratio, threshold, threshold-ratio), (4, Fraction(7,2), Fraction(-1,2)))
        self.assertEqual(output["covenants"][0]["status"], "breached")
        config["covenants"][0]["threshold"] = "4.5"
        changed = credit_memo_thresholds(config)
        self.assertEqual(changed["covenants"][0]["status"], "passed")
        self.assertNotEqual(changed["configurationSha256"], output["configurationSha256"])
        self.assertNotEqual(changed["groundingPayloadSha256"], output["groundingPayloadSha256"])

    def test_undetermined_ratio_retains_term_without_inventing_ratio(self):
        config = copy.deepcopy(CASES[0]["input"])
        for doc in config["documents"]:
            doc["lines"] = [r for r in doc["lines"] if r["metric"] != "net_debt"]
        facts = {f["id"]: f for f in credit_memo_thresholds(config)["groundingPayload"]["facts"]}
        self.assertIsNone(facts["covenant-max-leverage"]["value"])
        self.assertEqual(facts["covenant-max-leverage-limit"]["value"], "3.5")
        self.assertNotIn("covenant_breached", facts["covenant-max-leverage-limit"]["qualifiers"])

    def test_twelve_digit_term_not_rounded_to_ratio_display_places(self):
        config = copy.deepcopy(CASES[0]["input"])
        config["ratioPlaces"], config["covenants"][0]["threshold"] = 0, "3.500000000001"
        facts = credit_memo_thresholds(config)["groundingPayload"]["facts"]
        self.assertEqual(next(f["value"] for f in facts if f["id"] == "covenant-max-leverage-limit"), "3.500000000001")

    def test_long_legacy_valid_covenant_id_stays_within_shared_identity_bound(self):
        config = copy.deepcopy(CASES[0]["input"])
        config["covenants"] = config["covenants"][:1]
        config["covenants"][0]["id"] = "x" * 110
        self.assertEqual(len(credit_memo_facts(config)["groundingPayload"]["facts"][-1]["id"]), 128)
        facts = credit_memo_thresholds(config)["groundingPayload"]["facts"]
        self.assertLessEqual(len(facts[-1]["id"]), 128)
        self.assertLessEqual(len(facts[-1]["metric"]), 128)

    def test_document_adapter_identifies_the_executed_projection_and_legacy_dependency(self):
        root = Path(__file__).resolve().parents[1]
        revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
        evidence = json.loads(subprocess.check_output(
            [sys.executable, "-m", "gefi_quant.document_workflow", "--issue", "189", "--source-revision", revision],
            cwd=root, text=True))
        provenance = evidence["provenance"]
        engine = root / "gefi_quant/credit_memo_thresholds.py"
        self.assertEqual(provenance["engine"]["id"], "credit-memo-thresholds-python")
        self.assertEqual(provenance["engine"]["sha256"], hashlib.sha256(engine.read_bytes()).hexdigest())
        self.assertIn("gefi_quant/credit_memo_facts.py", {r["path"] for r in provenance["inventory"]})
        self.assertEqual(evidence["cases"][0]["result"]["modelVersion"], "credit-memo-facts-1.1.0")

    def test_additive_projection_retains_the_shared_fact_bound(self):
        config = copy.deepcopy(CASES[0]["input"])
        config["identities"], config["covenants"] = [], config["covenants"][:1]
        documents = []
        for index, count in enumerate([64,63,63,63]):
            metrics = (["net_debt", "ebitda"] if index == 0 else [])
            metrics += [f"other_{index}_{i}" for i in range(count-len(metrics))]
            documents.append({"id": f"doc{index}", "version": "v1", "role": "financials",
                              "period": config["reportingPeriod"], "basis": "historical",
                              "lines": [{"metric": metric, "amountMinor": "100"} for metric in metrics]})
        config["documents"] = documents
        self.assertEqual(len(credit_memo_facts(config)["groundingPayload"]["facts"]), 256)
        with self.assertRaises(NumericalError) as error:
            credit_memo_thresholds(config)
        self.assertEqual(error.exception.code, "GROUNDING_LIMIT")

    def test_invalid_terms_and_required_proof_do_not_emit_approved_fact(self):
        for threshold in ["NaN", "3.5e0", "3.5000000000001", "1000001"]:
            config = copy.deepcopy(CASES[0]["input"])
            config["covenants"][0]["threshold"] = threshold
            with self.assertRaises(NumericalError):
                credit_memo_thresholds(config)
        config = copy.deepcopy(CASES[0]["input"])
        config["requestedAssurance"] = "proof_required"
        output = credit_memo_thresholds(config)
        self.assertEqual(output["computationStatus"], "blocked")
        self.assertNotIn("groundingPayload", output)
        self.assertEqual(output["assurance"], "unsupported_complete_workload")


if __name__ == "__main__":
    unittest.main()
