"""One synthetic artifact through the whole intake path (#1614, #1616 to #1619). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_pipeline

collector -> quarantine -> strict JSONL -> signed envelope -> intake (redaction, nonce, queue) -> records. The transport,
artifact, key and private values are synthetic. Each hostile artifact must stop at the stage named here, and must
leave no nonce, message or record behind.
"""
import json
import shutil
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from intelligence import bounded_archive, collector, ingest_auth, ingest_queue, strict_jsonl  # noqa: E402
import test_intelligence_collector as source  # noqa: E402
import test_intelligence_intake as intake_fixtures  # noqa: E402

NOW = intake_fixtures.NOW
RECORD = {"schema": intake_fixtures.SCHEMA, "repository": source.REPO, "sha": source.HEAD, "run_id": source.RUN,
          "note": intake_fixtures.CANARY, "test": "ledger"}


def lines(*records):
    return b"".join(json.dumps(record).encode() + b"\n" for record in records)


class Pipeline(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="gefi-pipeline-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.quarantine = self.dir / "quarantine"
        self.quarantine.mkdir()
        self.path = self.dir / "intake.sqlite"
        self.intake = intake_fixtures.build(self.path)
        self.addCleanup(self.intake.close)
        self.ledger = collector.Ledger()

    def ingest(self, data, metadata=None, served=None, nonce="a" * 24):
        """The trusted caller. Returns `(collection document, [intake results])`."""
        results = []

        def deliver(verified):
            report = bounded_archive.extract_to_quarantine(verified, self.quarantine)
            try:
                parsed = strict_jsonl.read_extraction(report, intake_fixtures.REGISTRY)
                for number, name in enumerate(sorted(parsed)):
                    body = (Path(report["quarantine"]) / name).read_bytes()
                    self.assertEqual(ingest_auth.payload_digest(body), f"sha256:{parsed[name]['sha256']}")
                    envelope = intake_fixtures.envelope(body, f"{nonce[:-1]}{number}", revision=source.HEAD, run_id=source.RUN)
                    results.append(self.intake.accept(envelope, body, NOW, expected_revision=source.HEAD))
            finally:
                bounded_archive.remove_quarantine(report, self.quarantine)

        document = collector.collect(metadata or source.metadata(data), source.POLICY, source.EXPECTED,
                                     source.Fake(body=data if served is None else served), self.ledger, source.TOKEN, deliver)
        return document, results

    def stored(self):
        db = sqlite3.connect(self.path)
        try:
            return {table: db.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
                    for table in ("ingest_nonces", "messages", "records")}
        finally:
            db.close()

    def assert_untouched(self):
        self.assertEqual(self.stored(), {"ingest_nonces": 0, "messages": 0, "records": 0})
        self.assertEqual(list(self.quarantine.iterdir()), [], "quarantine must be empty afterwards")

    def test_a_clean_artifact_becomes_redacted_attributed_records(self):
        data = source.archive({"results.jsonl": lines(RECORD, {**RECORD, "test": "rounding"})})
        document, (result,) = self.ingest(data)
        self.assertEqual((document["status"], result["outcome"], result["records"]), ("collected", "enqueued", 2))
        done = self.intake.queue.process_one(
            lambda project, body: [ingest_queue.Record(r["test"], r) for r in map(json.loads, body.splitlines())], NOW)
        self.assertEqual(done["outcome"], "done")
        self.assertEqual(self.stored(), {"ingest_nonces": 1, "messages": 1, "records": 2})
        self.assertEqual(list(self.quarantine.iterdir()), [])
        written = b"".join(file.read_bytes() for file in self.dir.rglob("*") if file.is_file())
        self.assertNotIn(intake_fixtures.CANARY.encode(), written)
        self.assertNotIn(source.TOKEN.encode(), written)
        # The same artifact again is a duplicate at the first stage; nothing further runs.
        document, results = self.ingest(data, nonce="b" * 24)
        self.assertEqual((document["status"], results), ("duplicate", []))

    def test_the_collector_stops_these_before_anything_is_extracted(self):
        good = source.archive({"results.jsonl": lines(RECORD)})
        other = source.archive({"results.jsonl": lines({**RECORD, "test": "forged"})})
        bomb = source.archive({"results.jsonl": b" " * 5_000_000})
        run = {"id": source.RUN, "head_sha": source.OTHER}
        cases = [("swapped in transit", good, None, other, "quarantined", "digest_mismatch"),
                 ("another revision", good, source.metadata(good, workflow_run=run), None, "refused", "stale_revision"),
                 ("traversal", source.archive({"../results.jsonl": lines(RECORD)}), None, None, "refused", "entry_name_refused"),
                 ("symlink", source.archive({"results.jsonl": lines(RECORD)}, symlink="link.jsonl"), None, None,
                  "refused", "entry_symlink_refused"),
                 ("bomb", bomb, None, None, "refused", "entry_ratio_refused"),
                 ("script", source.archive({"run.sh": b"exit 0"}), None, None, "refused", "entry_type_refused"),
                 ("bad encoding", source.archive({"results.jsonl": b'{"a": "\xff"}\n'}), None, None, "refused", "entry_json_invalid"),
                 ("empty", source.archive({}), None, None, "refused", "evidence_empty")]
        for name, data, metadata, served, status, reason in cases:
            with self.subTest(name):
                document, results = self.ingest(data, metadata, served)
                self.assertEqual((document["status"], document["reason"], results), (status, reason, []))
                self.assert_untouched()

    def test_later_stages_stop_what_the_collector_cannot_judge(self):
        cases = [("unknown field", {**RECORD, "extra": 1}, "field_unknown"),
                 ("unknown schema", {**RECORD, "schema": "gefi.ci-intel.other.v1"}, "schema_unknown"),
                 ("another repository", {**RECORD, "repository": "GenerativeFinance/studio"}, "record_binding_mismatch"),
                 ("another commit", {**RECORD, "sha": source.OTHER}, "record_binding_mismatch")]
        for name, record, reason in cases:
            with self.subTest(name):
                data = source.archive({"results.jsonl": lines(record)})
                with self.assertRaises(Exception) as caught:
                    self.ingest(data)
                self.assertEqual(getattr(caught.exception, "reason", None), reason)
                self.assert_untouched()

    def test_a_failed_hand_off_can_be_collected_again(self):
        data = source.archive({"results.jsonl": lines(RECORD)})
        accept, self.intake.accept = self.intake.accept, None  # the store is down: calling None raises
        with self.assertRaises(TypeError):
            self.ingest(data)
        self.assert_untouched()
        self.intake.accept = accept
        document, (result,) = self.ingest(data)
        self.assertEqual((document["status"], result["outcome"]), ("collected", "enqueued"))


if __name__ == "__main__":
    unittest.main()
