import copy, json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.lp_report_facts import lp_report_facts
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("lp-report-facts-fixtures.json").read_text())["cases"]


def facts(result):
    return {f["id"]: f for f in result["groundingPayload"]["facts"]}


class LpReportFactsTests(unittest.TestCase):
    def test_fixture_cases(self):
        self.assertEqual(len(CASES), 3)
        for case in CASES:
            assert_subset(case["expected"], lp_report_facts(case["input"]), 0)

    def test_totals_match_performance_engine_with_gross_net_and_realisation_labels(self):
        f = facts(lp_report_facts(CASES[0]["input"]))
        self.assertEqual(f["dpi-fund-net-marks-v1"]["value"], "0.181818")
        self.assertEqual(f["rvpi-fund-net-marks-v1"]["value"], "0.727273")
        self.assertEqual(f["tvpi-fund-net-marks-v1"]["value"], "0.909091")
        self.assertEqual(f["tvpi-fund-gross-marks-v1"]["value"], "1.2")
        self.assertEqual(f["distributed-fund-gross-marks-v1"]["value"], "0.3")
        self.assertEqual(f["reconciliation-residual-marks-v1"]["value"], "0")
        for x in f.values():
            if "performance_metric" in x["qualifiers"]:
                q = set(x["qualifiers"])
                self.assertEqual(len(q & {"gross", "net"}), 1, x["id"])
                self.assertEqual(len(q & {"realised", "unrealised"}), 1, x["id"])
        self.assertIn("realised", f["dpi-fund-net-marks-v1"]["qualifiers"])
        self.assertIn("unrealised", f["rvpi-fund-net-marks-v1"]["qualifiers"])
        self.assertNotIn("performance_metric", f["tvpi-fund-net-marks-v1"]["qualifiers"])
        # independent closed form for one call and one terminal value 364 days later (ACT/365F)
        for name, ratio in (("net", 100 / 110), ("gross", 120 / 100)):
            self.assertAlmostEqual(float(f[f"irr-fund-{name}-marks-v1"]["value"]), ratio ** (365 / 364) - 1, places=6)

    def test_investor_scope_only_exposes_that_investor(self):
        f = facts(lp_report_facts(CASES[1]["input"]))
        self.assertEqual(f["paid_in-lp-a-net-marks-v1"]["value"], "0.66")
        self.assertFalse(any("lp-b" in k for k in f))
        self.assertFalse(any(k.startswith("dpi-fund") for k in f))

    def test_corrected_marks_invalidate_old_citations(self):
        old = facts(lp_report_facts(CASES[0]["input"]))
        new_result = lp_report_facts(CASES[2]["input"])
        new = facts(new_result)
        self.assertFalse(set(old) & set(new), "fact identities must change with the mark snapshot")
        corr = new["mark-correction-marks-v2"]
        self.assertEqual((corr["value"], corr["severity"]), ("-0.05", "critical"))
        self.assertEqual(new["reconciliation-residual-marks-v2"]["value"], "0.05")
        self.assertIn("reconciliation_failed", new["reconciliation-residual-marks-v2"]["qualifiers"])

    def test_mixed_periods_unknown_recipient_scope_and_proof_required(self):
        for mutate in (
            lambda c: c["reportingPeriod"].update(end="2026-09-30"),
            lambda c: c.update(investorScope="lp-z"),
            lambda c: c["investors"].append(copy.deepcopy(c["investors"][0])),
            lambda c: c["markSnapshot"].update(supersededId="marks-v0"),
            lambda c: c["performance"]["net"]["flows"][0].update(currency="EUR"),
        ):
            c = copy.deepcopy(CASES[0]["input"])
            mutate(c)
            with self.assertRaises(NumericalError):
                lp_report_facts(c)
        c = copy.deepcopy(CASES[0]["input"])
        c["requestedAssurance"] = "proof_required"
        self.assertEqual(lp_report_facts(c)["code"], "UNSUPPORTED_CAPABILITY")

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('lp-report-facts-2026-12-04')), 6)
