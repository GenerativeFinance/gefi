"""#119: independent reconciliation of the retained GF-M06 fixed-score policy-sensitivity attempt.

Recomputes every queue count, rate, paired change, transition and segment status from the published decision
records and the registered protocol alone, without importing the study runner, and compares them with
results/gfm06-policy-threshold-sensitivity/final-attempt-1.json. These are simulated queue assignments on authored
synthetic scores: manual review here is routing behaviour, not lending performance. The separate calibration
attempt stays inconclusive and unchanged. Nothing is re-run, re-scored or rewritten.
"""
import csv
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import unittest

EVAL = Path(__file__).resolve().parents[1]
PROTOCOL_BYTES = (EVAL / "protocols/gfm06-policy-threshold-sensitivity-v1.json").read_bytes()
PROTOCOL = json.loads(PROTOCOL_BYTES)
POPULATION_BYTES = (EVAL / "fixtures" / PROTOCOL["population"]["file"]).read_bytes()
RETAINED = json.loads((EVAL / "results/gfm06-policy-threshold-sensitivity/final-attempt-1.json").read_text())
CALIBRATION = json.loads((EVAL / "results/gfm06-credit-calibration/final-attempt-1.json").read_text())
QUEUES = ("approveCandidate", "manualReview", "declineCandidate")


def records():
    rows = list(csv.DictReader(POPULATION_BYTES.decode("utf-8").splitlines()))
    for r in rows:
        r["probabilityPpm"] = None if r["probabilityPpm"] == "" else int(r["probabilityPpm"])
        r["thinFile"] = {"true": True, "false": False}[r["thinFile"]]
    return rows


def route(r, policy):
    if r["probabilityPpm"] is None or r["thinFile"]:
        return "manualReview"
    if r["probabilityPpm"] < policy["approveBelowPpm"]:
        return "approveCandidate"
    if r["probabilityPpm"] >= policy["declineAtOrAbovePpm"]:
        return "declineCandidate"
    return "manualReview"


def metrics(rows, policy, baseline):
    n = len(rows)
    queue = {r["decisionId"]: route(r, policy) for r in rows}
    base = {r["decisionId"]: route(r, baseline) for r in rows}
    counts = {q: sum(v == q for v in queue.values()) for q in QUEUES}
    base_counts = {q: sum(v == q for v in base.values()) for q in QUEUES}
    return {
        "counts": counts,
        "rates": {q: {"numerator": counts[q], "denominator": n} for q in QUEUES},
        # Percentage points as an exact fraction: 100 x (count - baseline count) / n.
        "deltaFromBaselinePercentagePoints": {q: {"numerator": 100 * (counts[q] - base_counts[q]), "denominator": n} for q in QUEUES},
        "transitions": {
            "intoManualReview": sum(queue[i] == "manualReview" != base[i] for i in queue),
            "outOfManualReview": sum(base[i] == "manualReview" != queue[i] for i in queue),
        },
    }


def same_fraction(a, b):
    return Fraction(int(a["numerator"]), int(a["denominator"])) == Fraction(int(b["numerator"]), int(b["denominator"]))


class PolicySensitivityReconciliation(unittest.TestCase):
    def test_retained_attempt_is_bound_to_these_exact_inputs(self):
        self.assertEqual(sha256(POPULATION_BYTES).hexdigest(), PROTOCOL["population"]["sha256"])
        self.assertEqual(RETAINED["populationSha256"], PROTOCOL["population"]["sha256"])
        self.assertEqual(RETAINED["protocolSha256"], sha256(PROTOCOL_BYTES).hexdigest())
        rows = records()
        self.assertEqual(len(rows), PROTOCOL["population"]["maximumRecords"])
        self.assertEqual(RETAINED["population"], {"n": 136, "scoreUnavailableN": 7, "thinFileN": 8, "forcedReviewN": 15})
        self.assertEqual((sum(r["probabilityPpm"] is None for r in rows), sum(r["thinFile"] for r in rows),
                          sum(r["probabilityPpm"] is None or r["thinFile"] for r in rows)), (7, 8, 15))

    def test_every_policy_and_segment_reconciles_independently(self):
        rows, policies = records(), {p["id"]: p for p in PROTOCOL["policies"]}
        baseline = policies[PROTOCOL["baselinePolicyId"]]
        floor = PROTOCOL["measurement"]["minimumGroupCount"]
        self.assertEqual([p["id"] for p in RETAINED["policies"]], list(policies))
        for retained in RETAINED["policies"]:
            policy = policies[retained["id"]]
            with self.subTest(policy=policy["id"]):
                self.assertEqual((retained["approveBelowPpm"], retained["declineAtOrAbovePpm"]),
                                 (policy["approveBelowPpm"], policy["declineAtOrAbovePpm"]))
                self.assert_metrics(retained["overall"], metrics(rows, policy, baseline))
                for segment, expected_n in PROTOCOL["population"]["segmentCounts"].items():
                    members = [r for r in rows if r["segment"] == segment]
                    got = retained["segments"][segment]
                    self.assertEqual(len(members), expected_n)
                    self.assertEqual(got["n"], expected_n)
                    if expected_n >= floor:
                        self.assertEqual((got["status"], got["reason"]), ("available", None))
                        self.assert_metrics(got["metrics"], metrics(members, policy, baseline))
                    else:
                        reason = "no_records" if expected_n == 0 else "insufficient_records"
                        self.assertEqual((got["status"], got["reason"], got["metrics"]), ("unavailable", reason, None))

    def assert_metrics(self, got, expected):
        self.assertEqual(got["counts"], expected["counts"])
        self.assertEqual(sum(got["counts"].values()), expected["rates"]["manualReview"]["denominator"])
        for q in QUEUES:
            self.assertTrue(same_fraction(got["rates"][q], expected["rates"][q]), q)
            self.assertTrue(same_fraction(got["deltaFromBaselinePercentagePoints"][q], expected["deltaFromBaselinePercentagePoints"][q]), q)
        self.assertEqual(got["transitions"], expected["transitions"])

    def test_published_table_counts(self):
        counts = {p["id"]: tuple(p["overall"]["counts"][q] for q in QUEUES) for p in RETAINED["policies"]}
        self.assertEqual(counts, {"baseline": (39, 74, 23), "lower-approval": (20, 93, 23), "higher-approval": (61, 52, 23),
                                  "lower-decline": (39, 58, 39), "higher-decline": (39, 88, 9)})

    def test_review_routing_is_kept_apart_from_lending_performance(self):
        self.assertEqual(RETAINED["status"], "passed")
        self.assertTrue(all(c["status"] == "passed" and c["observed"] == 0 for c in RETAINED["criteria"].values()))
        self.assertIsNone(RETAINED["uncertainty"])
        for measure in ("Default rates", "calibration", "approval quality", "fairness", "actual reviewer outcomes"):
            self.assertIn(measure, RETAINED["unmeasured"])
        # No field of the report carries an outcome or performance measure; such words appear only in the
        # free-text "unmeasured" disclaimer above.
        keys = set()

        def walk(node):
            if isinstance(node, dict):
                for k, v in node.items():
                    keys.add(k.lower())
                    walk(v)
            elif isinstance(node, list):
                for v in node:
                    walk(v)

        walk(RETAINED)
        for outcome_word in ("default", "brier", "auc", "repay", "loss", "calibrat", "performance"):
            self.assertEqual([k for k in keys if outcome_word in k], [], outcome_word)
        # The separate calibration attempt keeps its inconclusive outcome and its two unmet band criteria.
        self.assertEqual(CALIBRATION["decision"]["status"], "inconclusive")
        self.assertEqual(sorted(k for k, v in CALIBRATION["decision"]["criteria"].items() if v != "passed"),
                         ["ten-percent-band-held-out-lenders", "ten-percent-band-later"])


if __name__ == "__main__":
    unittest.main()
