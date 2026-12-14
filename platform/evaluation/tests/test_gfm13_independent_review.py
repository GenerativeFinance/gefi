"""Collected regressions for the preregistered synthetic review pack."""

from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

EVALUATION = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(EVALUATION))
from gfm13_independent_review import evaluate, load_pack, materialize, observation, review_documents  # noqa: E402


class IndependentTradeDocumentReviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fresh = evaluate()

    def test_every_preregistered_criterion_passes_without_claiming_ocr_measurement(self):
        self.assertEqual(self.fresh["status"], "passed", self.fresh["criteria"])
        self.assertEqual(self.fresh["catalogueExperimentStatus"], "not_run")
        self.assertEqual(self.fresh["unavailable"]["ocrAccuracy"], "not_measured")
        self.assertEqual(self.fresh["unavailable"]["extractionLatency"], "not_measured")
        self.assertEqual(len(self.fresh["observations"]), 6)
        self.assertEqual(self.fresh["baselines"]["pageCountOnly"], {"tp": 0, "fp": 0, "fn": 2, "tn": 4})
        self.assertEqual(self.fresh["baselines"]["literalQuantity"], {"tp": 1, "fp": 1, "fn": 0, "tn": 0})

    def test_replays_the_retained_observations_without_comparing_wall_clock(self):
        archive = EVALUATION / "results/gfm13-independent-review/attempt-1.json"
        first = json.loads(archive.read_bytes())
        self.assertEqual(len(first["runtime"]["compositionWallNanoseconds"]), 6)
        self.assertEqual({k: v for k, v in self.fresh.items() if k != "runtime"},
                         {k: v for k, v in first.items() if k != "runtime"})

    def test_oracle_fails_substituted_page_dimensions_rule_discrepancy_and_handoff(self):
        _, fixture, labels = load_pack()
        case, label = next((c, l) for c, l in zip(fixture["cases"], labels, strict=True) if c["id"] == "quantity-conflict")
        config = materialize(fixture, case)
        output = review_documents(config)
        wrong = deepcopy(output)
        quantity = next(row for row in wrong["fieldEvidence"]
                        if row["documentId"] == "lantern-bill" and row["field"] == "quantity")
        quantity["citation"]["receivedPage"] = 1
        quantity["citation"]["bbox"] = ["0.10000000", "0.10000000", "0.80000000", "0.80000000"]
        rule = next(row for row in wrong["reconciliation"]["checks"] if row["ruleId"] == "MATCH-TRANSPORT-MASS")
        rule["status"] = "consistent"
        finding = next(row for row in wrong["findings"] if row["ruleId"] == "MATCH-TRANSPORT-MASS")
        finding["sources"] = finding["sources"][:-1]
        wrong["exportApproval"] = "approved"
        checks = observation(fixture, label, config, wrong)["comparisons"]
        for metric in ("coordinatesExact", "reconciliationExact", "ruleHandoffExact", "reviewDraftExact"):
            with self.subTest(metric=metric):
                self.assertTrue(any(not item["matches"] for item in checks[metric]))
