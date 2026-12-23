"""Fixtures for the idempotent ingestion queue and dead-letter table (#1619). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_ingest_queue

Hosted `python-ci-tests` discovers this file with the rest of `ci/tests`.

Payloads are synthetic. Crash recovery is tested with a real child process that calls `os._exit` inside the commit
transaction, so nothing gets a chance to clean up.
"""
import json
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

CI = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CI))
from intelligence import ingest_queue as iq  # noqa: E402

NOW = 1_797_688_800
SHA = "6958fd36cf509f1c4be50891d5cc5eedddbe4ccf"


def payload(*tests, revision=SHA):
    return json.dumps({"revision": revision, "tests": list(tests)}, sort_keys=True).encode()


def handler(project, data):
    """Pure: one record per test, keyed by content (revision + test id), so redelivery cannot duplicate it."""
    body = json.loads(data)
    return [iq.Record(f"{body['revision']}:{test}", {"revision": body["revision"], "test": test, "project": project})
            for test in body["tests"]]


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="gefi-1619-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.path = str(self.dir / "queue.sqlite")
        self.queue = iq.Queue(self.path, iq.Config(max_attempts=3, backoff_base=30, backoff_cap=100))
        self.addCleanup(self.queue.close)

    def drain(self, queue=None, now=NOW, fn=handler):
        queue, outcomes = queue or self.queue, []
        while True:
            result = queue.process_one(fn, now)
            if result is None:
                return outcomes
            outcomes.append(result)

    def records(self):
        with sqlite3.connect(self.path) as db:
            return db.execute("SELECT project, record_key, message_id FROM records ORDER BY record_key").fetchall()


class Idempotency(Base):
    def test_duplicate_delivery_of_one_message_gives_one_record(self):
        self.assertEqual(self.queue.enqueue("delivery-1", "gefi", payload("t1"), NOW), "enqueued")
        self.assertEqual(self.queue.enqueue("delivery-1", "gefi", payload("t1"), NOW + 1), "duplicate")
        self.drain()
        self.assertEqual(self.queue.enqueue("delivery-1", "gefi", payload("t1"), NOW + 2), "duplicate")
        self.assertEqual(self.drain(), [])
        self.assertEqual(self.records(), [("gefi", f"{SHA}:t1", "delivery-1")])
        snap = self.queue.snapshot()
        self.assertEqual((snap["messages"], snap["checkpoints"]),
                         ({"pending": 0, "done": 1, "dead": 0}, {"gefi": {"committed": 1, "last_message_id": "delivery-1"}}))

    def test_same_evidence_under_two_message_ids_gives_one_logical_record(self):
        self.queue.enqueue("delivery-1", "gefi", payload("t1", "t2"), NOW)
        self.queue.enqueue("delivery-2", "gefi", payload("t2", "t1"), NOW)
        outcomes = self.drain()
        self.assertEqual([o["outcome"] for o in outcomes], ["done", "done"])
        self.assertEqual([r[1] for r in self.records()], [f"{SHA}:t1", f"{SHA}:t2"])
        self.assertEqual({r[2] for r in self.records()}, {"delivery-1"}, "the first commit owns the record")

    def test_same_id_with_different_payload_is_refused_not_overwritten(self):
        self.queue.enqueue("delivery-1", "gefi", payload("t1"), NOW)
        for project, data in [("gefi", payload("t2")), ("studio", payload("t1"))]:
            with self.subTest(project=project), self.assertRaises(iq.QueueRefused) as caught:
                self.queue.enqueue("delivery-1", project, data, NOW)
            self.assertEqual(caught.exception.reason, "idempotency_conflict")
        self.drain()
        self.assertEqual(self.records(), [("gefi", f"{SHA}:t1", "delivery-1")])

    def test_conflicting_record_content_is_dead_lettered(self):
        self.queue.enqueue("delivery-1", "gefi", payload("t1"), NOW)
        self.drain()

        def different(project, data):
            return [iq.Record(f"{SHA}:t1", {"changed": True})]
        self.queue.enqueue("delivery-2", "gefi", payload("t1", revision=SHA), NOW + 1)
        result = self.queue.process_one(different, NOW + 1)
        self.assertEqual((result["outcome"], result["reason"]), ("dead", "record_conflict"))
        self.assertEqual(self.records(), [("gefi", f"{SHA}:t1", "delivery-1")], "the first record is untouched")
        self.assertEqual(self.queue.snapshot()["checkpoints"]["gefi"]["committed"], 1)

    def test_projects_are_isolated(self):
        self.queue.enqueue("a", "gefi", payload("t1"), NOW)
        self.queue.enqueue("b", "studio", payload("t1"), NOW)
        self.drain()
        self.assertEqual([(r[0], r[1]) for r in self.records()], [("gefi", f"{SHA}:t1"), ("studio", f"{SHA}:t1")])
        self.assertEqual(sorted(self.queue.snapshot()["checkpoints"]), ["gefi", "studio"])

    def test_concurrent_workers_process_each_message_exactly_once(self):
        messages = 40
        for index in range(messages):
            self.queue.enqueue(f"delivery-{index:03d}", "gefi", payload(f"t{index}", f"shared{index % 5}"), NOW)
        outcomes, lock = [], threading.Lock()

        def worker():
            queue = iq.Queue(self.path, self.queue.config)
            try:
                for result in self.drain(queue):
                    with lock:
                        outcomes.append(result)
            finally:
                queue.close()

        threads = [threading.Thread(target=worker) for _ in range(8)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(120)
        done = [o for o in outcomes if o["outcome"] == "done"]
        self.assertEqual(len(done), messages)
        self.assertEqual(len({o["message_id"] for o in done}), messages)
        self.assertTrue(all(o["outcome"] in ("done", "lost_race") for o in outcomes))
        self.assertEqual(len(self.records()), messages + 5)
        self.assertEqual(self.queue.snapshot()["checkpoints"]["gefi"]["committed"], messages)


CRASH_SCRIPT = """
import os, sys, json
sys.path.insert(0, {ci!r})
from intelligence import ingest_queue as iq
point = {point!r}
def hook(name):
    if name == point:
        os._exit(17)
def handler(project, data):
    body = json.loads(data)
    return [iq.Record(body["revision"] + ":" + t, {{"test": t}}) for t in body["tests"]]
iq.Queue({path!r}, crash_hook=hook).process_one(handler, {now})
os._exit(0)
"""


class CrashRecovery(Base):
    def crash_at(self, point):
        script = CRASH_SCRIPT.format(ci=str(CI), point=point, path=self.path, now=NOW)
        return subprocess.run([sys.executable, "-I", "-c", script], timeout=120).returncode

    def test_crash_between_writes_leaves_no_partial_state_and_recovers(self):
        for point in ["after_records", "after_checkpoint"]:
            with self.subTest(point=point):
                self.setUp()
                self.queue.enqueue("delivery-1", "gefi", payload("t1", "t2"), NOW)
                self.assertEqual(self.crash_at(point), 17, "the child must die inside the transaction")
                restarted = iq.Queue(self.path, self.queue.config)
                self.addCleanup(restarted.close)
                snap = restarted.snapshot()
                self.assertEqual((snap["records"], snap["checkpoints"], snap["messages"]["pending"]), (0, {}, 1))
                self.assertEqual([o["outcome"] for o in self.drain(restarted)], ["done"])
                self.assertEqual([r[1] for r in self.records()], [f"{SHA}:t1", f"{SHA}:t2"])
                self.assertEqual(restarted.snapshot()["checkpoints"]["gefi"]["committed"], 1)

    def test_an_exception_inside_the_commit_transaction_rolls_everything_back(self):
        for point in ["after_records", "after_checkpoint"]:
            with self.subTest(point=point):
                self.setUp()

                def hook(name, point=point):
                    if name == point:
                        raise RuntimeError("simulated failure inside the transaction")
                failing = iq.Queue(self.path, self.queue.config, crash_hook=hook)
                self.addCleanup(failing.close)
                self.queue.enqueue("delivery-1", "gefi", payload("t1"), NOW)
                with self.assertRaises(RuntimeError):
                    failing.process_one(handler, NOW)
                snap = self.queue.snapshot()
                self.assertEqual((snap["records"], snap["checkpoints"], snap["messages"]["pending"]), (0, {}, 1))
                self.assertEqual([o["outcome"] for o in self.drain()], ["done"])
                self.assertEqual(len(self.records()), 1)

    def test_a_completed_run_is_not_affected_by_the_hook(self):
        self.queue.enqueue("delivery-1", "gefi", payload("t1"), NOW)
        self.assertEqual(self.crash_at("never"), 0)
        self.assertEqual(len(self.records()), 1)


class Retries(Base):
    def test_backoff_then_dead_letter_when_retries_are_exhausted(self):
        calls = []

        def flaky(project, data):
            calls.append(1)
            raise iq.Retryable("upstream_timeout")

        self.queue.enqueue("delivery-1", "gefi", payload("t1"), NOW)
        first = self.queue.process_one(flaky, NOW)
        self.assertEqual((first["outcome"], first["attempt"], first["next_attempt_at"]), ("retry_scheduled", 1, NOW + 30))
        self.assertIsNone(self.queue.process_one(flaky, NOW + 29), "not due before the backoff")
        second = self.queue.process_one(flaky, NOW + 30)
        self.assertEqual((second["attempt"], second["next_attempt_at"]), (2, NOW + 30 + 60))
        third = self.queue.process_one(flaky, NOW + 90)
        self.assertEqual((third["outcome"], third["reason"], third["attempts"]), ("dead", "retries_exhausted", 3))
        self.assertEqual(len(calls), 3)
        self.assertIsNone(self.queue.process_one(flaky, NOW + 10_000), "a dead message is never retried by itself")
        self.assertEqual([d["reason"] for d in self.queue.dead_letters()], ["retries_exhausted"])
        self.assertEqual(self.records(), [])

    def test_backoff_is_capped(self):
        config = iq.Config(max_attempts=10, backoff_base=30, backoff_cap=100)
        self.assertEqual([config.backoff(n) for n in range(1, 6)], [30, 60, 100, 100, 100])

    def test_unexpected_errors_are_bounded_retries(self):
        def broken(project, data):
            raise KeyError("boom")
        self.queue.enqueue("delivery-1", "gefi", payload("t1"), NOW)
        outcomes = [self.queue.process_one(broken, NOW + i * 1000)["outcome"] for i in range(3)]
        self.assertEqual(outcomes, ["retry_scheduled", "retry_scheduled", "dead"])
        audit = [row for row in self.queue.audit_log() if row[3] == "retry_scheduled"]
        self.assertTrue(audit[0][5].startswith("handler_error_keyerror attempt=1"))

    def test_poison_and_invalid_output_go_straight_to_the_dead_letter_table(self):
        def poison(project, data):
            raise iq.Poison("schema_unknown")
        cases = [("poison", poison, "poison"),
                 ("not-a-list", lambda p, d: {"x": 1}, "handler_output_invalid"),
                 ("bad-key", lambda p, d: [iq.Record("has space", {})], "handler_output_invalid"),
                 ("dup-key", lambda p, d: [iq.Record("k", {}), iq.Record("k", {})], "handler_output_invalid"),
                 ("nan", lambda p, d: [iq.Record("k", {"x": float("nan")})], "handler_output_invalid"),
                 ("not-json", lambda p, d: [iq.Record("k", {"x": object()})], "handler_output_invalid")]
        for message_id, fn, reason in cases:
            with self.subTest(case=message_id):
                self.queue.enqueue(message_id, "gefi", payload("t1"), NOW)
                result = self.queue.process_one(fn, NOW)
                self.assertEqual((result["outcome"], result["reason"], result["attempts"]), ("dead", reason, 1))
        self.assertEqual(self.records(), [])
        self.assertEqual(self.queue.snapshot()["messages"]["dead"], len(cases))


class OperatorReplay(Base):
    def kill(self, message_id="delivery-1"):
        self.queue.enqueue(message_id, "gefi", payload("t1"), NOW)
        self.queue.process_one(lambda p, d: (_ for _ in ()).throw(iq.Poison("bad_upstream")), NOW)

    def test_in_flight_outcomes_cannot_change_the_replayed_generation(self):
        def poison(project, data):
            raise iq.Poison("invalid_evidence")

        def retry(project, data):
            raise iq.Retryable("temporary_failure")

        competing = iq.Queue(self.path)
        self.addCleanup(competing.close)
        for name, finish in (("done", handler), ("retry", retry), ("poison", poison)):
            with self.subTest(name=name):
                self.queue.enqueue(name, "gefi", payload(name), NOW)

                def in_flight(project, data):
                    self.assertEqual(competing.process_one(poison, NOW)["outcome"], "dead")
                    competing.replay_dead_letter(name, "ops.alice", "Reviewed replay fixture", NOW)
                    return finish(project, data)

                before = len(self.records())
                self.assertEqual(self.queue.process_one(in_flight, NOW),
                                 {"message_id": name, "outcome": "lost_race"})
                self.assertEqual(len(self.records()), before)
                self.assertEqual(self.queue.snapshot()["messages"]["pending"], 1)
                self.assertEqual(self.queue.dead_letters(), [])
                self.assertEqual(self.queue.process_one(handler, NOW)["outcome"], "done")
                self.assertEqual(len(self.records()), before + 1)

    def test_replay_is_audited_and_reprocesses_once(self):
        self.kill()
        result = self.queue.replay_dead_letter("delivery-1", "ops.alice", "upstream schema fixed in #1609", NOW + 60)
        self.assertEqual(result["outcome"], "replayed")
        self.assertEqual(self.queue.dead_letters(), [])
        self.assertEqual([o["outcome"] for o in self.drain(now=NOW + 60)], ["done"])
        self.assertEqual(len(self.records()), 1)
        actions = [(row[2], row[3]) for row in self.queue.audit_log()]
        self.assertEqual(actions, [("system", "enqueued"), ("system", "dead_lettered"), ("ops.alice", "replayed"),
                                   ("system", "processed")])
        replay_row = [row for row in self.queue.audit_log() if row[3] == "replayed"][0]
        self.assertEqual(replay_row[5], "upstream schema fixed in #1609")
        with self.assertRaises(iq.QueueRefused) as caught:
            self.queue.replay_dead_letter("delivery-1", "ops.alice", "second replay attempt", NOW + 61)
        self.assertEqual(caught.exception.reason, "not_dead")

    def test_replay_needs_a_named_operator_and_a_reason(self):
        self.kill()
        for actor, reason, expected in [("", "a valid reason", "actor_invalid"), ("system", "a valid reason", "actor_invalid"),
                                        ("ops alice", "a valid reason", "actor_invalid"), ("ops.alice", "short", "reason_invalid"),
                                        ("ops.alice", "two\nlines here", "reason_invalid")]:
            with self.subTest(actor=actor, reason=reason), self.assertRaises(iq.QueueRefused) as caught:
                self.queue.replay_dead_letter("delivery-1", actor, reason, NOW)
            self.assertEqual(caught.exception.reason, expected)
        with self.assertRaises(iq.QueueRefused) as caught:
            self.queue.replay_dead_letter("missing", "ops.alice", "a valid reason", NOW)
        self.assertEqual(caught.exception.reason, "not_dead")

    def test_audit_log_is_append_only(self):
        self.kill()
        with sqlite3.connect(self.path) as db:
            for statement in ["UPDATE audit SET actor = 'someone'", "DELETE FROM audit"]:
                with self.subTest(statement=statement), self.assertRaises(sqlite3.DatabaseError):
                    db.execute(statement)
        self.assertEqual(len(self.queue.audit_log()), 2)


class Validation(Base):
    def test_enqueue_validation(self):
        cases = [("bad id!", "gefi", b"x", "message_id_invalid"), ("x" * 129, "gefi", b"x", "message_id_invalid"),
                 ("ok\n", "gefi", b"x", "message_id_invalid"), ("ok", "Gefi", b"x", "project_invalid"),
                 ("ok", "gefi", "text", "payload_invalid")]
        for message_id, project, data, reason in cases:
            with self.subTest(reason=reason, message_id=message_id), self.assertRaises(iq.QueueRefused) as caught:
                self.queue.enqueue(message_id, project, data, NOW)
            self.assertEqual(caught.exception.reason, reason)
        small = iq.Queue(str(self.dir / "small.sqlite"), iq.Config(max_payload_bytes=10))
        self.addCleanup(small.close)
        with self.assertRaises(iq.QueueRefused) as caught:
            small.enqueue("ok", "gefi", b"x" * 11, NOW)
        self.assertEqual(caught.exception.reason, "payload_too_large")
        for bad in [dict(max_attempts=0), dict(backoff_cap=10, backoff_base=30), dict(max_payload_bytes=True)]:
            with self.subTest(config=bad), self.assertRaises(iq.QueueRefused):
                iq.Config(**bad)

    def test_snapshot_has_no_content(self):
        self.queue.enqueue("delivery-1", "gefi", payload("SYNTHETIC-CANARY-q7"), NOW)
        self.drain()
        self.assertNotIn("SYNTHETIC-CANARY-q7", json.dumps(self.queue.snapshot()))


if __name__ == "__main__":
    unittest.main()
