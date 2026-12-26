"""The worker client of the job API (#1522), against a scripted API. calculation-jobs.test.ts runs it against the real one."""
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[2] / "services/calculation-supervisor")]
import test_calculation_supervisor as base  # noqa: E402

runner = sys.modules["supervisor"] = base.runner  # One copy, so the client and the test engine raise the same exceptions.
import client  # noqa: E402

SLOW = [sys.executable, "-c", "import time; time.sleep(60)"]


def stamp(offset):
    return datetime.fromtimestamp(time.time() + offset, timezone.utc).isoformat().replace("+00:00", "Z")


class Script:
    """Answers like the API. `answers` replaces a command's answer: a value, or an exception to raise."""
    project = "alpha"

    def __init__(self, lease=60, **answers):
        entry = runner.ENTRIES["runway"]
        self.calls, self.published, self.answers = [], [], answers
        pins = {"entry": "runway", "modelVersion": entry["version"], "rounding": entry["rounding"], "tolerance": "0", "image": base.IMAGE,
                "architecture": "amd64", "sourceSha256": runner.source_digest(), "seedPath": None}
        self.work = {"attemptId": "job-1-a1", "input": base.RUNWAY.decode(), "leaseUntil": stamp(lease), "deadline": stamp(50), "measurements": dict.fromkeys(
            ("cpuSeconds", "peakMemoryBytes", "artifactBytes", "costMicros")), "spec": {"runId": "job-1", "inputBytes": len(base.RUNWAY), "cpuSlots": 1, "leaseSeconds": 0.3},
            "manifest": {"manifestId": "d" * 64, "body": {"scope": {}, "modelVersionId": "v1", "parameters": {"calculation": pins, "input": json.loads(base.RUNWAY)},
                         "ceilings": {"cpuSeconds": 30, "memoryBytes": 128 * base.MIB, "wallSeconds": 50, "artifactBytes": base.MIB}}}}

    def _answer(self, command, default):
        found = self.answers.get(command, default)
        if isinstance(found, Exception):
            raise found
        return found

    def job(self, job, command, tries=1, **fields):
        self.calls.append(command if command != "advance" else fields["stage"])
        return self._answer(self.calls[-1], {"assignment": self.work, "heartbeat": {"leaseUntil": stamp(60)}}.get(command, {}))

    def supervise(self, command, tries=3, **fields):
        self.calls.append(command)
        return self._answer(command, {"expired": {"attempts": []}, "recover": {"stage": "queued"}}.get(command, {}))

    def publish(self, job, fence, receipt, output):
        self.calls.append("publish")
        self._answer("publish", None)
        self.published.append((receipt, output))


class ClientTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def worker(self, api, engine=None):
        supervisor = runner.Supervisor(self.folder, "staging", base.PROFILE, engine=engine or base.Engine())
        self.addCleanup(supervisor.close)
        return client.Worker(supervisor, api, workspace_bytes=base.MIB)

    def run_one(self, api, engine=None):
        worker = self.worker(api, engine)
        return worker, worker.run({"spec": {"id": "job-1"}, "fence": 1})

    def test_the_stop_is_confirmed_before_anything_is_published(self):
        api = Script()
        worker, result = self.run_one(api)
        self.assertEqual((result["status"], result["reason"]), ("completed", None))
        self.assertEqual([call for call in api.calls if call != "heartbeat"],
                         ["assignment", "evaluating", "confirm_stop", "observe", "publishing", "publish", "completed"])
        [(receipt, output)] = api.published
        self.assertEqual(receipt["artifact"]["sha256"], worker.supervisor.record("alpha:job-1-a1")["output"]["sha256"])
        self.assertEqual(json.loads(output)["modelVersion"], "runway-1.0.0")

    def test_an_attempt_that_this_host_used_before_a_restore_is_refused_and_not_reported_as_done(self):
        worker, first = self.run_one(Script())
        self.assertEqual(first["status"], "completed")
        api = Script()
        worker.api = api
        self.assertEqual(worker.run({"spec": {"id": "job-1"}, "fence": 1}), {"jobId": "job-1", "attemptId": "job-1-a1", "status": "refused", "reason": "attempt_already_used"})
        self.assertEqual((api.published, api.calls[-2:]), ([], ["confirm_stop", "acknowledge_cancel"]))

    def test_a_refused_renewal_or_a_lost_connection_stops_the_calculation(self):
        for name, answer, lease in (("cancel", client.Refusal("cancellation_requested"), 60), ("lost", client.Unavailable("jobs"), 1)):
            with self.subTest(name):
                self.setUp()
                api, started = Script(lease, heartbeat=answer), time.monotonic()
                _, result = self.run_one(api, base.Engine(SLOW))
                self.assertEqual((result["status"], result["reason"]), ("failed", "cancelled"))
                self.assertLess(time.monotonic() - started, 10)
                self.assertEqual(api.published, [])
                self.assertEqual(api.calls[-2:], ["confirm_stop", "acknowledge_cancel"])

    def test_no_stop_is_claimed_while_the_container_may_still_run(self):
        engine, api = base.Engine(), Script()
        engine.removable = False
        worker, result = self.run_one(api, engine)
        self.assertEqual(result["status"], "stop_unconfirmed")
        self.assertNotIn("confirm_stop", api.calls)
        api.answers["expired"] = {"attempts": [{"jobId": "job-1", "attemptId": "job-1-a1", "claimedAt": stamp(0)}]}
        self.assertEqual(worker.recover_expired(), {"job-1": "stop_unconfirmed"})
        engine.removable = True
        # The next look at the queue tries again, without a restart.
        self.assertEqual((worker.recover_expired(), engine.containers), ({"job-1": "queued"}, type(engine.containers)()))

    def test_an_attempt_without_a_record_never_started_only_if_this_directory_is_older(self):
        api = Script()
        worker = self.worker(api)
        api.answers["expired"] = {"attempts": [{"jobId": "job-1", "attemptId": "job-1-a1", "claimedAt": stamp(0)}]}
        self.assertEqual(worker.recover_expired(), {"job-1": "stop_unconfirmed"})
        # So this directory claims nothing until every attempt it could claim is recognisably younger, on either clock.
        self.assertEqual((worker.run_pending(), "pending" in api.calls), ([], False))
        worker.since -= 2 * client.CLOCK_MARGIN
        self.assertEqual(worker.recover_expired(), {"job-1": "queued"})
        api.answers["expired"]["attempts"][0]["claimedAt"] = stamp(-client.CLOCK_MARGIN)
        self.assertEqual(worker.recover_expired(), {"job-1": "queued"})

    def test_a_refused_or_unanswered_publication_is_not_a_result(self):
        for answer in (client.Refusal("cancellation_requested"), client.Unavailable("jobs")):
            with self.subTest(str(answer)):
                self.setUp()
                api = Script(publish=answer)
                _, result = self.run_one(api)
                self.assertEqual((result["status"], result["reason"]), ("failed", "publication_failed"))
                self.assertNotIn("completed", api.calls)

    def test_an_assignment_that_differs_from_the_runner_starts_nothing(self):
        api = Script()
        api.work["manifest"]["body"]["parameters"]["calculation"]["tolerance"] = "1"
        engine = base.Engine()
        _, result = self.run_one(api, engine)
        self.assertEqual((result["status"], result["reason"], engine.calls), ("refused", "workload_pins", []))
        self.assertEqual(api.calls[-2:], ["confirm_stop", "acknowledge_cancel"])

    def serve(self, answer):
        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                self.rfile.read(int(self.headers["Content-Length"]))
                answer(self)

            def log_message(self, *_):
                pass
        server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return client.Api(f"http://127.0.0.1:{server.server_port}", "alpha", "w" * 64, "s" * 64)

    def test_a_broken_answer_counts_as_no_answer(self):
        def broken(status, length, body):
            def answer(request):
                request.send_response(status)
                request.send_header("Content-Length", str(length or len(body)))
                request.end_headers()
                request.wfile.write(body)
            return answer
        for answer in (broken(200, 100, b'{"lea'), broken(200, None, b"[" * 100_000 + b"]" * 100_000), broken(429, None, b"{}"),
                       lambda request: request.wfile.write(b"nonsense\r\n\r\n")):
            api = self.serve(answer)
            self.assertRaises(client.Unavailable, api.job, "one", "heartbeat", fence=1)
            stopped = threading.Event()
            with client.Lease(api, "one", 1, time.time() + 0.3, 0.1, lambda: stopped.set() or True):
                self.assertTrue(stopped.wait(5))

    def test_a_redirect_is_not_followed_and_only_idempotent_commands_are_repeated(self):
        seen = []

        def answer(request):
            seen.append(request.path)
            request.send_response(302 if "redirect" in request.path else 503)
            request.send_header("Location", "/stolen")
            request.end_headers()
        api = self.serve(answer)
        with self.assertRaises(client.Refusal) as refused:
            api.job("redirect", "heartbeat", fence=1)
        self.assertNotIn("w" * 64, str(refused.exception))
        self.assertEqual(seen, ["/internal/v1/jobs/alpha/redirect"])
        for work, times in ((lambda: api.job("one", "advance", fence=1, stage="completed"), 1), (lambda: api.publish("one", 1, {}, b"{}"), 3)):
            seen.clear()
            self.assertRaises(client.Unavailable, work)
            self.assertEqual(len(seen), times)


if __name__ == "__main__":
    unittest.main()
