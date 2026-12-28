"""The statements that D1 and SQLite must treat alike, and the receipt of the local D1 and R2 run (#1620, #1621)."""
import json
import re
import unittest

from intelligence.store import local_engine, migrate


class LocalEngine(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.probes = json.loads(local_engine.PROBES.read_text())
        cls.receipt = json.loads(local_engine.RECEIPT.read_text())

    def test_every_probe_has_its_written_result_on_sqlite(self):
        conn = migrate.connect()
        migrate.migrate(conn)
        self.assertEqual(local_engine.sqlite_run(conn, self.probes["seed"]), "ok")
        for probe in self.probes["probes"]:
            before = list(conn.iterdump())
            with self.subTest(probe["name"]):
                self.assertEqual(local_engine.sqlite_run(conn, probe["sql"]), probe["expect"])
                if probe["expect"] != "ok":
                    self.assertEqual(list(conn.iterdump()), before)

    def test_every_table_is_probed_against_replacement(self):
        conn = migrate.connect()
        migrate.migrate(conn)
        tables = {name for (name,) in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")}
        replaced = {re.match(r"INSERT OR REPLACE INTO (\w+)", probe["sql"][0])[1] for probe in self.probes["probes"]
                    if probe["sql"][0].startswith("INSERT OR REPLACE") and probe["expect"] == "duplicate"}
        self.assertEqual(replaced, tables - {migrate.LEDGER})

    def test_the_receipt_is_of_these_exact_inputs_and_passed(self):
        self.assertEqual(self.receipt["inputs_sha256"], local_engine.inputs_sha256(),
                         "the store changed: run ci/intelligence/store/local_engine.py --out and commit the new receipt")
        database = self.receipt["database"]
        self.assertEqual((self.receipt["passed"], database["differences"], database["statements"], database["as_expected_on_both"]),
                         (True, [], len(self.probes["probes"]) + 1, len(self.probes["probes"]) + 1))
        self.assertEqual((database["migrations"], database["schema_equal"], database["rows_equal"]), (len(migrate.load()), True, True))
        self.assertTrue(all(self.receipt["blobs"].values()))
        self.assertIn("not a provisioned D1 database", self.receipt["scope"])


if __name__ == "__main__":
    unittest.main()
