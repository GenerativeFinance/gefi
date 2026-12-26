from copy import deepcopy
from hashlib import sha256
import json
import re
import unittest

from report_figures_view import PLAN, PLATFORM, STORED, build, encode, pinned, replay, study_cases


class ReportFiguresViewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = build()
        cls.plan = json.loads(PLAN.read_text())

    def outcome(self, case_id):
        return json.loads(next(case for case in self.report["cases"] if case["id"] == case_id)["outcome"]["json"])

    def facts(self, case_id):
        return {fact["id"]: fact for fact in self.outcome(case_id)["groundingPayload"]["facts"]}

    def test_the_stored_file_is_a_fresh_replay(self):
        self.assertEqual(STORED.read_text(), encode(self.report))

    def test_each_record_matches_its_digest(self):
        self.assertEqual(len(self.report["cases"]), 6)
        for case in self.report["cases"]:
            for part in ("input", "outcome"):
                self.assertEqual(case[part]["sha256"], sha256(case[part]["json"].encode()).hexdigest())
                json.loads(case[part]["json"], parse_float=self.fail)

    def test_a_digest_that_is_not_the_file_in_use_is_refused(self):
        for source in [*self.plan["producers"], self.plan["study"]["inputs"], self.plan["study"]["observed"]]:
            self.assertEqual(pinned(source), source)
            with self.assertRaisesRegex(ValueError, "Update sourceRevision and sha256"):
                pinned({**source, "sha256": "0" * 64})

    def test_every_imported_engine_file_is_pinned(self):
        root, seen, waiting = PLATFORM / "services/quant-engine/gefi_quant", set(), ["lp_report_facts"]
        while waiting:
            name = waiting.pop()
            if name not in seen:
                seen.add(name)
                waiting += re.findall(r"^from \.(\w+) import", (root / f"{name}.py").read_text(), re.M)
        self.assertEqual({f"services/quant-engine/gefi_quant/{name}.py" for name in seen}, {row["path"] for row in self.plan["producers"]})

    def test_a_different_outcome_or_input_is_refused(self):
        study = self.plan["study"]
        case, observed = (study_cases(study[part])["allocation-mismatch"] for part in ("inputs", "observed"))
        replay(case, observed)
        changed = deepcopy(observed)
        changed["observed"]["allocationResidualsMinor"]["distributed"] = "2"
        with self.assertRaisesRegex(ValueError, "no longer gives"):
            replay(case, changed)
        other = deepcopy(case)
        other["input"]["investors"][0]["distributedMinor"] = "12"
        with self.assertRaisesRegex(ValueError, "no longer gives"):
            replay(other, observed)

    def test_the_figures_by_hand(self):
        # Net: 110 paid in, 20 paid out, 80 held, in cents. 20/110 = 0.181818, 100/110 = 0.909091.
        fund = self.facts("reference-fund-scope")
        self.assertEqual([fund[f"{name}-fund-net-marks-v1"]["value"] for name in ("paid_in", "distributed", "residual_value", "dpi", "tvpi")],
                         ["1.1", "0.2", "0.8", "0.181818", "0.909091"])
        # The mark fell from 85 to 80 cents and the investor amounts were already on the new mark.
        corrected = self.facts("mark-correction")
        self.assertEqual((corrected["mark-correction-marks-v2"]["value"], corrected["reconciliation-residual-marks-v2"]["value"]), ("-0.05", "0"))
        # Investors were paid 13 + 8 = 21 cents against 20 for the fund.
        self.assertEqual(self.facts("allocation-mismatch")["reconciliation-residual-marks-v1"]["value"], "0.01")
        self.assertEqual(self.outcome("unknown-investor-scope"), {"errorCode": "INVESTOR_SCOPE_UNKNOWN", "field": "lp-z"})
        self.assertEqual(self.outcome("proof-required-blocked")["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
