"""GF-M39 (#151): the retained final attempt's #73 contract projection agrees with the attempt it restates."""
from hashlib import sha256
import json
from pathlib import Path
import unittest

EVALUATION = Path(__file__).resolve().parents[1]
ATTEMPT = EVALUATION / "results/gfm39-fund-cash-conformance/final-attempt-1.json"
CONTRACT = ATTEMPT.with_suffix(".contract.json")
PROTOCOL = EVALUATION / "protocols/gfm39-fund-cash-conformance-v1.json"
OPERATORS = {"eq": lambda v, t: v == t, "lte": lambda v, t: v <= t, "gte": lambda v, t: v >= t,
             "lt": lambda v, t: v < t, "gt": lambda v, t: v > t}


def outcome(criterion, metrics):
    """The shared point-criterion rule for an interval-free metric: passed or failed, never inferred when missing."""
    metric = next((m for m in metrics if m["id"] == criterion["metricId"]), None)
    if metric is None or metric["value"] is None:
        return "not_run"
    if metric.get("interval") is not None:
        raise AssertionError(f"{criterion['id']}: GF-M39 registered point criteria only")
    return "passed" if OPERATORS[criterion["operator"]](metric["value"], criterion["threshold"]) else "failed"


class Gfm39RetainedContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.attempt = json.loads(ATTEMPT.read_bytes())
        cls.contract = json.loads(CONTRACT.read_bytes())

    def test_binds_the_registered_protocol_and_the_unchanged_attempt(self):
        self.assertEqual(self.contract["sourceReportSha256"], sha256(ATTEMPT.read_bytes()).hexdigest())
        self.assertEqual(self.contract["sourceProtocolSha256"], sha256(PROTOCOL.read_bytes()).hexdigest())
        self.assertEqual(self.contract["sourceProtocolSha256"], self.attempt["protocolSha256"])
        # Pinned so a re-recorded attempt cannot silently carry this projection along.
        self.assertEqual(self.contract["sourceReportSha256"], "d66928597599e4cfb0553e0f49509c2e489643ff5478463c0937dabf720b7742")

    def test_restates_criteria_and_metrics_verbatim(self):
        self.assertEqual(self.contract["criteria"], self.attempt["criteria"])
        self.assertEqual(self.contract["metrics"], self.attempt["metrics"])
        protocol = json.loads(PROTOCOL.read_bytes())
        self.assertEqual({c["id"] for c in self.contract["criteria"]}, {c["id"] for c in protocol["criteria"]})
        self.assertEqual(len(self.contract["criteria"]), 7)
        self.assertTrue(all(m["denominator"] > 0 for m in self.contract["metrics"]))

    def test_status_recomputes_from_the_metrics(self):
        outcomes = {c["id"]: outcome(c, self.contract["metrics"]) for c in self.contract["criteria"]}
        self.assertEqual(outcomes, self.attempt["criterionOutcomes"])
        status = "passed" if set(outcomes.values()) == {"passed"} else "failed" if "failed" in outcomes.values() else "inconclusive"
        self.assertEqual((self.contract["registeredStatus"], self.attempt["status"], status), ("passed", "passed", "passed"))

    def test_a_changed_observation_would_not_pass(self):
        metrics = [dict(m) for m in self.contract["metrics"]]
        metrics[0]["value"] = 1.0
        self.assertEqual(outcome(self.contract["criteria"][0], metrics), "failed")
        self.assertEqual(outcome(self.contract["criteria"][0], metrics[1:]), "not_run")

    def test_forecast_error_stays_unavailable_and_nothing_is_admitted(self):
        self.assertIn("forecast-error", self.attempt["unavailableMetrics"])
        self.assertNotIn("forecast-error", {m["id"] for m in self.contract["metrics"]})
        text = " ".join(self.contract["limitations"])
        self.assertIn("forecast-error stays unavailable", text)
        self.assertIn("Not admitted", text)


if __name__ == "__main__":
    unittest.main()
