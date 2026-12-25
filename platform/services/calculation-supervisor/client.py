"""Take calculation jobs from the API and run each in one isolated container (#1522).

    pending -> deliver -> assignment -> run (supervisor.py) -> confirm stop -> publish -> complete

This process is trusted and holds two credentials: the worker's, which claims, renews and publishes, and the supervisor's,
which only states that an execution has ended and hands expired attempts back. The container gets neither.

Every step may be lost or repeated. A command that is refused, or whose answer never comes, ends the attempt: the job's
lease runs out, `recover_expired` hands it back and the platform decides about another attempt.
"""
from __future__ import annotations

import argparse
import base64
from datetime import datetime, timezone
import hashlib
import http.client
import json
import os
from pathlib import Path
import threading
import time
import urllib.error
import urllib.request

import supervisor as runner

# Clocks of this host and the database may differ by this much before an attempt counts as older than this directory.
CLOCK_MARGIN = 60


class Refusal(Exception):
    """The API refused a command. The argument is its stable code."""


class Unavailable(Exception):
    """No usable answer came. The command may or may not have taken effect."""


def seconds(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):  # A redirect would carry the credential to another address.
        return None


class Api:
    def __init__(self, url, project, worker_token, supervisor_token, timeout=30):
        self.url, self.project, self.timeout = url.rstrip("/"), project, timeout
        self._tokens = {"worker": worker_token, "supervisor": supervisor_token}
        self._open = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect).open

    def _post(self, who, path, body, tries=1, timeout=None):
        request = urllib.request.Request(f"{self.url}/internal/v1/{path}", data=json.dumps(body).encode(), method="POST",
                                         headers={"Authorization": f"Bearer {self._tokens[who]}", "Content-Type": "application/json"})
        for left in reversed(range(tries)):
            try:
                try:
                    with self._open(request, timeout=timeout or self.timeout) as response:
                        return json.loads(response.read())
                except urllib.error.HTTPError as error:
                    with error:
                        text = error.read(4096)
                    if error.code < 500 and error.code not in (408, 429):  # Those two say "later", not "no".
                        try:
                            code = str(json.loads(text)["error"])
                        except (ValueError, KeyError, TypeError):
                            code = f"http_{error.code}"
                        raise Refusal(code) from None
            except (OSError, ValueError, RecursionError, http.client.HTTPException):
                pass  # Nothing came, or only part of an answer.
            if left:
                time.sleep(0.2)
        raise Unavailable(path.split("/")[0])

    def job(self, job, command, tries=1, timeout=None, **fields):
        return self._post("worker", f"jobs/{self.project}/{job}", {"command": command, **fields}, tries, timeout)

    def dispatch(self, command, **fields):
        return self._post("worker", f"job-dispatches/{self.project}", {"command": command, **fields})

    def supervise(self, command, tries=3, **fields):
        return self._post("supervisor", f"job-supervision/{self.project}", {"command": command, **fields}, tries)

    def publish(self, job, fence, receipt, output):
        # Safe to repeat: the store answers a repeated publication with the receipt it already holds.
        return self._post("worker", f"jobs/{self.project}/{job}/output",
                          {"fence": fence, "receipt": receipt, "content": base64.b64encode(output).decode()}, tries=3)


class Lease:
    """Renews the lease beside the calculation, and stops the calculation when the platform no longer wants it."""

    def __init__(self, api, job, fence, until, every, stop):
        self.api, self.job, self.fence, self.until, self.every, self.stop = api, job, fence, until, every, stop
        self._done = threading.Event()
        self._thread = threading.Thread(target=self._renew, daemon=True)

    def __enter__(self):
        self._thread.start()
        return self

    def __exit__(self, *_):
        self._done.set()
        self._thread.join()

    def _renew(self):
        while not self._done.wait(self.every):
            try:
                self.until = seconds(self.api.job(self.job, "heartbeat", timeout=max(1, self.every), fence=self.fence)["leaseUntil"])
            except Refusal:
                return self._stop()  # Canceled, replaced or no longer allowed. Asking again cannot help.
            except Exception:  # Whatever went wrong, this thread must live: it is what stops a calculation without a lease.
                if time.time() >= self.until - self.every:
                    return self._stop()

    def _stop(self):
        while not self._done.is_set() and not self.stop():  # The attempt may not have started yet.
            self._done.wait(0.05)


class Worker:
    """One project's jobs on one supervisor. `local` holds the two ceilings the platform does not set."""

    def __init__(self, supervisor, api, workspace_bytes=64 * 2**20, processes=16):
        self.supervisor, self.api = supervisor, api
        self.local = {"workspaceBytes": workspace_bytes, "processes": processes}
        # When this directory began to record attempts. An older attempt may belong to a lost directory.
        started = supervisor.directory / "since"
        if not started.exists():
            unfinished = started.with_suffix(".new")
            unfinished.write_text(repr(time.time()))
            unfinished.replace(started)
        self.since = float(started.read_text())

    def _name(self, attempt):
        return f"{self.api.project}:{attempt}"  # Attempt ids are unique only within their project.

    def start(self):
        """Call once per process, before the first job: stops what the previous process left behind."""
        return self.recover_expired()

    def recover_expired(self):
        """Hand back attempts whose lease ran out, each only once its execution is known to have ended."""
        self.supervisor.recover()  # Tries again to stop what an unresponsive engine left running.
        stages = {}
        for expired in self.api.supervise("expired")["attempts"]:
            record = self.supervisor.record(self._name(expired["attemptId"]))
            # Without a record it never started here, but only if this directory already existed when it was claimed.
            if record["reserved"] if record else seconds(expired["claimedAt"]) < self.since + CLOCK_MARGIN:
                stages[expired["jobId"]] = "stop_unconfirmed"
                continue
            try:
                self.api.supervise("confirm_stop", jobId=expired["jobId"], attemptId=expired["attemptId"])
                stages[expired["jobId"]] = self.api.supervise("recover", tries=1, jobId=expired["jobId"])["stage"]
            except (Refusal, Unavailable) as error:
                stages[expired["jobId"]] = str(error)
        return stages

    def run_pending(self):
        """Claim and run the waiting jobs one after another. Returns what became of each claimed job."""
        results = []
        if time.time() < self.since + 2 * CLOCK_MARGIN:
            return results  # An attempt claimed now could later look older than this directory, and never be handed back.
        for reference in self.api.dispatch("pending")["references"]:
            delivery = self.api.dispatch("deliver", reference=reference)
            if delivery["status"] == "claimed":
                results.append(self.run(delivery["job"]))
        return results

    def run(self, job):
        name, fence = job["spec"]["id"], job["fence"]
        try:
            work = self.api.job(name, "assignment", tries=3, fence=fence)
            self.api.job(name, "advance", fence=fence, stage="evaluating")
        except (Refusal, Unavailable) as error:
            return {"jobId": name, "status": "not_started", "reason": str(error)}
        attempt, body = work["attemptId"], work["manifest"]["body"]
        pins, data = body["parameters"]["calculation"], work["input"].encode()
        limits, profile, now = body["ceilings"], self.supervisor.profile, time.time()
        entry = runner.ENTRIES.get(pins["entry"], {"seedPath": None})
        spec = {
            "attemptId": self._name(attempt), "jobId": name, "environment": self.supervisor.environment,
            **{key: pins[key] for key in ("image", "architecture", "sourceSha256", "entry", "modelVersion", "rounding", "tolerance")},
            "inputSha256": hashlib.sha256(data).hexdigest(), "inputBytes": work["spec"]["inputBytes"], "seed": runner.seed_of(entry, body["parameters"]["input"]),
            "limits": {"cpus": work["spec"]["cpuSlots"], "cpuSeconds": int(limits["cpuSeconds"]), "memoryBytes": limits["memoryBytes"],
                       "wallSeconds": max(1, int(seconds(work["deadline"]) - now)), "outputBytes": limits["artifactBytes"], **self.local},
            "grantExpiresAt": min(seconds(work["deadline"]), now + profile["grantSeconds"]),
        }
        receipt = {"id": f"{attempt}-output", "scope": body["scope"], "runId": work["spec"]["runId"], "attemptId": attempt,
                   "manifestId": work["manifest"]["manifestId"], "modelVersionId": body["modelVersionId"]}

        def publish(record, output):  # Called at most once, after the engine confirmed that the container is gone.
            self.api.supervise("confirm_stop", jobId=name, attemptId=attempt)
            self.api.job(name, "observe", fence=fence, measurements=self._measured(work["measurements"], record))
            self.api.job(name, "advance", fence=fence, stage="publishing")
            created = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
            self.api.publish(name, fence, {**receipt, "createdAt": created, "artifact": {"id": f"{attempt}-output", "mediaType": "application/json",
                                           **record["output"]}}, output)
            self.api.job(name, "advance", fence=fence, stage="completed", receiptId=receipt["id"])

        with Lease(self.api, name, fence, seconds(work["leaseUntil"]), work["spec"]["leaseSeconds"] / 3, lambda: self.supervisor.cancel(spec["attemptId"])):
            try:
                record = self.supervisor.run(spec, data, publish)
            except runner.Refused as refused:
                record = self.supervisor.record(spec["attemptId"]) or {"status": "refused", "reserved": False}
                record = {**record, "status": "refused", "reason": str(refused)}  # Not the outcome of an earlier use of this attempt.
        if record["status"] != "completed" and not record["reserved"]:
            self._ended(name, attempt, fence)
        return {"jobId": name, "attemptId": attempt, "status": record["status"], "reason": record["reason"]}

    def _ended(self, name, attempt, fence):
        """The execution is over without a result. A canceled job is released now, any other when its lease runs out."""
        try:
            self.api.supervise("confirm_stop", jobId=name, attemptId=attempt)
            self.api.job(name, "acknowledge_cancel", fence=fence)
        except (Refusal, Unavailable):
            pass

    @staticmethod
    def _measured(before, record):
        """Totals over the job. A counter that could not be read stays unknown; it is never reported as zero."""
        spent, peak = record["usage"]["cpuSeconds"], record["usage"]["peakMemoryBytes"]
        return {"cpuSeconds": None if spent is None else (before["cpuSeconds"] or 0) + spent,
                "peakMemoryBytes": None if peak is None else max(before["peakMemoryBytes"] or 0, peak),
                "artifactBytes": max(before["artifactBytes"] or 0, record["output"]["bytes"]), "costMicros": None}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--url", required=True, help="private address of the API")
    parser.add_argument("--project", required=True)
    parser.add_argument("--state", required=True, type=Path, help="this supervisor's own directory; it must survive a restart")
    parser.add_argument("--environment", required=True, choices=runner.ENVIRONMENTS)
    parser.add_argument("--profile", required=True, type=Path, help="JSON file with the ceilings of this host")
    parser.add_argument("--every", type=float, default=5, help="seconds between two looks at the queue")
    parser.add_argument("--once", action="store_true", help="look once and exit")
    options = parser.parse_args()
    # Tokens come from the environment: an argument would show in the process list.
    api = Api(options.url, options.project, os.environ.pop("GEFI_WORKER_TOKEN"), os.environ.pop("GEFI_SUPERVISOR_TOKEN"))
    worker = Worker(runner.Supervisor(options.state, options.environment, json.loads(options.profile.read_text())), api)
    first = True
    while True:
        try:
            recovered = worker.start() if first else worker.recover_expired()
            first = False
            for line in ([{"recovered": recovered}] if recovered else []) + worker.run_pending():
                print(json.dumps(line, sort_keys=True), flush=True)
        except (Refusal, Unavailable) as error:
            print(json.dumps({"error": str(error)}), flush=True)
            if options.once:
                return 1
        if options.once:
            return 0
        time.sleep(options.every)


if __name__ == "__main__":
    raise SystemExit(main())
