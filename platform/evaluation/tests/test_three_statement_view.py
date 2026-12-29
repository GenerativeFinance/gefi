import json
import unittest
from hashlib import sha256

from three_statement_view import PLAN, STORED, build, encode, pinned


def outcome(report, case_id):
    return json.loads(next(case for case in report["cases"] if case["id"] == case_id)["outcome"]["json"])


class ThreeStatementViewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = build()

    def test_the_stored_file_is_a_fresh_replay(self):
        self.assertEqual(STORED.read_text(), encode(self.report))

    def test_each_record_matches_its_digest(self):
        for case in self.report["cases"]:
            for part in ("input", "outcome"):
                self.assertEqual(case[part]["sha256"], sha256(case[part]["json"].encode()).hexdigest())

    def test_a_digest_that_is_not_the_running_code_is_refused(self):
        producer = json.loads(PLAN.read_text())["producer"]
        self.assertEqual(pinned(producer)["sha256"], producer["sha256"])
        with self.assertRaisesRegex(ValueError, "Update sourceRevision and sha256"):
            pinned({**producer, "sha256": "0" * 64})

    def test_hand_worked_values(self):
        # Worked by hand in services/quant-engine/tests/test_three_statement.py.
        first, second = outcome(self.report, "worked-case")["result"]["periods"]
        self.assertEqual([first["income"][key] for key in ("depreciationMinor", "interestMinor", "taxMinor", "netIncomeMinor")], ["16000", "3500", "2625", "7875"])
        self.assertEqual([first["cashFlow"][key] for key in ("openingCashMinor", "operationsMinor", "investingMinor", "financingMinor", "closingCashMinor")],
                         ["8000", "21875", "-10000", "-10000", "9875"])
        self.assertEqual([row["balanceSheet"]["totalAssetsMinor"] for row in (first, second)], ["81875", "88500"])
        self.assertEqual(second["cashFlow"]["closingCashMinor"], "29500")

    def test_the_credit_line_and_the_refusals(self):
        first = outcome(self.report, "credit-line-needed")["result"]["periods"][0]
        self.assertEqual((first["balanceSheet"]["revolverMinor"], first["balanceSheet"]["cashMinor"], first["interestIterations"]), ("10520", "20000", 4))
        for case_id, code, field in (("credit-line-too-small", "REVOLVER_LIMIT_EXCEEDED", "Y1"), ("interest-never-settles", "INTEREST_LOOP_NOT_CONVERGED", "Y1"),
                                     ("money-does-not-match", "SOURCES_USES_BREAK", "sources")):
            self.assertEqual(outcome(self.report, case_id), {"status": "refused", "code": code, "field": field})


if __name__ == "__main__":
    unittest.main()
