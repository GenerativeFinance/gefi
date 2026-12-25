"""Fixtures for historical backfill checkpoints (#1613). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_backfill

Hosted `python-ci-tests` discovers this file with the rest of `ci/tests`.
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intelligence import backfill as b  # noqa: E402

REPO = "GenerativeFinance/gefi"
INGESTER = "6958fd36cf509f1c4be50891d5cc5eedddbe4ccf"
OTHER = "49803a8932c1f57b92a8af2047cb36ede35c4fba"
BINDING = b.Binding(REPO, INGESTER, "gefi.ci-intel.collected-artifact.v2")


def descriptor(n, created=None, digest=None, **override):
    value = {"repository": REPO, "run_id": str(1000 + n), "run_attempt": 1, "sha": f"{n:040x}",
             "created_at": created or f"2026-12-{10 + n:02d}T00:00:00Z", "artifact_id": 500 + n,
             "artifact_digest": digest or "sha256:" + f"{n:064x}"}
    value.update(override)
    return value


ITEMS = [descriptor(n) for n in range(1, 6)]


class Recorder:
    """A processor that records calls; `outcomes` maps artifact id to a status, or to an exception to raise."""

    def __init__(self, outcomes=None):
        self.calls, self.outcomes = [], outcomes or {}

    def __call__(self, item):
        self.calls.append(item["artifact_id"])
        outcome = self.outcomes.get(item["artifact_id"], "collected")
        if isinstance(outcome, BaseException):
            raise outcome
        return outcome if not isinstance(outcome, str) else {"status": outcome, "reason": None if outcome == "collected" else "x"}


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = Path(self.dir.name) / "checkpoint.json"

    def tearDown(self):
        self.dir.cleanup()

    def stored(self):
        return json.loads(self.path.read_text())


class Ordering(Base):
    def test_processes_in_time_order_whatever_the_input_order(self):
        processor = Recorder()
        summary = b.run(self.path, BINDING, list(reversed(ITEMS)), processor)
        self.assertEqual(processor.calls, [501, 502, 503, 504, 505])
        self.assertEqual((summary["done"], summary["complete"]), (5, True))
        self.assertEqual(self.stored()["cursor"], ["2026-12-15T00:00:00Z", 1005, 1, 505])

    def test_tie_on_time_breaks_by_run_attempt_and_artifact(self):
        same = "2026-12-11T00:00:00Z"
        items = [descriptor(3, created=same), descriptor(2, created=same, run_attempt=2), descriptor(2, created=same)]
        items[2]["artifact_id"] = 900
        processor = Recorder()
        b.run(self.path, BINDING, items, processor)
        self.assertEqual(processor.calls, [900, 502, 503])

    def test_run_id_orders_as_a_number_not_as_text(self):
        same = "2026-12-11T00:00:00Z"
        items = [descriptor(1, created=same, run_id="10"), descriptor(2, created=same, run_id="9")]
        processor = Recorder()
        b.run(self.path, BINDING, items, processor)
        self.assertEqual(processor.calls, [502, 501])
        self.assertEqual(self.stored()["cursor"], [same, 10, 1, 501])


class Resume(Base):
    def test_crash_mid_run_resumes_without_reprocessing(self):
        crashing = Recorder({503: KeyboardInterrupt()})
        with self.assertRaises(KeyboardInterrupt):
            b.run(self.path, BINDING, ITEMS, crashing)
        self.assertEqual(sorted(self.stored()["done"]), ["1001/1/501", "1002/1/502"])
        resumed = Recorder()
        summary = b.run(self.path, BINDING, ITEMS, resumed)
        self.assertEqual(resumed.calls, [503, 504, 505])
        self.assertEqual((summary["duplicate"], summary["done"], summary["complete"]), (2, 3, True))

    def test_limit_leaves_remaining_and_is_not_complete(self):
        summary = b.run(self.path, BINDING, ITEMS, Recorder(), limit=2)
        self.assertEqual((summary["done"], summary["remaining"], summary["complete"]), (2, 3, False))
        summary = b.run(self.path, BINDING, ITEMS, Recorder())
        self.assertEqual((summary["done"], summary["duplicate"], summary["complete"]), (3, 2, True))
        self.assertEqual(self.stored()["runs"], 2)

    def test_late_item_behind_the_cursor_is_still_processed(self):
        b.run(self.path, BINDING, ITEMS[2:], Recorder())
        late = Recorder()
        b.run(self.path, BINDING, ITEMS, late)
        self.assertEqual(late.calls, [501, 502])


class Duplicates(Base):
    def test_same_item_twice_in_one_input_is_processed_once(self):
        processor = Recorder()
        summary = b.run(self.path, BINDING, ITEMS + [ITEMS[0]], processor)
        self.assertEqual(processor.calls.count(501), 1)
        self.assertEqual(summary["duplicate"], 1)

    def test_rerun_of_everything_processes_nothing(self):
        b.run(self.path, BINDING, ITEMS, Recorder())
        again = Recorder()
        summary = b.run(self.path, BINDING, ITEMS, again)
        self.assertEqual((again.calls, summary["duplicate"]), ([], 5))

    def test_same_key_other_digest_is_a_conflict_and_keeps_the_original(self):
        b.run(self.path, BINDING, ITEMS, Recorder())
        changed = descriptor(1, digest="sha256:" + "f" * 64)
        processor = Recorder()
        summary = b.run(self.path, BINDING, [changed], processor)
        self.assertEqual((processor.calls, summary["conflict"], summary["complete"]), ([], 1, False))
        stored = self.stored()
        self.assertEqual(stored["done"]["1001/1/501"]["artifact_digest"], ITEMS[0]["artifact_digest"])
        self.assertEqual(stored["conflicts"]["1001/1/501"], {"kept": ITEMS[0]["artifact_digest"], "seen": "sha256:" + "f" * 64,
                                                             "kept_sha": ITEMS[0]["sha"], "seen_sha": ITEMS[0]["sha"]})

    def test_same_digest_from_another_commit_is_a_conflict(self):
        b.run(self.path, BINDING, ITEMS, Recorder())
        summary = b.run(self.path, BINDING, [descriptor(1, sha="e" * 40)], Recorder())
        self.assertEqual((summary["conflict"], summary["duplicate"], summary["complete"]), (1, 0, False))
        self.assertEqual(self.stored()["done"]["1001/1/501"]["sha"], ITEMS[0]["sha"])

    def test_a_failed_item_listed_twice_uses_one_attempt_per_run(self):
        summary = b.run(self.path, BINDING, [ITEMS[0]] * 3, Recorder({501: "refused"}))
        self.assertEqual((summary["processed"], summary["dead_letter"]), (1, 0))
        self.assertEqual(self.stored()["failed"]["1001/1/501"]["attempts"], 1)

    def test_an_empty_listing_is_not_complete(self):
        self.assertFalse(b.run(self.path, BINDING, [], Recorder())["complete"])


class Failures(Base):
    def test_refused_quarantined_and_missing_outcomes_are_not_done(self):
        outcomes = {501: "refused", 502: "quarantined", 503: {}, 504: None}
        summary = b.run(self.path, BINDING, ITEMS, Recorder(outcomes))
        stored = self.stored()
        self.assertEqual(sorted(stored["done"]), ["1005/1/505"])
        self.assertEqual({k: v["reason"] for k, v in stored["failed"].items()},
                         {"1001/1/501": "outcome:refused:unspecified", "1002/1/502": "outcome:quarantined:unspecified",
                          "1003/1/503": "outcome_invalid", "1004/1/504": "outcome_invalid"})
        self.assertEqual((summary["failed"], summary["complete"]), (4, False))

    def test_processor_exception_is_recorded_and_retried(self):
        b.run(self.path, BINDING, ITEMS, Recorder({502: RuntimeError("boom")}))
        self.assertEqual(self.stored()["failed"]["1002/1/502"], {"artifact_digest": ITEMS[1]["artifact_digest"], "sha": ITEMS[1]["sha"], "attempts": 1,
                                                                 "reason": "process_error"})
        retry = Recorder()
        summary = b.run(self.path, BINDING, ITEMS, retry)
        self.assertEqual((retry.calls, summary["complete"]), ([502], True))
        self.assertEqual(self.stored()["failed"], {})

    def test_processor_diagnostics_are_allowlisted_before_checkpointing(self):
        supplied = "synthetic-private-diagnostic"
        outcomes = {501: {"status": "refused", "reason": supplied},
                    502: {"status": supplied, "reason": "digest_mismatch"},
                    503: {"status": "quarantined", "reason": "digest_mismatch"}}
        b.run(self.path, BINDING, ITEMS[:3], Recorder(outcomes))
        self.assertNotIn(supplied, self.path.read_text())
        self.assertEqual([item["reason"] for item in self.stored()["failed"].values()],
                         ["outcome:refused:unspecified", "outcome_invalid", "outcome:quarantined:digest_mismatch"])

    def test_failed_and_dead_lettered_digests_cannot_be_replaced(self):
        original = ITEMS[0]
        replacement = descriptor(1, digest="sha256:" + "e" * 64)
        for attempt in range(1, 4):
            b.run(self.path, BINDING, [original], Recorder({501: "refused"}))
            processor = Recorder()
            report = b.run(self.path, BINDING, [replacement], processor)
            self.assertEqual((report["conflict"], processor.calls), (1, []))
            state = "dead_letter" if attempt == 3 else "failed"
            row = self.stored()[state]["1001/1/501"]
            self.assertEqual((row["artifact_digest"], row["attempts"]), (original["artifact_digest"], attempt))

    def test_an_item_that_kills_the_process_is_dead_lettered_and_the_rest_continue(self):
        code = f"""
import os, sys
sys.path.insert(0, {str(Path(b.__file__).resolve().parents[1])!r})
from pathlib import Path
from intelligence import backfill as b
def process(item):
    if item["artifact_id"] == 501: os._exit(137)
    return {{"status": "collected"}}
b.run(Path({str(self.path)!r}), b.Binding({REPO!r}, {INGESTER!r}, {BINDING.process_contract!r}), {ITEMS!r}, process)
"""
        exits = [subprocess.run([sys.executable, "-c", code], timeout=60).returncode for _ in range(4)]
        self.assertEqual(exits, [137, 137, 137, 0])
        stored = self.stored()
        self.assertEqual((stored["dead_letter"]["1001/1/501"]["attempts"], stored["dead_letter"]["1001/1/501"]["reason"]),
                         (3, "process_lost"))
        self.assertEqual(len(stored["done"]), 4)

    def test_repeated_failure_moves_to_dead_letter(self):
        for _ in range(3):
            b.run(self.path, BINDING, ITEMS, Recorder({504: "refused"}))
        stored = self.stored()
        self.assertEqual(stored["dead_letter"]["1004/1/504"]["attempts"], 3)
        self.assertNotIn("1004/1/504", stored["failed"])
        after = Recorder()
        summary = b.run(self.path, BINDING, ITEMS, after)
        self.assertEqual((after.calls, summary["dead_letter"], summary["complete"]), ([], 1, False))


class Rejected(Base):
    def test_invalid_descriptors_are_rejected_not_processed(self):
        bad = [descriptor(9, repository="evil/repo"), descriptor(9, sha="abc"), descriptor(9, run_id=True),
               descriptor(9, run_attempt=0), descriptor(9, created_at="2026-12-19"), descriptor(9, created_at="2026-13-40T00:00:00Z"),
               descriptor(9, artifact_id=-1), descriptor(9, artifact_digest="md5:x"), "not an object"]
        processor = Recorder()
        summary = b.run(self.path, BINDING, bad + ITEMS[:1], processor)
        self.assertEqual(processor.calls, [501])
        self.assertEqual((summary["rejected"], summary["complete"]), (9, False))
        self.assertEqual(sorted(self.stored()["rejected"].values()),
                         sorted(["repository_mismatch", "sha_invalid", "run_id_invalid", "run_attempt_invalid",
                                 "created_at_invalid", "created_at_invalid", "artifact_id_invalid", "artifact_digest_invalid",
                                 "descriptor_not_object"]))

    def test_same_bad_descriptor_is_recorded_once(self):
        bad = descriptor(9, sha="abc")
        b.run(self.path, BINDING, [bad], Recorder())
        b.run(self.path, BINDING, [bad], Recorder())
        self.assertEqual(len(self.stored()["rejected"]), 1)


class Attribution(Base):
    def test_descriptor_fields_follow_the_1609_attribution(self):
        for field, value in (("run_id", 1001), ("run_id", "0"), ("run_id", "01001"), ("run_id", "1e3"), ("run_attempt", 1001),
                             ("run_attempt", "1"), ("sha", OTHER.upper()), ("head_sha", OTHER)):
            with self.subTest(field=field, value=value):
                item = descriptor(1, **{field: value})
                if field == "head_sha":
                    del item["sha"]
                self.assertIsNotNone(b.validate_descriptor(item, BINDING))
        self.assertIsNone(b.validate_descriptor(descriptor(1, run_attempt=1000), BINDING))

    def test_identifiers_do_not_accept_a_trailing_newline(self):
        item = descriptor(1)
        for field in ("run_id", "sha", "created_at", "artifact_digest"):
            with self.subTest(field=field):
                self.assertEqual(b.validate_descriptor(dict(item, **{field: item[field] + "\n"}), BINDING), f"{field}_invalid")
        for number in range(3):
            args = [REPO, INGESTER, BINDING.process_contract]
            args[number] += "\n"
            with self.subTest(binding=number), self.assertRaisesRegex(ValueError, "^binding_invalid$"):
                b.Binding(*args)

    def test_descriptor_agrees_with_the_manifest_attribution(self):
        from intelligence import manifest
        item = descriptor(1)
        attribution = {key: item[key] for key in ("repository", "sha", "run_id", "run_attempt")}
        self.assertIsNone(manifest.attribution_error({**attribution, "job": "python"}))
        self.assertIsNone(b.validate_descriptor(item, BINDING))

    def test_done_entry_records_sha(self):
        b.run(self.path, BINDING, ITEMS[:1], Recorder())
        entry = self.stored()["done"]["1001/1/501"]
        self.assertEqual(entry["sha"], ITEMS[0]["sha"])
        self.assertNotIn("head_sha", entry)


class Integrity(Base):
    def test_tampered_checkpoint_is_refused_before_processing(self):
        b.run(self.path, BINDING, ITEMS[:2], Recorder())
        stored = self.stored()
        del stored["done"]["1002/1/502"]
        self.path.write_text(json.dumps(stored))
        processor = Recorder()
        with self.assertRaises(b.CheckpointRefused) as caught:
            b.run(self.path, BINDING, ITEMS, processor)
        self.assertEqual((caught.exception.reason, processor.calls), ("checkpoint_tampered", []))

    def test_stale_ingester_revision_is_refused(self):
        b.run(self.path, BINDING, ITEMS[:1], Recorder())
        for binding, changed in ((b.Binding(REPO, OTHER, BINDING.process_contract), "ingester_revision"),
                                 (b.Binding("Other/repo", INGESTER, BINDING.process_contract), "repository"),
                                 (b.Binding(REPO, INGESTER, "gefi.ci-intel.collected-artifact.v1"), "process_contract")):
            with self.assertRaises(b.CheckpointRefused) as caught:
                b.run(self.path, binding, ITEMS, Recorder())
            self.assertEqual((caught.exception.reason, caught.exception.detail), ("checkpoint_binding_mismatch", changed))

    def test_malformed_checkpoints(self):
        for content, reason in ((b"{not json", "checkpoint_not_json"), (b'{"x": NaN}', "checkpoint_not_json"),
                                (b"[]", "checkpoint_shape_invalid"), (b'{"contract": "x"}', "checkpoint_shape_invalid")):
            self.path.write_bytes(content)
            with self.assertRaises(b.CheckpointRefused) as caught:
                b.load(self.path, BINDING)
            self.assertEqual(caught.exception.reason, reason)
        wrong = b.seal(dict(b.new_checkpoint(BINDING), contract="gefi.ci-intel.backfill-checkpoint.v1"))
        self.path.write_text(json.dumps(wrong))
        with self.assertRaises(b.CheckpointRefused) as caught:
            b.load(self.path, BINDING)
        self.assertEqual(caught.exception.reason, "checkpoint_contract_mismatch")

    def test_resealed_malformed_entries_have_a_stable_refusal(self):
        b.run(self.path, BINDING, ITEMS[:1], Recorder())
        original = self.stored()
        for name, value in (("done", {"1001/1/501": 7}), ("done", {"k": {"artifact_digest": "x"}}),
                            ("failed", {"k": {"artifact_digest": ITEMS[0]["artifact_digest"], "attempts": "1"}}),
                            ("cursor", 5), ("runs", True)):
            self.path.write_text(json.dumps(b.seal({**original, name: value})))
            with self.subTest(name=name, value=value), self.assertRaises(b.CheckpointRefused) as caught:
                b.run(self.path, BINDING, ITEMS, Recorder())
            self.assertEqual(caught.exception.reason, "checkpoint_shape_invalid")
        self.path.write_text(json.dumps({**original, "rejected": {"\ud800": "x"}}))
        with self.assertRaises(b.CheckpointRefused) as caught:
            b.run(self.path, BINDING, ITEMS, Recorder())
        self.assertEqual(caught.exception.reason, "checkpoint_not_json")

    def test_resealed_shape_change_is_still_refused(self):
        resealed = b.seal(dict(b.new_checkpoint(BINDING), done=[]))
        self.path.write_text(json.dumps(resealed))
        with self.assertRaises(b.CheckpointRefused) as caught:
            b.load(self.path, BINDING)
        self.assertEqual(caught.exception.reason, "checkpoint_shape_invalid")

    def test_failed_write_leaves_previous_checkpoint_intact(self):
        b.run(self.path, BINDING, ITEMS[:1], Recorder())
        before = self.path.read_bytes()
        with mock.patch.object(b.os, "replace", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                b.run(self.path, BINDING, ITEMS, Recorder())
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual([p.name for p in Path(self.dir.name).iterdir()], ["checkpoint.json"], "no temporary file left")
        b.load(self.path, BINDING)

    def test_saved_checkpoint_verifies(self):
        b.run(self.path, BINDING, ITEMS, Recorder())
        loaded = b.load(self.path, BINDING)
        self.assertEqual(len(loaded["done"]), 5)
        self.assertEqual(self.stored()["contract"], "gefi.ci-intel.backfill-checkpoint.v2")


class Arguments(unittest.TestCase):
    def test_binding_and_attempts_validation(self):
        for args in (("no-slash", INGESTER, "a.v1"), (REPO, "abc", "a.v1"), (REPO, INGESTER, "no-version")):
            with self.assertRaises(ValueError):
                b.Binding(*args)
        with self.assertRaises(ValueError):
            b.new_checkpoint(BINDING, max_attempts=0)


if __name__ == "__main__":
    unittest.main()
