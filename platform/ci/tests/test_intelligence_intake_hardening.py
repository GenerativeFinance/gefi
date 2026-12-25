"""Regressions found in the review of INT-01 to INT-03. Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_intake_hardening

Every value that looks like a credential is synthetic and assembled at run time.
"""
import dataclasses
import io
import json
import lzma
import struct
import subprocess
import sys
import tempfile
import time
import unittest
import zipfile
from pathlib import Path

CI = Path(__file__).resolve().parents[1]
INFRA = CI.parents[1] / "infrastructure/cloudflare/intelligence"
for entry in (CI, INFRA):
    sys.path.insert(0, str(entry))
import intel_identities as identities  # noqa: E402
import intel_infra as infra  # noqa: E402
import intel_limits as limits  # noqa: E402
from intelligence import assertions, canonical, collector, fingerprints  # noqa: E402
from intelligence import ingest_auth as ia, ingest_queue as iq, redaction as r  # noqa: E402

PW = "hunter2" + "correcthorse"
NOW = 1_797_688_800


def persisted(text, redactor=None):
    return r.redact_record({"log": text}, {"log": r.Rule("public")}, "persist", redactor)["record"]["log"]


class Redaction(unittest.TestCase):
    def test_credentials_in_less_common_shapes_are_removed_whole(self):
        for text in (f"redis://:{PW}@cache:6379/0", f"postgres://app:p@{PW}@db/x", f"postgres://app:{PW}@db/x",
                     f"Authorization: ApiKey {PW}", f"Authorization: {PW}", f"proxy-authorization={PW}",
                     f'Authorization: Digest username="a", nonce="n", response="{PW}"', f"authorization: 'Bearer {PW}'",
                     f'{{"authorization": "Custom x {PW}"}}', f'password="my {PW}"', f'{{"password": "a,{PW}"}}',
                     f"token='it\"s {PW}'", f'secret="quoted \\" {PW}"', "X" * 90 + f"_PASSWORD={PW}",
                     f"curl -u admin:{PW} https://h.invalid", f"curl --user 'admin:my {PW}'", f"mysql --password {PW}",
                     f'deploy --api-token "{PW}"', f"X-Auth: {PW}", f"Cookie: a=1; session={PW}",
                     f"< Set-Cookie: sid={PW}; Path=/", f'{{"cookie": "sid={PW}"}}', f"line\ncurl -u a:{PW}\nnext"):
            with self.subTest(text=text):
                self.assertNotIn(PW, persisted(text))

    def test_a_partly_redacted_credential_is_finished(self):
        token = "ghp_" + "a1B2" * 9
        clean = persisted(f"Authorization: {token} extra={PW}")
        self.assertEqual(clean, "Authorization: [REDACTED:authorization]")

    def test_redaction_is_idempotent_and_keeps_the_text_around_a_value(self):
        for text, expected in ((f"git clone https://u:{PW}@h.invalid/r.git ok", "git clone https://[REDACTED:url_userinfo]@h.invalid/r.git ok"),
                               (f'{{"api_key": "{PW}", "n": 1}}', '{"api_key": "[REDACTED:credential_assignment]", "n": 1}')):
            self.assertEqual(persisted(text), expected)
            self.assertEqual(persisted(expected), expected)

    def test_ordinary_command_lines_are_kept(self):
        for text in ("docker run --user 1000:1000 image", "git push -u origin main", "sort -u names.txt", "python -u main.py",
                     "npm install --token-file x", "docker login --password-stdin", "cookie: none", "--key --other-option",
                     "npm view -u https://registry.invalid/x"):
            with self.subTest(text=text):
                self.assertEqual(persisted(text), text)

    def test_time_does_not_grow_with_the_square_of_the_input(self):
        redactor = r.Redactor()
        for unit in ("a-", "a.", "token", "a://", "secret=", "authorization:", "x:y@", "sk-", "cookie:", "-u a:", "--a", "--key "):
            text = unit * (400_000 // len(unit))
            started = time.process_time()
            redactor.redact_text(text)
            with self.subTest(unit=unit):
                self.assertLess(time.process_time() - started, 20)  # quadratic time needs hours at this size

    def test_known_secrets_that_span_lines_or_path_components(self):
        literal = "first-line-value\nsecond-line-value"
        self.assertEqual(r.Redactor([literal]).redact_log(f"a\n{literal}\nb")[0], "a\n[REDACTED:known_secret]\nb")
        literal = "abcd/efgh1234/zz99"
        self.assertEqual(r.Redactor([literal]).redact_filename(f"logs/{literal}/x.json")[0], "logs/REDACTED-known_secret/x.json")

    def test_a_redacted_file_name_stays_inside_its_directory(self):
        for name, expected in (("../../etc/passwd.json", "_/_/etc/passwd.json"), ("/abs/x", "abs/x"), ("a//b", "a/b"),
                               ("./a", "_/a"), ("", "_"), ("/", "_")):
            self.assertEqual(r.Redactor().redact_filename(name)[0], expected)

    def test_a_failure_receipt_does_not_keep_a_credential(self):
        message = fingerprints.normalize_message(f"connect failed: postgres://app:{PW}@db/x")
        self.assertEqual(message, "connect failed: postgres://[REDACTED:url_userinfo]@db/x")


class Queue(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = str(Path(directory.name) / "queue.sqlite")
        self.config = iq.Config(max_attempts=3, handler_lease=60)
        self.queue = iq.Queue(self.path, self.config)
        self.addCleanup(self.queue.close)

    def worker(self, now):
        """One worker process whose handler dies on the payload `poison`, as an out-of-memory kill would."""
        code = f"""
import os, sys
sys.path.insert(0, {str(CI)!r})
from intelligence import ingest_queue as iq
def handler(project, payload):
    if payload == b"poison": os._exit(137)
    return [iq.Record("healthy", {{}})]
print(iq.Queue({self.path!r}, iq.Config(max_attempts=3, handler_lease=60)).process_one(handler, {now}))
"""
        return subprocess.run([sys.executable, "-c", code], capture_output=True, timeout=60).returncode

    def test_a_message_that_kills_its_workers_reaches_the_dead_letters_and_blocks_nothing(self):
        self.queue.enqueue("poison", "gefi", b"poison", NOW)
        self.queue.enqueue("healthy", "gefi", b"ok", NOW + 1)
        self.assertEqual([self.worker(NOW + 1) for _ in range(6)], [137, 0, 137, 137, 0, 0])
        self.assertEqual(self.queue.snapshot()["messages"], {"pending": 1, "done": 1, "dead": 0})
        self.assertEqual(self.queue.process_one(lambda *_: [], NOW + 61),
                         {"message_id": "poison", "outcome": "dead", "reason": "worker_lost", "attempts": 3})
        self.assertEqual([row[3] for row in self.queue.audit_log() if row[4] == "poison"],
                         ["enqueued", "worker_lost", "dead_lettered"])

    def test_a_lost_worker_uses_one_attempt_and_the_message_can_still_succeed(self):
        self.queue.enqueue("poison", "gefi", b"poison", NOW)
        self.assertEqual(self.worker(NOW), 137)
        self.assertEqual(self.queue.process_one(lambda *_: [iq.Record("k", {})], NOW + 60)["outcome"], "done")
        self.assertEqual(self.queue._db().execute("SELECT attempts FROM messages").fetchone(), (2,))
        self.assertEqual(self.queue._db().execute("SELECT COUNT(*) FROM handler_starts").fetchone(), (0,))

    def test_a_replayed_message_starts_with_a_full_budget(self):
        self.queue.enqueue("poison", "gefi", b"poison", NOW)
        for _ in range(3):
            self.worker(NOW)
        self.queue.process_one(lambda *_: [], NOW + 60)
        self.queue.replay_dead_letter("poison", "ops.alice", "fixed the handler", NOW + 61)
        self.assertEqual(self.queue.process_one(lambda *_: [iq.Record("k", {})], NOW + 61)["outcome"], "done")

    def test_output_without_a_utf8_form_is_dead_lettered(self):
        self.queue.enqueue("a", "gefi", b"x", NOW)
        self.assertEqual(self.queue.process_one(lambda *_: [iq.Record("k", {"v": "\ud800"})], NOW)["reason"], "handler_output_invalid")

    def test_a_credential_in_an_operator_reason_is_not_written_to_the_audit_log(self):
        self.queue.enqueue("a", "gefi", b"x", NOW)
        self.queue.process_one(lambda *_: None, NOW)
        with self.assertRaises(iq.QueueRefused) as caught:
            self.queue.replay_dead_letter("a", "ops.alice", "rotated ghp_" + "a1B2" * 9, NOW)
        self.assertEqual(caught.exception.reason, "reason_invalid")

    def test_many_processes_can_open_a_new_store_at_once(self):
        path = self.path + ".new"
        code = (f"import sys; sys.path.insert(0, {str(CI)!r})\nfrom intelligence import ingest_auth, ingest_queue\n"
                f"ingest_queue.Queue({path!r}); ingest_auth.NonceStore({path!r})")
        workers = [subprocess.Popen([sys.executable, "-c", code], stderr=subprocess.PIPE) for _ in range(12)]
        self.assertEqual([(w.communicate(timeout=60)[1], w.returncode) for w in workers], [(b"", 0)] * 12)


class Keys(unittest.TestCase):
    def test_key_bounds_have_exact_types(self):
        good = ia.Key("k1", b"k" * 32, "issuer", "gefi", "o/r", 0, 10)
        for change in ({"not_after": float("nan")}, {"not_after": 10.0}, {"not_before": "0"}, {"not_before": True},
                       {"revoked": None}, {"revoked": 0}, {"key_id": 5}, {"issuer": None}):
            with self.subTest(change=change), self.assertRaises(ia.IngestRefused) as caught:
                dataclasses.replace(good, **change)
            self.assertEqual(caught.exception.reason, "keyring_invalid")

    def test_an_unreachable_nonce_store_is_refused(self):
        with self.assertRaises(ia.IngestRefused) as caught:
            ia.NonceStore("/nonexistent-directory/nonces.sqlite")
        self.assertEqual(caught.exception.reason, "store_unavailable")


class Parsing(unittest.TestCase):
    def test_every_json_refusal_is_typed(self):
        for raw in (b"[" * 200_000, b'{"a":' * 50_000, b"9" * 5_000, b'{"a":1e999}', b"-1e999", b"\xff", b"{"):
            with self.subTest(raw=raw[:12]):
                with self.assertRaises(canonical.CanonicalError):
                    canonical.strict_loads(raw)
                if raw not in (b'{"a":1e999}', b"-1e999", b"\xff"):
                    with self.assertRaises(infra.InputError):
                        infra.loads_strict(raw.decode())

    def test_an_empty_expected_list_is_not_a_pass(self):
        document = {"assertions": [{"id": "ga1:" + "a" * 32, "outcome": "passed"}]}
        self.assertEqual(assertions.compare(document, [])["verdict"], "evidence_missing")


class Archives(unittest.TestCase):
    @staticmethod
    def archive(method=zipfile.ZIP_DEFLATED):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w", method) as out:
            out.writestr("evidence.json", json.dumps({"value": list(range(50))}))
        return bytearray(buffer.getvalue())

    def refused(self, data):
        with self.assertRaises(collector.Refused) as caught:
            collector.inspect_archive(bytes(data), collector.Policy("o/r"))
        self.assertEqual(caught.exception.reason, "archive_invalid")

    def test_corrupt_or_unsupported_members_have_a_stable_refusal(self):
        self.assertEqual(len(collector.inspect_archive(bytes(self.archive()), collector.Policy("o/r"))), 1)
        for position in range(45, 90):
            data = self.archive()
            data[position] ^= 0xFF
            try:
                collector.inspect_archive(bytes(data), collector.Policy("o/r"))
            except collector.Refused:
                pass  # any other exception fails the test
        self.refused(self.archive(zipfile.ZIP_LZMA))
        data = self.archive()
        struct.pack_into("<H", data, data.index(b"PK\x01\x02") + 6, 99)  # "version needed to extract" 9.9
        self.refused(data)
        self.assertTrue(lzma)


class Policies(unittest.TestCase):
    def setUp(self):
        self.fixtures = json.loads((INFRA / "shutdown-fixtures.v1.json").read_text())
        self.case = next(c for c in self.fixtures["cases"] if c["expect"]["decision"] == "run")

    def test_an_approval_dated_after_the_evaluation_halts(self):
        policy = json.loads(json.dumps(self.fixtures["limits"]))
        self.assertEqual(limits.decide(self.case["state"], policy)["decision"], "run")
        policy["budget"]["approval"]["date"] = "2999-01-01"
        self.assertEqual(limits.decide(self.case["state"], policy)["reasons"], ["budget_approval_from_future"])

    def test_an_access_application_needs_an_id(self):
        shipped = json.loads((INFRA / "identities.v1.json").read_text())
        isolation = json.loads((INFRA / "isolation.v1.json").read_text())
        self.assertEqual(identities.validate_identities(shipped, isolation), [])
        for bad in (None, [], {}, "", "Not An Id"):
            shipped["access"]["applications"][0]["id"] = bad
            self.assertEqual([found["path"] for found in identities.validate_identities(shipped, isolation)],
                             ["$.access.applications[0].id"])

    def test_wrong_types_are_findings_not_exceptions(self):
        shipped = json.loads((INFRA / "isolation.v1.json").read_text())
        contract = json.loads((INFRA / "limits.v1.json").read_text())
        inventory = infra.Inventory()
        for bad in ([], {}, None, 5, True, "x", [[]]):
            for part, key in (("resources", "type"), ("workers", "bindings")):
                spec = json.loads(json.dumps(shipped))
                if part == "workers":
                    spec["workers"][0]["bindings"][0]["type"] = bad
                else:
                    spec["resources"][0]["type"] = bad
                with self.subTest(part=part, bad=bad):
                    self.assertTrue(infra.validate_isolation(spec, inventory))
                    if part == "resources":
                        self.assertTrue(limits.validate_limits(contract, spec, {}))


if __name__ == "__main__":
    unittest.main()
