import copy, json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.grounding import domain_digest
from gefi_quant.scenario_comparison import scenario_comparison
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("scenario-comparison-fixtures.json").read_text())["cases"]


def facts(p):
    return {f["id"]: f for f in p["facts"]}


class ScenarioComparisonTests(unittest.TestCase):
    def test_fixture_cases(self):
        self.assertEqual(len(CASES), 3)
        for case in CASES:
            assert_subset(case["expected"], scenario_comparison(case["input"]), 0)

    def test_every_quantitative_statement_matches_results_and_units(self):
        r = scenario_comparison(CASES[0]["input"])
        self.assertEqual(r["comparisonManifestDigest"], domain_digest("scenario-comparison", r["comparisonManifest"]))
        s = facts(r["scenarioPayload"])
        pp = s["cet1_ratio-delta-percentage-point"]
        self.assertEqual((pp["value"], pp["unit"], pp["currency"]), ("-2.5", "percentage_point", None))
        self.assertIn("direction_decrease", pp["qualifiers"])
        rel = s["cet1_ratio-delta-percent"]
        self.assertEqual(rel["value"], "-17.605634")  # -2.5/14.2*100, half-even 6dp
        self.assertNotIn("cet1_ratio-delta-absolute", s)  # percent metric: pp only, never "%" ambiguity
        ni = s["net_income-delta-absolute"]
        self.assertEqual((ni["value"], ni["unit"], ni["currency"], ni["severity"]), ("-1500.75", "currency_amount", "EUR", "critical"))
        self.assertIn("sign_reversal", ni["qualifiers"])
        self.assertIsNone(s["net_income-delta-percent"]["value"])
        self.assertEqual(s["provisions-delta-percent"]["missingReason"], "zero_baseline")
        self.assertEqual(s["threshold-cet1-floor"]["severity"], "critical")
        self.assertEqual(s["attribution-residual"]["value"], "0")
        b = facts(r["baselinePayload"])
        self.assertEqual(b["cet1_ratio-level"]["value"], "14.2")
        # every non-null delta carries a direction consistent with its sign
        for f in s.values():
            kinds = [q for q in f["qualifiers"] if q.startswith("delta_")]
            if kinds and f["value"] is not None:
                d = "unchanged" if f["value"] in ("0",) else "decrease" if f["value"].startswith("-") else "increase"
                self.assertIn(f"direction_{d}", f["qualifiers"], f["id"])

    def test_contradictory_attribution_is_surfaced_critical(self):
        s = facts(scenario_comparison(CASES[1]["input"])["scenarioPayload"])
        a = s["attribution-residual"]
        self.assertEqual((a["value"], a["severity"]), ("-0.2", "critical"))
        self.assertIn("attribution_contradiction", a["qualifiers"])

    def test_missing_decomposition_is_unavailable_not_inferred(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["scenario"]["contributors"], c["attributionMetric"] = None, None
        r = scenario_comparison(c)
        self.assertEqual(r["attribution"]["status"], "unavailable")
        self.assertNotIn("attribution-residual", facts(r["scenarioPayload"]))

    def test_cross_run_mixing_and_invalid_inputs_rejected(self):
        for mutate in (
            lambda c: c["scenario"].update(numericalSemanticsId="stress-semantics-v4"),
            lambda c: c["scenario"].update(period={"start": "2026-01-01", "end": "2027-12-31"}),
            lambda c: c["scenario"].update(horizonMonths=24),
            lambda c: c["scenario"].update(currency="USD"),
            lambda c: c["scenario"].update(runId="run-base"),
            lambda c: c["scenario"]["results"][0].update(unit="ratio"),
            lambda c: c["scenario"]["results"].pop(),
            lambda c: c["scenario"]["contributors"].append({"id": "market_risk", "contribution": "0"}),
            lambda c: c["scenario"]["results"][1].update(value="1e3"),
        ):
            c = copy.deepcopy(CASES[0]["input"])
            mutate(c)
            with self.assertRaises(NumericalError):
                scenario_comparison(c)
        c = copy.deepcopy(CASES[0]["input"])
        c["requestedAssurance"] = "proof_required"
        self.assertEqual(scenario_comparison(c)["code"], "UNSUPPORTED_CAPABILITY")

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('scenario-comparison-2026-12-04')), 6)
