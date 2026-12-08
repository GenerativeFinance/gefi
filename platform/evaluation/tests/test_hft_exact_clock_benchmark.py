"""Exact seeded replay and artifact checks, with no host performance thresholds."""

from copy import deepcopy
import json
import unittest
from unittest.mock import patch

import hft_exact_clock_benchmark as benchmark


class ExactClockBenchmarkTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol = benchmark.load_protocol()
        cls.retained = json.loads(benchmark.RESULT.read_bytes())
        cls.evidence = benchmark.deterministic(cls.protocol)

    def test_retained_seed_matches_the_complete_causal_phase_oracle(self):
        metrics = benchmark.verify(self.protocol, self.retained, self.evidence)
        self.assertEqual(metrics, self.protocol["criteria"])
        self.assertEqual(self.retained["empiricalStatus"], "not_run")
        diagnostic = self.evidence["observed"]["replayDiagnostics"]
        self.assertEqual((diagnostic["gaps"], diagnostic["outOfOrder"], diagnostic["duplicates"]), (48, 48, 48))
        self.assertEqual((diagnostic["snapshots"], diagnostic["missingMessages"]), (96, "48"))
        first_block = self.evidence["observed"]["signalByDelay"][0]["samples"][:8]
        self.assertEqual([row["status"] for row in first_block], [
            "emitted", "emitted", "unreliable_book_awaiting_snapshot", "unreliable_book_awaiting_snapshot",
            "emitted", "crossed_book_suppressed", "emitted", "emitted",
        ])

    def test_arrival_roundtrip_and_each_sample_partition_match_the_baseline(self):
        evidence = self.evidence
        parts = evidence["partitions"]
        self.assertEqual(parts["arrivalArtifactSha256"], evidence["artifactSha256"])
        self.assertEqual({k: v["batches"] for k, v in parts["sampleWidths"].items()}, {"1": 64, "7": 10, "19": 4})
        self.assertEqual({v["projectionSha256"] for v in parts["sampleWidths"].values()},
                         {evidence["referenceProjectionSha256"]})

    def test_future_quote_can_change_the_label_without_changing_visible_features(self):
        config = benchmark.build_input(self.protocol["population"])
        mutated = deepcopy(config)
        mutated["messages"][8]["price"] = mutated["messages"][0]["asks"][0]["price"]

        def row(data):
            # Delay one sees capture offset five; its label sees offset eight.
            return benchmark.producer.hft_exact_clock(data)["signalByDelay"][1]["samples"][5]

        baseline, after = row(config), row(mutated)
        self.assertNotEqual(baseline["label"], after["label"])
        self.assertEqual({k: v for k, v in baseline.items() if k != "label"},
                         {k: v for k, v in after.items() if k != "label"})

    def test_limits_reject_before_delegating_to_replay(self):
        population = self.protocol["population"]
        loads = benchmark.refusals(population, benchmark.build_input(population))
        self.assertEqual(loads["accepted72WorkUnits"], 1_977_456)
        with patch.object(benchmark.producer, "hft_signal", side_effect=AssertionError("budget must reject early")):
            self.assertEqual({name: benchmark.rejected(config) for name, config in loads["refused"].items()}, {
                "aggregate73": "REPLAY_WORK_LIMIT", "messageCount": "MESSAGE_LIMIT", "snapshotLevels": "SNAPSHOT_LEVEL_LIMIT",
            })

    def test_retained_feature_partition_and_performance_substitutions_fail(self):
        for mutate in (
            lambda r: r["deterministic"]["observed"]["signalByDelay"][0]["samples"][0].update(mid=benchmark.number(0)),
            lambda r: r["deterministic"]["partitions"]["sampleWidths"]["7"].update(projectionSha256="0" * 64),
            lambda r: r["performance"].update(medianWallNs=1),
            lambda r: r["performance"]["memory"].update(artifactSha256="0" * 64),
        ):
            altered = deepcopy(self.retained)
            mutate(altered)
            with self.assertRaises(ValueError):
                benchmark.verify(self.protocol, altered, self.evidence)
