from copy import deepcopy
import unittest

import erp_connector_reference as c
from test_upload_quarantine_reference import BASE_PROFILE, BASE_RAW
from upload_quarantine_reference import normalize, read_csv

FILE = normalize(read_csv(BASE_RAW), BASE_PROFILE)
VALUES = [{k: r[k] for k in c.CONTRACT["fields"]} for r in FILE]


def record(value, revision=1):
    return {"id": value["entry_id"], "revision": revision, "deleted": False, "value": value}


def batch(sequence, records, final=False, **change):
    return {"connection": "erp-1", "schema": c.CONTRACT["version"], "sequence": sequence, "batch_id": f"b{sequence}", "final": final, "records": records, **change}


PAGES = [batch(1, [record(v) for v in VALUES[:2]]), batch(2, [record(v) for v in VALUES[2:]], True)]


class ConnectorTest(unittest.TestCase):
    def refused(self, code, call, *args):
        with self.assertRaisesRegex(c.ConnectorError, f"^{code}$"):
            call(*args)

    def synced(self, pages=PAGES):
        sync = c.Sync("erp-1")
        for page in pages:
            sync.apply(page)
        return sync

    def test_equals_the_file_and_round_trips(self):
        sync = self.synced()
        result = c.compare_with_file(sync, FILE)
        self.assertTrue(result["usable"])
        self.assertEqual(result["connector"], {"invoice:USD": (1, 125000), "receipt:USD": (2, 125000), "disbursement:USD": (1, 30010)})
        self.assertEqual(result["connector"], result["file"])
        raw = c.export_snapshot(sync)
        self.assertEqual(c.read_snapshot(raw, result["snapshot_sha256"]), VALUES)
        self.refused("snapshot_changed", c.read_snapshot, raw + b" ", result["snapshot_sha256"])

    def test_interruption_and_duplicate_batches(self):
        sync = c.Sync("erp-1")
        sync.apply(PAGES[0])
        self.assertEqual(c.compare_with_file(sync, FILE)["problems"], ["incomplete"])
        self.assertEqual(sync.apply(PAGES[0]), "duplicate")
        self.assertEqual(sync.apply(PAGES[1]), "applied")
        self.assertTrue(c.compare_with_file(sync, FILE)["usable"])
        self.refused("batch_conflict", sync.apply, {**PAGES[1], "records": []})

    def test_gap_stays_visible_until_filled(self):
        sync = c.Sync("erp-1")
        self.refused("gap", sync.apply, PAGES[1])
        self.assertEqual((sync.open_gaps(), sync.rows()), ([[1, 1]], []))
        self.assertEqual(c.compare_with_file(sync, FILE)["problems"], ["incomplete", "gap"])
        self.assertEqual([sync.apply(p) for p in PAGES], ["applied", "applied"])
        self.assertEqual((sync.open_gaps(), sync.gaps), ([], [[1, 1]]))

    def test_correction_deletion_and_stale_revision(self):
        corrected = {**VALUES[0], "minor": 130000}
        extra = {**VALUES[3], "entry_id": "E9"}
        sync = self.synced([PAGES[0], batch(2, [*PAGES[1]["records"], record(corrected, 2), record(extra)]),
                            batch(3, [record(VALUES[0]), {"id": "E9", "revision": 2, "deleted": True, "value": None}], True)])
        result = c.compare_with_file(sync, FILE)
        self.assertEqual((result["usable"], result["differences"]), (False, ["changed:E1"]))
        self.assertTrue(c.compare_with_file(sync, [{**FILE[0], "minor": 130000}, *FILE[1:]])["usable"])

    def test_refused_batch_changes_nothing(self):
        sync = c.Sync("erp-1")
        bad = batch(1, [record(VALUES[0]), record({**VALUES[0], "minor": 1})])
        self.refused("record_conflict", sync.apply, bad)
        self.assertEqual((sync.rows(), sync.watermark), ([], 0))
        for change in ({"minor": "125000"}, {"minor": -1}, {"minor": True}, {"note": "x"}, {"entry_id": "other"}):
            broken = deepcopy(record(VALUES[0]))
            broken["value"].update(change)
            self.refused("record_invalid", sync.apply, batch(1, [broken]))
        self.refused("schema_incompatible", sync.apply, batch(1, [], schema="receivables-connector-v2"))
        self.refused("batch_invalid", sync.apply, batch(1, [], connection="erp-2"))
        self.refused("batch_invalid", sync.apply, batch(1, [record(VALUES[0])] * 501))
        self.assertEqual(sync.apply(PAGES[0]), "applied")

    def test_removed_connection_stops_use(self):
        sync = self.synced()
        sync.disconnect()
        self.refused("connection_removed", sync.apply, PAGES[0])
        self.assertFalse(c.compare_with_file(sync, FILE)["usable"])

    def test_notifications(self):
        key = b"synthetic test key"
        message = c.sign_notification(key, notification_id="n1", reference="snapshot-1", expires_at=100)
        receiver = c.NotificationReceiver(key)
        self.assertEqual([receiver.receive(message, 1), receiver.receive(message, 2)], ["received", "duplicate"])
        self.refused("notification_expired", receiver.receive, message, 100)
        self.refused("signature_invalid", receiver.receive, {**message, "body": {**message["body"], "reference": "snapshot-2"}}, 1)
        self.refused("signature_invalid", c.NotificationReceiver(b"another").receive, message, 1)
        self.refused("notification_conflict", receiver.receive, c.sign_notification(key, notification_id="n1", reference="snapshot-2", expires_at=100), 1)

    def test_retry_is_bounded_and_visible(self):
        outcomes = iter([ConnectionError(), None])

        def send():
            outcome = next(outcomes)
            if outcome:
                raise outcome

        def fail():
            raise TimeoutError

        self.assertEqual(c.send_with_retry(send), {"delivered": True, "attempts": ["ConnectionError", "ok"]})
        self.assertEqual(c.send_with_retry(fail), {"delivered": False, "attempts": ["TimeoutError"] * 3})


if __name__ == "__main__":
    unittest.main()
