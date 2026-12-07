"""Registered GF-M68 timing regression, independent decisions and retained failure."""
from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import gfm68_point_in_time_experiment as study
from gefi_quant.momentum_point_in_time import prepare


class MomentumPointInTimeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol = json.loads(study.PROTOCOL.read_bytes())
        cls.data = json.loads(study.INPUTS.read_bytes())

    def project(self, index=0, data=None):
        p = self.data["periods"][index]
        return prepare((data or self.data)["collections"], p["cutoff"], self.protocol["engine"])

    def test_original_reference_and_registered_population_unchanged(self):
        study.verify_inputs(self.protocol)
        self.assertEqual(self.protocol["registration"], "registered")
        self.assertEqual(len(self.data["periods"]), 6)
        self.assertEqual(len(self.data["collections"]["securities"]), 14)

    def test_original_five_case_receipt_replays_without_revision(self):
        sys.path.insert(0, str(study.ROOT/"platform/services/quant-engine/tests"))
        from reference_study import replay
        rows = replay("momentum-screener-2026-12-04")
        self.assertEqual(len(rows), 5)
        self.assertEqual(sum(len(r["checks"]) for r in rows), 24)

    def test_late_revision_reproduces_wrong_surprise_and_recovery(self):
        period = self.data["periods"][0]
        unguarded, _ = study.legacy_projection(self.data, period, self.protocol)
        legacy = study.momentum_screener(unguarded)
        guarded, audit = self.project()
        corrected = study.momentum_screener(guarded)
        before = next(r for r in legacy["securities"] if r["id"] == "A")
        after = next(r for r in corrected["securities"] if r["id"] == "A")
        self.assertEqual(before["earningsSurprise"]["value"], -95)
        self.assertEqual(before["surpriseSource"]["expectationSourceId"], "cons-A-late-revision")
        self.assertEqual(after["earningsSurprise"]["value"], 3)
        self.assertEqual(after["surpriseSource"]["expectationSourceId"], "cons-A-q1")
        self.assertNotIn("cons-A-late-revision", audit["includedRecordIds"])

    def test_revision_remains_invalid_after_it_becomes_available(self):
        config, audit = self.project(3)
        source = next(r for r in study.momentum_screener(config)["securities"] if r["id"] == "A")["surpriseSource"]
        self.assertEqual(source["expectationSourceId"], "cons-A-q1")
        self.assertIn({"recordId": "cons-A-late-revision", "reason": "not_available_strictly_before_announcement"}, audit["excluded"])

    def test_delayed_announcement_waits_for_actual_availability(self):
        for index, expected in ((0, None), (1, "earn-DELAY-q1"), (2, "earn-DELAY-q1"), (3, "earn-DELAY-q2")):
            config, _ = self.project(index)
            row = next(r for r in study.momentum_screener(config)["securities"] if r["id"] == "DELAY")
            self.assertEqual((row["surpriseSource"] or {}).get("earningsSourceId"), expected)

    def test_unavailable_publications_and_future_labels_cannot_change_signals(self):
        for index, p in enumerate(self.data["periods"]):
            config, _ = self.project(index)
            mutated, _ = self.project(index, study.canary_data(self.data, p["cutoff"]))
            self.assertEqual(study.signal_view(study.momentum_screener(config)), study.signal_view(study.momentum_screener(mutated)))

    def test_source_decisions_and_signal_eligibility_are_independently_frozen(self):
        for index, p in enumerate(self.data["periods"]):
            config, audit = self.project(index)
            s = study.momentum_screener(config)
            for method, key in (("priceOnly", "priceIds"), ("surpriseOnly", "surpriseIds"), ("combined", "combinedIds")):
                self.assertEqual(sorted(s["rankings"][method]), p["expected"][key])
            for rid, decision in p["expected"]["sourceIncluded"].items():
                self.assertEqual(rid in audit["includedRecordIds"], decision, (p["id"], rid))

    def test_split_and_skip_window_inclusive_boundary(self):
        config, _ = self.project(2)
        row = next(r for r in study.momentum_screener(config)["securities"] if r["id"] == "SPLIT")
        self.assertAlmostEqual(row["priceMomentum"]["value"], .16)
        self.assertEqual(row["priceWindow"]["endPriceDate"], "2026-08-22")
        self.assertTrue(any(r["date"] == "2026-08-23" and r["close"] == "777" for r in config["prices"] if r["securityId"] == "A"))

    def test_delisting_keeps_terminal_loss_before_removing_name(self):
        config, _ = self.project(3)
        self.assertIn("DELIST", study.momentum_screener(config)["rankings"]["priceOnly"])
        p4 = self.data["periods"][3]
        self.assertEqual(study.outcomes(p4)["DELIST"], study.F(-4, 5))
        config, _ = self.project(4)
        self.assertNotIn("DELIST", study.momentum_screener(config)["rankings"]["priceOnly"])

    def test_timestamps_required_and_chronology_fail_closed(self):
        for mutate in (
            lambda r: r.pop("availableAt"),
            lambda r: r.update(availableAt="2026-06-20"),
            lambda r: r.update(availableAt="2019-01-01T00:00:00Z"),
            lambda r: r.update(announcedAt="2026-06-21T10:00:00Z"),
        ):
            data = deepcopy(self.data)
            mutate(data["collections"]["earnings"][0])
            with self.assertRaises(ValueError):
                self.project(data=data)

    def test_duplicate_identity_and_payload_substitution_are_rejected(self):
        data = deepcopy(self.data)
        data["collections"]["earnings"].append(deepcopy(data["collections"]["earnings"][0]))
        with self.assertRaisesRegex(ValueError, "duplicate"):
            self.project(data=data)
        data = deepcopy(self.data)
        data["collections"]["expectations"][0]["payload"]["sourceId"] = "substituted"
        with self.assertRaisesRegex(ValueError, "identity differs"):
            self.project(data=data)

    def test_cutoff_exactly_inclusive_input_immutability_and_bound(self):
        data = deepcopy(self.data)
        r = data["collections"]["prices"][0]
        r["publishedAt"] = r["availableAt"] = self.data["periods"][0]["cutoff"]
        prior = deepcopy(data)
        _, audit = self.project(data=data)
        self.assertIn(r["recordId"], audit["includedRecordIds"])
        self.assertEqual(data, prior)
        data["collections"]["prices"] *= 300
        with self.assertRaisesRegex(ValueError, "bound"):
            self.project(data=data)

    def test_independent_oracle_ties_and_cost_turnover(self):
        pct = study.exact_percentiles({"A": study.F(2), "B": study.F(2), "C": study.F(1)})
        self.assertEqual(pct, {"A": study.F(3, 4), "B": study.F(3, 4), "C": study.F(0)})
        row, _ = study.paper_oracle(pct, {"A": study.F('.1'), "B": study.F('.2'), "C": study.F('-.1')}, 2, None, study.F('.002'))
        self.assertAlmostEqual(row["net"], .246)

    def test_failed_first_attempt_retained_with_original_wrong_source(self):
        report = json.loads((study.RESULTS/"final-attempt-1.json").read_bytes())
        self.assertEqual(report["arm"], "legacy-date-only")
        self.assertEqual(report["contract"]["states"]["computation"], "failed")
        self.assertEqual(report["contract"]["criterionOutcomes"]["forbidden-consensus-used"], "failed")
        self.assertEqual(report["artifacts"]["inputsSha256"], study.sha(study.INPUTS.read_bytes()))

    def test_guarded_attempt_identity_contract_and_adverse_outcomes(self):
        report = json.loads((study.RESULTS/"final-attempt-2.json").read_bytes())
        self.assertEqual(report["arm"], "availability-guarded")
        self.assertEqual(report["protocolSha256"], study.sha(study.PROTOCOL.read_bytes()))
        self.assertEqual(report["artifacts"]["inputsSha256"], study.sha(study.INPUTS.read_bytes()))
        self.assertEqual(report["artifacts"]["runnerSha256"], study.sha(Path(study.__file__).read_bytes()))
        self.assertEqual(report["artifacts"]["adapterSha256"], study.sha(Path(sys.modules[prepare.__module__].__file__).read_bytes()))
        self.assertEqual(report["contract"]["criteria"], self.protocol["criteria"])
        self.assertEqual(report["contract"]["states"]["computation"],
                         study.contract_status(report["contract"]["criteria"], report["contract"]["metrics"]))
        self.assertEqual(len(report["contract"]["criterionOutcomes"]), 15)
        for method in study.KEYS:
            rebound = report["partitions"]["holdout"]["paperDiagnostics"][method]["rebound"]
            self.assertEqual(len(rebound), 1)
            self.assertLess(rebound[0]["observedNetSpread"], 0)
            self.assertAlmostEqual(rebound[0]["loss"], -rebound[0]["observedNetSpread"])

    def test_replay_rejects_substitution_and_changed_oracle(self):
        a = {"rankings": [1., .2], "expected": "A"}
        b = deepcopy(a)
        b["rankings"][0] += 1e-12
        study.replay_compare(a, b, 1e-10)
        b["expected"] = "B"
        with self.assertRaisesRegex(ValueError, "Replay value"):
            study.replay_compare(a, b, 1e-10)


if __name__ == "__main__":
    unittest.main()
