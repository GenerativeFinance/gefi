"""Retained GF-M49 (#161) and GF-M50 (#162) supplemental study results, checked on every CI run.

The studies run once per attempt and append `{stage}-attempt-N.json`; nothing in CI re-executes them. This suite
makes CI retain what they recorded:
- each attempt file is bound to its registered protocol;
- each decision re-derives from the recorded metrics with the study's own rule;
- attempts are contiguous and never replaced;
- the published outcomes are pinned, including GF-M49-FA's failed cash-gap criterion.
A failed result stays failed: changing it requires a new attempt and a deliberate edit here.
"""
import hashlib
import json
import re
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(HERE), str(HERE.parent / "services" / "quant-engine")]

import securitization_stress_experiment as gfm50  # noqa: E402
import working_capital_forecast_experiment as gfm49  # noqa: E402

RESULTS = HERE / "results"
# Final attempts as published in #450. The file digest pins every recorded value, not only the status.
PUBLISHED = {
    "gfm49-forecast-accuracy": {
        "module": gfm49, "experimentId": "GF-M49-FA", "issue": 161, "model": ("gefi_quant.working_capital", "working-capital-1.0.0"),
        "final": {1: "failed"}, "development": 1,
        "criteria": {"cash-gap-accuracy": "failed", "collection-accuracy": "passed", "payment-accuracy": "passed"},
    },
    "gfm50-stress-conservation": {
        "module": gfm50, "experimentId": "GF-M50-SC", "issue": 162, "model": ("gefi_quant.securitization", "securitization-1.1.0"),
        "final": {1: "passed"}, "development": 5,
        "criteria": {"conservation": "passed", "priority": "passed", "reference-agreement": "passed", "stress-consistency": "passed"},
    },
}
FILE = re.compile(r"(development|final)-attempt-(\d+)\.json")


def attempts(study):
    found = {"development": {}, "final": {}}
    for path in sorted((RESULTS / study).iterdir()):
        match = FILE.fullmatch(path.name)
        if not match:
            raise AssertionError(f"unexpected file in {study} results: {path.name}")
        found[match[1]][int(match[2])] = path
    return found


class RetainedStudyResults(unittest.TestCase):
    def test_every_attempt_is_retained_contiguously_and_bound_to_its_study(self):
        for study, spec in PUBLISHED.items():
            found = attempts(study)
            for stage in ("development", "final"):
                numbers = sorted(found[stage])
                self.assertEqual(numbers, list(range(1, len(numbers) + 1)), f"{study} {stage}: attempts are contiguous")
            self.assertEqual(len(found["development"]), spec["development"], f"{study}: development attempts retained")
            self.assertGreaterEqual(len(found["final"]), len(spec["final"]), f"{study}: published final attempts retained")
            for stage, files in found.items():
                for number, path in files.items():
                    record = json.loads(path.read_text())
                    self.assertEqual((record["attempt"], record["stage"]), (number, stage), path.name)
                    self.assertEqual((record["experimentId"], record["issue"], record["protocolId"]),
                                     (spec["experimentId"], spec["issue"], study), path.name)
                    self.assertEqual((record["producer"]["module"], record["producer"].get("modelVersion", record["producer"].get("version"))),
                                     spec["model"], f"{path.name}: exact model identity")
                    if stage == "final":  # Development attempts exercise the pipeline and may run from a working tree.
                        self.assertFalse(record["treeDirty"], f"{path.name} was recorded from a clean committed tree")

    def test_final_decisions_rederive_from_recorded_metrics_under_the_registered_protocol(self):
        for study, spec in PUBLISHED.items():
            module = spec["module"]
            protocol = json.loads(module.PROTOCOL.read_text())
            digest = gfm49.sha256(gfm49.canonical(protocol)) if module is gfm49 else gfm50.digest(protocol)
            for number, path in attempts(study)["final"].items():
                record = json.loads(path.read_text())
                self.assertEqual(record["protocolDigest"], digest, f"{path.name}: registered protocol unchanged since the run")
                decision = module.decide(protocol, record)
                self.assertEqual(decision["status"], record["decision"]["status"], path.name)
                self.assertEqual(decision["criteria"], record["decision"]["criteria"], path.name)

    def test_published_outcomes_are_preserved(self):
        for study, spec in PUBLISHED.items():
            final = attempts(study)["final"]
            for number, status in spec["final"].items():
                record = json.loads(final[number].read_text())
                self.assertEqual(record["decision"]["status"], status, f"{study} final attempt {number}")
                for criterion, outcome in spec["criteria"].items():
                    self.assertEqual(record["decision"]["criteria"][criterion], outcome, f"{study} {criterion}")

    def test_failed_cash_gap_is_reported_with_its_measured_difference(self):
        record = json.loads((RESULTS / "gfm49-forecast-accuracy" / "final-attempt-1.json").read_text())
        metric = record["metrics"]["cash-gap-abs-error-difference"]
        self.assertGreater(metric["interval"]["lower"], 0, "model cash-gap error exceeds the baseline's on the whole interval")
        self.assertIn("interval coverage", [row["metric"] for row in record["unavailableMetrics"]])

    def test_retained_files_are_byte_identical_to_the_published_results(self):
        pinned = {
            "gfm49-forecast-accuracy/final-attempt-1.json": "e55d3fa776fadd2732f1f607239a35027c488baaf3e223c0e3a57ce89c15e33a",
            "gfm50-stress-conservation/final-attempt-1.json": "6910c26d84f28818923c69815ce4ecffaa463b0b6f37dec4bb604ab1378915f4",
        }
        for name, expected in pinned.items():
            self.assertEqual(hashlib.sha256((RESULTS / name).read_bytes()).hexdigest(), expected, name)


if __name__ == "__main__":
    unittest.main()
