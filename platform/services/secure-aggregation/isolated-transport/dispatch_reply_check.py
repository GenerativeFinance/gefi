"""Reply-boundary checks for the coordinator's grant caller (#419/#430).

A controlled loopback responder returns open_attempt replies the PostgreSQL route does not emit. Each malformed
reply must refuse before any byte is sent and record not_sent. This is kept outside tests/ because the public
configuration gate counts exactly the 15 tests there.

    python3 dispatch_reply_check.py
"""
import http.server
import json
import tempfile
import threading
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from role import Dispatch, DispatchRefused, canonical, sha

GRANT = "11111111-2222-4333-8444-555555555555"
RELEASE = "66666666-7777-4888-8999-aaaaaaaaaaaa"
DIGEST = "ab" * 32
FINGERPRINT = "cd" * 32
EPOCH = "ef" * 16


class Responder(http.server.BaseHTTPRequestHandler):
    reply = None
    calls = []

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        Responder.calls.append((self.path, body))
        status, payload = (Responder.reply(body) if body["command"] == "open_attempt"
                           else (201, {"outcome": body["outcome"]}))
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


class DispatchReplyBoundary(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Responder)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.tmp = tempfile.TemporaryDirectory()
        token = Path(cls.tmp.name) / "token"
        token.write_text("0" * 64)
        config = {"dispatch": {"apiUrl": f"http://127.0.0.1:{cls.server.server_port}", "tokenFile": str(token),
                               "ledgerReleaseId": RELEASE, "grants": {"recipient-1": GRANT}, "minLeaseMs": 1000}}
        expected = {"expectedArtifactDigest": DIGEST, "contextDigest": "01" * 32, "coordinatorFingerprint": "02" * 32,
                    "context": {"roundId": "round-1", "rosterDigest": "03" * 32, "policyDigest": "04" * 32}}
        cls.dispatch = Dispatch(config, expected)
        cls.binding_hash = sha(canonical(cls.dispatch.binding("recipient-1", FINGERPRINT)).encode())

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.tmp.cleanup()

    def valid(self, request):
        return {"grantId": GRANT, "attemptNumber": 1, "bindingHash": self.binding_hash, "artifactDigest": DIGEST,
                "recipientFingerprint": FINGERPRINT, "transportEpoch": EPOCH, "replay": False, "releaseState": "possible",
                "leaseUntil": (datetime.now(timezone.utc) + timedelta(seconds=10)).isoformat()}

    def open_with(self, change):
        Responder.calls = []
        Responder.reply = lambda request: (201, change(self.valid(request)))
        return self.dispatch.open("recipient-1", FINGERPRINT, EPOCH, DIGEST)

    def test_valid_reply_is_held(self):
        for state in ("possible", "disclosed"):
            attempt = self.open_with(lambda body: {**body, "releaseState": state})
            self.assertEqual((attempt["grantId"], attempt["attemptNumber"]), (GRANT, 1))
            self.assertEqual([body["command"] for _, body in Responder.calls], ["open_attempt"])

    def test_malformed_replies_refuse_before_send(self):
        naive = (datetime.now() + timedelta(seconds=10)).isoformat()
        cases = {
            "wrong_grant": ({"grantId": "99999999-2222-4333-8444-555555555555"}, "attempt_binding_unusable"),
            "attempt_zero": ({"attemptNumber": 0}, "attempt_binding_unusable"),
            "attempt_negative": ({"attemptNumber": -1}, "attempt_binding_unusable"),
            "attempt_above_limit": ({"attemptNumber": 6}, "attempt_binding_unusable"),
            "attempt_boolean": ({"attemptNumber": True}, "attempt_binding_unusable"),
            "release_reserved": ({"releaseState": "reserved"}, "attempt_binding_unusable"),
            "release_missing": ({"releaseState": None}, "attempt_binding_unusable"),
            "lease_naive": ({"leaseUntil": naive}, "lease_insufficient"),
            "lease_number": ({"leaseUntil": time.time() + 10}, "lease_insufficient"),
            "lease_short": ({"leaseUntil": (datetime.now(timezone.utc) + timedelta(milliseconds=200)).isoformat()},
                            "lease_insufficient"),
        }
        for name, (override, code) in cases.items():
            with self.subTest(name):
                with self.assertRaises(DispatchRefused) as refused:
                    self.open_with(lambda body: {**body, **override})
                self.assertEqual(refused.exception.code, code)
                recorded = [body for _, body in Responder.calls if body["command"] == "record_outcome"]
                self.assertEqual([(body["outcome"], body["detailCode"]) for body in recorded], [("not_sent", code)])


if __name__ == "__main__":
    unittest.main(verbosity=2)
