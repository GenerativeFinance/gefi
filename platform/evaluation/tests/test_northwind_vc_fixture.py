import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import northwind_vc_fixture as fixture  # noqa: E402
from gfm_experiments import canonical, sha256  # noqa: E402


class NorthwindFixtureTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.document = fixture.build()
        cls.committed = fixture.OUTPUT.read_bytes()

    def test_regeneration_reproduces_the_committed_file(self):
        self.assertEqual(fixture.render(self.document).encode(), self.committed)
        self.assertEqual(self.document["outputSha256"], sha256(canonical(self.document["results"])))
        self.assertEqual(self.document["generatedBy"]["inputsSha256"], sha256(fixture.INPUTS.read_bytes()))
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            self.assertEqual(fixture.main(["--check"]), 0)
        self.assertIn(self.document["outputSha256"], output.getvalue())

    def test_module_versions_are_pinned(self):
        versions = {row["model"]: row["version"] for row in self.document["generatedBy"]["modules"]}
        self.assertEqual(versions, {"GF-M32": "vc-valuation-1.0.0", "GF-M38": "runway-1.0.0"})
        self.assertEqual(self.document["generatedBy"]["reexecutionMismatches"], {"GF-M32": 0, "GF-M38": 0})

    def test_a_changed_producer_pin_refuses_generation(self):
        real = fixture.sha256
        with patch.object(fixture, "sha256", side_effect=lambda data: "0" * 64 if isinstance(data, bytes) and b"def vc_valuation" in data else real(data)):
            with self.assertRaisesRegex(ValueError, "GF-M32 producer pin changed"):
                fixture.build()

    def test_every_grid_cell_is_one_execution_without_a_stored_run(self):
        grid = self.document["results"]["valuation"]["grid"]
        self.assertEqual(len(grid["cells"]), len(grid["exitMultiplePpm"]) * len(grid["roundCounts"]))
        ids = [cell["executionId"] for cell in grid["cells"]]
        self.assertEqual(len(ids), len(set(ids)))
        for cell in grid["cells"]:
            self.assertIsNone(cell["storedRunId"])
            self.assertEqual(cell["runRecordLabel"], "Fictional record · not a stored run")
            self.assertEqual(cell["input"]["exitMultiplePpm"], cell["exitMultiplePpm"])
            self.assertEqual(len(cell["input"]["dilutionRounds"]), cell["roundCount"])
            self.assertEqual(cell["output"]["modelVersion"], "vc-valuation-1.0.0")
            self.assertEqual(cell["output"]["experimentStatus"], "not_run")
        self.assertEqual(sum(cell["baseCase"] for cell in grid["cells"]), 1)

    def test_the_four_specified_refusals_and_the_extra_states(self):
        cases = {case["id"]: case for case in self.document["results"]["valuation"]["cases"]}
        expected = {
            "full-future-dilution": ("undefined", "reason", "full_future_dilution"),
            "ownership-above-100": ("computed", "feasibility", "infeasible_ownership_above_one"),
            "dilution-after-exit": ("refused", "errorCode", "DILUTION_DATE_ORDER"),
            "fixed-multiple-with-day-count": ("refused", "errorCode", "TARGET_TERMS_REQUIRED"),
            "annual-target-part-year": ("refused", "errorCode", "WHOLE_365_DAY_YEARS_REQUIRED"),
            "zero-exit-equity": ("undefined", "reason", "no_exit_equity"),
            "too-many-rounds": ("refused", "errorCode", "DILUTION_LIMIT"),
        }
        self.assertEqual(set(cases), set(expected))
        for case_id, (state, field, value) in expected.items():
            self.assertEqual(cases[case_id]["state"], state, case_id)
            self.assertEqual(cases[case_id]["output"][field], value, case_id)
        self.assertTrue(cases["ownership-above-100"]["output"]["impliedPreMoneyMinor"].startswith("-"))

    def test_refusal_cases_keep_every_other_input(self):
        inputs = json.loads(fixture.INPUTS.read_bytes())
        base = inputs["valuation"]["base"]
        for case in self.document["results"]["valuation"]["cases"]:
            for key, value in base.items():
                if key not in case["replaced"]:
                    self.assertEqual(case["input"][key], value, (case["id"], key))

    def test_runway_comparison_and_cases(self):
        runway = self.document["results"]["runway"]
        comparison = runway["comparison"]
        inputs = json.loads(fixture.INPUTS.read_bytes())
        self.assertEqual(comparison["nextRoundDate"], inputs["valuation"]["base"]["dilutionRounds"][0]["date"])
        self.assertEqual(comparison["zeroCashCrossing"], runway["base"]["output"]["projection"]["zeroCashCrossing"])
        cases = {case["id"]: case for case in runway["cases"]}
        self.assertEqual(cases["future-dated-input"]["output"]["errorCode"], "FUTURE_OBSERVATION")
        self.assertEqual(cases["stale-input-blocked"]["output"]["errorCode"], "STALE_INPUT")
        self.assertEqual(cases["stale-input-warned"]["output"]["warnings"], ["stale_source_observation"])

    def test_a_known_zero_cash_date_wins_over_the_end_of_the_projection(self):
        never, march = {"status": "not_reached"}, {"status": "reached", "date": "2028-03-31"}
        for next_round, zero, expected in [
            ("2029-06-01", march, "zero_cash_before_next_round"),
            ("2028-07-01", march, "zero_cash_before_next_round"),
            ("2028-03-31", march, "reaches_next_round"),
            ("2028-01-01", march, "reaches_next_round"),
            ("2028-12-31", never, "reaches_next_round"),
            ("2029-01-01", never, "next_round_beyond_horizon"),
        ]:
            with self.subTest(next_round=next_round, zero=zero):
                self.assertEqual(fixture.next_round_outcome(next_round, "2029-01-01", zero), expected)

    def test_an_input_change_changes_the_digests(self):
        inputs = json.loads(fixture.INPUTS.read_bytes())
        inputs["valuation"]["base"]["investmentMinor"] = "500000001"
        with tempfile.TemporaryDirectory() as folder:
            changed = Path(folder) / "northwind-vc.inputs.json"
            changed.write_text(json.dumps(inputs, indent=2) + "\n", encoding="utf-8")
            with patch.object(fixture, "INPUTS", changed), patch.object(fixture, "_relative", lambda path: path.name):
                other = fixture.build()
        self.assertNotEqual(other["generatedBy"]["inputsSha256"], self.document["generatedBy"]["inputsSha256"])
        self.assertNotEqual(other["outputSha256"], self.document["outputSha256"])
        self.assertNotEqual(other["results"]["valuation"]["base"]["output"]["impliedPreMoneyMinor"],
                            self.document["results"]["valuation"]["base"]["output"]["impliedPreMoneyMinor"])

if __name__ == "__main__":
    unittest.main()
