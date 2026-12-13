from copy import deepcopy
from fractions import Fraction as F
import unittest

from gfm55_release_replay import (canonical, diagnose, evaluate, financial_row, load_registered, oracle, produce,
                                 project, rank_corr, rehash, sha, source_reference)


class MacroReleaseReplayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.spec, cls.data = load_registered()
        cls.first = cls.data["events"][0]

    def test_publication_and_receipt_cutoff_reconstruct_exact_first_event(self):
        config = project(self.data, self.first)
        ref = oracle(self.data, self.first)
        self.assertEqual([r["series"] for r in ref["sources"]], ["inflation", "employment"])
        self.assertEqual(ref["coverage"], F(1, 2))
        self.assertEqual(ref["positions"], {"usd": F(9, 40), "rates": F(-9, 40), "equity": F(3, 40), "gold": F(3, 80)})
        self.assertAlmostEqual(ref["informationCoefficient"], .8, delta=1e-12)
        out = produce(config)["events"][0]
        self.assertAlmostEqual(out["grossReturn"], .0073125, delta=1e-12)
        self.assertAlmostEqual(out["netReturn"], .00675, delta=1e-12)
        self.assertNotIn("output", [r["series"] for r in out["inputsUsed"]])

    def test_naive_date_only_call_reveals_same_day_future_release(self):
        safe = produce(project(self.data, self.first))["events"][0]
        naive = produce(project(self.data, self.first, naive=True))["events"][0]
        self.assertNotEqual(safe["positions"], naive["positions"])
        self.assertIn("output", [r["series"] for r in naive["inputsUsed"]])

    def test_revision_value_does_not_replace_first_release_surprise(self):
        event = self.data["events"][1]
        changed = deepcopy(self.data)
        revision = next(r for r in changed["releases"] if r["id"] == "inflation-2027-12-revision")
        revision["value"] = "999"
        rehash(revision)
        a, b = produce(project(self.data, event))["events"][0], produce(project(changed, event))["events"][0]
        self.assertEqual(a["positions"], b["positions"])
        source = next(r for r in source_reference(changed, event) if r["series"] == "inflation")
        self.assertEqual(source["first"]["value"], "3.1")
        self.assertEqual(source["latest"]["value"], "999")

    def test_late_receipt_and_revision_do_not_create_a_false_first_print(self):
        event = next(e for e in self.data["events"] if e["id"] == "2028-05-12")
        ref = source_reference(self.data, event)
        employment = next(r for r in ref if r["series"] == "employment")
        self.assertEqual(employment["period"], "2028-03")
        changed = deepcopy(self.data)
        first = next(r for r in changed["releases"] if r["id"] == "employment-2028-04-first")
        first["availableAt"] = "2028-06-01T12:00:00Z"
        rehash(first)
        later = next(e for e in changed["events"] if e["id"] == "2028-05-24")
        self.assertNotIn("2028-04", [r["period"] for r in source_reference(changed, later) if r["series"] == "employment"])

    def test_source_hash_tampering_late_consensus_and_lag_mismatch_are_refused(self):
        bad = deepcopy(self.data)
        bad["releases"][0]["value"] = "99"
        with self.assertRaisesRegex(ValueError, "digest"):
            project(bad, self.first)
        bad = deepcopy(self.data)
        consensus = bad["consensus"][0]
        consensus["availableAt"] = "2028-01-10T14:00:00Z"
        rehash(consensus)
        with self.assertRaisesRegex(ValueError, "before first release"):
            project(bad, self.first)
        event = deepcopy(self.first)
        event["tradeAt"] = "2028-01-13T12:00:00Z"
        with self.assertRaisesRegex(ValueError, "lag"):
            project(self.data, event)

    def test_intraday_vintage_ambiguity_is_not_silently_flattened(self):
        bad = deepcopy(self.data)
        revision = next(r for r in bad["releases"] if r["id"] == "inflation-2027-12-revision")
        revision.update(publishedAt="2028-01-10T16:00:00Z", availableAt="2028-01-10T16:00:10Z")
        rehash(revision)
        with self.assertRaisesRegex(ValueError, "intraday vintages"):
            project(bad, self.first)

    def test_baseline_gross_size_is_reported_and_constant_rank_is_unavailable(self):
        ref = oracle(self.data, self.first)
        self.assertEqual(sum(abs(v) for v in ref["simpleSurpriseNative"].values()), 3)
        self.assertEqual(sum(abs(v) for v in ref["simpleSurpriseMatched"].values()), 1)
        self.assertIsNone(rank_corr([F(1, 4)] * 4, [1, 2, 3, 4]))

    def test_sparse_event_ledger_charges_entry_and_terminal_once(self):
        event = {"forwardReturns": {"a": "0.1", "b": "-0.1"}}
        weights = {"a": F(1, 2), "b": F(-1, 2)}
        first = financial_row(weights, {}, event, F(1, 1000))
        last = financial_row(weights, weights, event, F(1, 1000), terminal=True)
        self.assertEqual(first["rebalanceTurnover"], 1)
        self.assertEqual(last["rebalanceTurnover"], 0)
        self.assertEqual(last["terminalTurnover"], 1)
        self.assertEqual(first["netReturn"] + last["netReturn"], F(198, 1000))

    def test_available_prefix_and_future_label_canaries_preserve_features(self):
        data = deepcopy(self.data)
        data["events"] = data["events"][:2]
        before = canonical(data)
        rows, checks, errors = evaluate(data)
        self.assertEqual(canonical(data), before)
        for key in ("availability-errors", "provenance-errors", "canary-errors", "timing-mutation-errors"):
            self.assertEqual(errors[key], 0, (key, [c for c in checks if not c["matches"]]))
        self.assertGreater(sum(len(r["naiveDateOnlyUnavailableSourceIds"]) for r in rows), 0)
        for row in rows:
            event = row["event"]
            self.assertEqual(sha(canonical(project(data, event))), row["requestSha256"])

    def test_zero_coverage_remains_explicit_without_future_filling(self):
        data = deepcopy(self.data)
        data["policy"]["maxStalenessDays"] = 0
        row = produce(project(data, self.first))["events"][0]
        self.assertEqual(row["coverage"], 0)
        self.assertEqual(row["inputsUsed"], [])
        self.assertTrue(all(v == 0 for v in row["positions"].values()))

    def test_retained_attempt_keeps_rank_tie_failure_and_frozen_source_identity(self):
        # Post-observation regression: preserve the negative result rather than
        # changing the registered tolerance, population or accepted producer.
        import json
        from pathlib import Path
        path = Path(__file__).resolve().parents[1] / "results/gfm55-release-replay/attempt-1.json"
        attempt = json.loads(path.read_bytes())
        self.assertEqual(attempt["status"], "failed")
        self.assertEqual(attempt["sourceRevision"], "44d3a7371ad999cbfd231fdca0746cf433418d3b")
        failures = [c for c in attempt["checks"] if not c["matches"]]
        self.assertEqual([c["path"] for c in failures], ["2028-07-12.informationCoefficient"])
        event = next(e for e in self.data["events"] if e["id"] == "2028-07-12")
        observed, ref = produce(project(self.data, event))["events"][0], oracle(self.data, event)
        self.assertEqual(ref["positions"]["rates"], ref["positions"]["equity"])
        self.assertNotEqual(observed["positions"]["rates"], observed["positions"]["equity"])
        self.assertAlmostEqual(observed["informationCoefficient"], .6, delta=1e-12)
        self.assertAlmostEqual(ref["informationCoefficient"], .7378647873726218, delta=1e-12)
        self.assertEqual(attempt["retainedReferenceAdmissionReplay"]["status"], "passed")
        diagnostic = json.loads((path.parent / "rank-diagnostic.json").read_bytes())
        self.assertEqual(diagnose(path), diagnostic)
        self.assertEqual(diagnostic["sourceAttemptSha256"], sha(path.read_bytes()))


if __name__ == "__main__":
    unittest.main()
