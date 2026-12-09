"""GF-M06 (#119) model-local handoff: the retained final attempt's cohorts, entity map and status rebind from the
public generator and the recorded files, and substitutions are refused. Nothing is fitted, scored or admitted."""
import ast
import copy
import hashlib
import json
from pathlib import Path
import sys
import unittest
from unittest import mock

EVALUATION = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(EVALUATION))
sys.path.insert(0, str(EVALUATION.parent / "services" / "quant-engine"))
import credit_calibration_experiment as credit  # noqa: E402
import gfm06_research_handoff as handoff  # noqa: E402

PROTOCOL = json.loads(credit.PROTOCOL.read_bytes())
STORED = json.loads(handoff.HANDOFF.read_bytes())


class Gfm06ResearchHandoff(unittest.TestCase):
    def test_handoff_reproduces_without_fitting_or_scoring(self):
        guards = [mock.patch.object(credit, name, side_effect=AssertionError(f"{name} called"))
                  for name in ("fit_scorecard", "score_borrower", "evaluate_scorecard", "logistic", "fit_multinomial", "run")]
        for g in guards:
            g.start()
        try:
            built = handoff.build_handoff()
        finally:
            for g in guards:
                g.stop()
        self.assertEqual(built, STORED)
        self.assertEqual((built["modelExecution"], built["holdoutScoring"], built["admission"]), ("not_run", "not_run", "not_admitted_here"))
        source = ast.parse(Path(handoff.__file__).read_text())
        called = {n.func.attr for n in ast.walk(source) if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute)}
        self.assertFalse(called & {"fit_scorecard", "score_borrower", "evaluate_scorecard", "bootstrap", "run"})

    def test_cohorts_match_the_merged_population_readback(self):
        merged = json.loads((EVALUATION / "results/credit-mortgage-population-readback-1.json").read_bytes())
        credit_study = next(s for s in merged["studies"] if s["experimentId"] == "GF-M06")
        for cohort in STORED["split"]["cohorts"]:
            population = credit_study["populations"][cohort["id"]]
            self.assertEqual((cohort["memberCount"], cohort["membersSha256"]), (population["memberCount"], population["membersSha256"]))
        self.assertEqual(STORED["retained"]["reportSha256"], credit_study["reportSha256"])
        self.assertEqual(STORED["retained"]["reportSha256"], hashlib.sha256((credit.RESULTS / "final-attempt-1.json").read_bytes()).hexdigest())

    def test_cohort_rules_and_cutoff(self):
        split = STORED["split"]
        self.assertEqual(split["cutoff"], "2029-12-31")
        self.assertEqual({c["id"]: c["rule"] for c in split["cohorts"]},
                         {"laterOrigination": "time", "heldOutLenders": "entity", "heldOutLendersLater": "entity_and_time"})
        held_out = {l for c in split["cohorts"] if c["rule"] != "time" for l in c["lenders"]}
        self.assertFalse(held_out & set(split["trainingLenders"]))
        self.assertEqual(split["entities"]["lenders"], 10)

    def test_final_stays_inconclusive(self):
        self.assertEqual((STORED["retained"]["registeredStatus"], STORED["rederivedStatus"]), ("inconclusive", "inconclusive"))
        self.assertEqual(STORED["unresolvedCriteria"], ["ten-percent-band-held-out-lenders", "ten-percent-band-later"])

    def test_cohort_rule_is_derived_not_asserted(self):
        final = PROTOCOL["partitions"]["final"]
        self.assertEqual(handoff.cohort_rule(PROTOCOL, "x", final["heldOutLenders"]), "entity")
        mixed = {"lenders": "all", "originated": final["heldOutLenders"]["originated"]}  # shares training lenders and period
        with self.assertRaisesRegex(handoff.HandoffMismatch, "x lender set"):
            handoff.cohort_rule(PROTOCOL, "x", mixed)
        straddle = {"lenders": "heldOutLenders", "originated": ["2029-06-01", "2030-06-30"]}
        with self.assertRaisesRegex(handoff.HandoffMismatch, "x origination window"):
            handoff.cohort_rule(PROTOCOL, "x", straddle)
        same = {"lenders": "trainingLenders", "originated": ["2027-01-01", "2029-12-31"]}
        with self.assertRaisesRegex(handoff.HandoffMismatch, "neither"):
            handoff.cohort_rule(PROTOCOL, "x", same)

    def test_status_substitution_is_refused(self):
        contract = json.loads((credit.RESULTS / "final-attempt-1.contract.json").read_bytes())
        relabelled = copy.deepcopy(contract)
        relabelled["registeredStatus"] = "passed"
        narrowed = copy.deepcopy(contract)  # both band intervals inside [-0.03, 0.03]: re-derives passed
        for m in narrowed["metrics"]:
            if m["id"].startswith("ten-percent-band-error"):
                m["interval"] = [-0.01, 0.01]
        self.assertEqual(handoff.contract_status(narrowed["criteria"], narrowed["metrics"]), "passed")
        retained = handoff.readback.read_retained(credit, handoff.readback.credit_populations)
        real = json.loads
        for substitute, message in ((relabelled, "final contract status"), (narrowed, "final contract status")):
            def loads(raw, substitute=substitute):
                value = real(raw)
                return substitute if isinstance(value, dict) and "sourceReportSha256" in value else value
            with self.subTest(message=message, status=substitute["registeredStatus"]), \
                    mock.patch.object(handoff.readback, "read_retained", return_value=retained), \
                    mock.patch.object(handoff.json, "loads", side_effect=loads), \
                    self.assertRaisesRegex(handoff.HandoffMismatch, message):
                handoff.build_handoff()

    def test_retained_files_are_not_written(self):
        before = {p: p.read_bytes() for p in sorted(credit.RESULTS.iterdir())}
        handoff.build_handoff()
        self.assertEqual({p: p.read_bytes() for p in sorted(credit.RESULTS.iterdir())}, before)


if __name__ == "__main__":
    unittest.main()
