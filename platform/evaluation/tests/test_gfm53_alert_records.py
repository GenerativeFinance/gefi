"""Mechanical identity and lifecycle controls, not a new scoring experiment."""
from copy import deepcopy
import json
import unittest

from gfm53_alert_records import build, digest, make_artifact, reference_events
from gefi_quant.breakout import breakout_signals


class BreakoutAlertRecordsTests(unittest.TestCase):
    def setUp(self):
        self.export = build()
        self.cases = {c["id"]: c for c in self.export["cases"]}

    def remake(self, row):
        a = row["artifact"]
        return make_artifact(row["input"], a["producerOutput"], a["evaluation"], a["context"],
                             a["policy"], a["calendar"], row["decisions"])

    def test_frozen_dated_levels_observations_and_resolution_times(self):
        up, down = self.cases["first"]["artifact"]["records"]
        self.assertEqual([b["date"] for b in up["priorBars"]], ["2027-02-01", "2027-02-02", "2027-02-03"])
        self.assertEqual((up["levelPrice"], up["observation"]["close"], up["stateObservedAt"]),
                         ("10.600000000000", "10.8", "2027-02-06"))
        self.assertEqual((up["disposition"], down["disposition"], down["levelPrice"], down["stateObservedAt"]),
                         ("accepted", "dismissed", "10.500000000000", "2027-02-09"))
        self.assertEqual(up["confirmationObservations"][-1]["date"], up["stateObservedAt"])

    def test_second_attempt_preserves_first_record_and_logical_occurrence(self):
        first = self.cases["first"]; before = json.dumps(first, sort_keys=True)
        second = self.cases["second"]
        a, b = first["artifact"], second["artifact"]
        self.assertEqual(a["producerOutput"], b["producerOutput"])
        self.assertEqual(a["configurationSha256"], b["configurationSha256"])
        self.assertEqual(a["records"][0]["occurrenceKey"], b["records"][0]["occurrenceKey"])
        self.assertNotEqual(a["records"][0]["recordId"], b["records"][0]["recordId"])
        self.assertEqual(b["evaluation"]["parentAttemptId"], a["evaluation"]["attemptId"])
        self.assertEqual(self.remake(first), a)
        self.assertEqual(json.dumps(first, sort_keys=True), before)

    def test_correction_changes_level_source_configuration_and_record_identity(self):
        a, b = (self.cases[k]["artifact"] for k in ("first", "corrected"))
        self.assertEqual(b["records"][0]["levelPrice"], "10.700000000000")
        for k in ("configurationSha256", "sourceSha256", "outputSha256"):
            self.assertNotEqual(a[k], b[k])
        self.assertEqual(a["records"][0]["occurrenceKey"], b["records"][0]["occurrenceKey"])
        self.assertNotEqual(a["records"][0]["recordId"], b["records"][0]["recordId"])
        self.assertIsNone(b["evaluation"]["parentAttemptId"])

    def test_expired_preserves_native_confirmation_but_cannot_be_accepted(self):
        row = deepcopy(self.cases["expired"])
        record = row["artifact"]["records"][0]
        self.assertEqual((record["signalState"], record["stateObservedAt"], record["expiresAt"], record["availability"]),
                         ("confirmed", "2027-02-06", "2027-02-08", "expired"))
        row["decisions"][0]["disposition"] = "accepted"
        with self.assertRaisesRegex(ValueError, "acceptance_unavailable"): self.remake(row)

    def test_gap_is_not_filled_or_counted_as_complete_confirmation(self):
        row = deepcopy(self.cases["gap"])
        self.assertEqual(row["artifact"]["records"][0]["missingSessions"], ["2027-02-05"])
        self.assertEqual(row["artifact"]["records"][0]["availability"], "data_gap")
        row["decisions"][0]["disposition"] = "accepted"
        with self.assertRaisesRegex(ValueError, "acceptance_unavailable"): self.remake(row)

    def test_pending_has_no_confirmation_time_or_premature_outcome(self):
        row = deepcopy(self.cases["pending"])
        record = row["artifact"]["records"][0]
        self.assertEqual(record["availability"], "pending")
        self.assertIsNone(record["stateObservedAt"])
        self.assertIsNone(row["artifact"]["producerOutput"]["events"][0]["outcome"])
        row["decisions"][0]["disposition"] = "accepted"
        with self.assertRaisesRegex(ValueError, "acceptance_unavailable"): self.remake(row)

    def test_failed_alert_cannot_be_accepted(self):
        row = deepcopy(self.cases["first"])
        row["decisions"][1]["disposition"] = "accepted"
        with self.assertRaisesRegex(ValueError, "acceptance_unavailable"): self.remake(row)

    def test_tampered_native_event_version_config_and_resolution_are_refused(self):
        for mutate in (lambda x: x.update(modelVersion="breakout-2.0.0"),
                       lambda x: x.update(configurationSha256="0" * 64),
                       lambda x: x["events"][0].update(stateObservedAt="2027-02-04"),
                       lambda x: x["events"][0].update(levelPrice="10.800000000000")):
            row = deepcopy(self.cases["first"]); mutate(row["artifact"]["producerOutput"])
            with self.assertRaisesRegex(ValueError, "producer_output_mismatch"): self.remake(row)

    def test_missing_provenance_calendar_policy_and_duplicate_decisions_refuse(self):
        for mutate in (lambda r: r["artifact"]["context"].pop("sourceVersion"),
                       lambda r: r["artifact"]["calendar"].reverse(),
                       lambda r: r["artifact"]["calendar"].__setitem__(slice(9, None), []),
                       lambda r: r["artifact"]["policy"].update(expiresAfterSessions=0),
                       lambda r: r["decisions"].__setitem__(1, deepcopy(r["decisions"][0]))):
            row = deepcopy(self.cases["first"]); mutate(row)
            with self.assertRaises(ValueError): self.remake(row)

    def test_exact_serialization_and_input_immutability(self):
        for row in self.export["cases"]:
            before = deepcopy(row)
            self.assertEqual(self.remake(row), json.loads(json.dumps(row["artifact"])))
            self.assertEqual(row, before)
            self.assertEqual(digest(row["input"]), row["artifact"]["configurationSha256"])


if __name__ == "__main__":
    unittest.main()
