import copy, json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.credit_memo_facts import credit_memo_facts
from gefi_quant.grounding import domain_digest
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("credit-memo-facts-fixtures.json").read_text())["cases"]


def facts(result):
    return {f["id"]: f for f in result["groundingPayload"]["facts"]}


class CreditMemoFactsTests(unittest.TestCase):
    def test_fixture_cases(self):
        self.assertEqual(len(CASES), 3)
        for case in CASES:
            r = credit_memo_facts(case["input"])
            assert_subset(case["expected"], r, 0)
            self.assertEqual(r["groundingPayloadSha256"], domain_digest("grounding-payload", r["groundingPayload"]))
            self.assertEqual(r["experimentStatus"], "not_run")

    def test_figure_reconciliation_and_covenant_facts(self):
        f = facts(credit_memo_facts(CASES[0]["input"]))
        self.assertEqual(f["reconciliation-residual"]["value"], "0")
        self.assertEqual(f["audited-fs-ebitda"]["value"], "400000")
        self.assertEqual(f["covenant-max-leverage"]["value"], "3")
        self.assertEqual(f["covenant-max-leverage-headroom"]["value"], "0.5")
        self.assertEqual(f["covenant-max-leverage"]["severity"], "normal")
        f = facts(credit_memo_facts(CASES[2]["input"]))
        self.assertEqual(f["reconciliation-residual"]["value"], "10000")
        self.assertEqual(f["reconciliation-residual"]["severity"], "critical")
        self.assertIn("reconciliation_failed", f["identity-ebitda-bridge"]["qualifiers"])
        self.assertEqual(f["covenant-interest-cover"]["value"], "4.444444")
        self.assertIn("rounded_half_even_6dp", f["covenant-interest-cover"]["qualifiers"])

    def test_adverse_contradictory_and_offperiod_evidence_is_retained_critical(self):
        r = credit_memo_facts(CASES[1]["input"])
        f = facts(r)
        for key in ("audited-fs-ebitda", "mgmt-accounts-ebitda"):
            self.assertEqual(f[key]["severity"], "critical")
            self.assertIn("contradictory_source_values", f[key]["qualifiers"])
        self.assertIsNone(f["excluded-q3-pack"]["value"])
        self.assertTrue(f["excluded-q3-pack"]["missingReason"].startswith("period_mismatch"))
        self.assertNotIn("q3-pack-ebitda", f)
        breach = f["covenant-plan-leverage"]
        self.assertEqual((breach["basis"], breach["severity"]), ("forecast", "critical"))
        self.assertTrue({"adverse", "covenant_breached"} <= set(breach["qualifiers"]))
        # every adverse marker is critical (the citation layer rejects otherwise)
        for x in f.values():
            if {"adverse", "covenant_breached"} & set(x["qualifiers"]):
                self.assertEqual(x["severity"], "critical")
        # forecast lines never relabelled historical
        self.assertEqual(f["plan-2026-ebitda"]["basis"], "forecast")
        self.assertIsNone(f["reconciliation-residual"]["value"])

    def test_missing_metric_and_nonpositive_denominator_are_undetermined(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["documents"][0]["lines"] = [l for l in c["documents"][0]["lines"] if l["metric"] != "interest"]
        c["documents"][0]["lines"][2]["amountMinor"] = "-5"  # ebitda negative
        r = credit_memo_facts(c)
        self.assertEqual([x["reason"] for x in r["covenants"]], ["nonpositive_denominator", "metric_unavailable"])

    def test_invalid_inputs_and_proof_required(self):
        for mutate in (
            lambda c: c["documents"][0].update(basis="restated"),
            lambda c: c["documents"].append(copy.deepcopy(c["documents"][0])),
            lambda c: c["identities"][0]["components"][0].update(sign=2),
            lambda c: c["covenants"][0].update(threshold="x"),
            lambda c: c.pop("ratioPlaces"),
            lambda c: c["documents"][0]["lines"][0].update(amountMinor="1.5"),
        ):
            c = copy.deepcopy(CASES[0]["input"])
            mutate(c)
            with self.assertRaises(NumericalError):
                credit_memo_facts(c)
        c = copy.deepcopy(CASES[0]["input"])
        c["requestedAssurance"] = "proof_required"
        r = credit_memo_facts(c)
        self.assertEqual((r["computationStatus"], r["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('credit-memo-facts-2026-12-04')), 8)
