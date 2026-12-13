"""PR-tier checks of the GF-M60 (#172) input-contract audit over retained, versioned inputs."""
import copy
import json
import unittest

import gfm60_input_contract as g

REPORT = json.loads(g.OUTPUT.read_text())
DECLARATION = json.loads(g.DECLARATION.read_text())
EXAMPLE = json.loads(g.EXAMPLE.read_text())["input"]


class Contract(unittest.TestCase):
    def test_stored_report_reproduces(self):
        self.assertEqual(json.loads(json.dumps(g.audit(), sort_keys=True)), REPORT)

    def test_retained_inputs_cover_all_three_sources(self):
        sources = {r["source"] for r in REPORT["inputs"]}
        self.assertEqual(sources, {"owner_reference", "declaration_example", "gfm60_paper_stress_830"})
        self.assertEqual(sum(r["schemaValid"] for r in REPORT["inputs"]), 11)

    def test_owner_reference_verdicts_match_retained_observations(self):
        rows = {r["id"]: r for r in REPORT["inputs"] if r["source"] == "owner_reference"}
        self.assertTrue(all(r["matchesRetainedObservation"] for r in rows.values()))
        self.assertEqual(rows["unsupported_day_count_rejected"]["runtime"], {"status": "refused", "code": "DAY_COUNT"})
        self.assertFalse(rows["unsupported_day_count_rejected"]["schemaValid"])
        self.assertEqual(rows["proof_required_blocked"]["runtime"]["code"], "UNSUPPORTED_CAPABILITY")

    def test_supported_conventions_and_coverage_gap(self):
        self.assertEqual(REPORT["supported"]["dayCountFrequencyPairsExercised"], [["30/360", 2], ["ACT/ACT_ICMA", 2]])
        self.assertEqual(REPORT["unexercisedDeclaredConventions"], ["30/360/1", "30/360/4", "ACT/ACT_ICMA/1", "ACT/ACT_ICMA/4"])
        on_coupon = [r for r in REPORT["inputs"] if r["id"] == "par_on_coupon_date"][0]["conventions"]["legs"]
        self.assertTrue(any(leg["settlementOnCouponDate"] for leg in on_coupon.values()))

    def test_stub_and_calendar_metadata_is_refused_never_defaulted(self):
        u = REPORT["unavailable"]
        self.assertEqual(u["mutations"], 220)
        self.assertEqual(u["schemaRefused"], 220)
        self.assertTrue(u["inputsUnchanged"])
        self.assertFalse(u["outputReportsScheduleBasis"])
        self.assertFalse(u["declaredOutputMentionsStub"])
        self.assertTrue(all(r["runtime"]["status"] in ("refused", "blocked") for r in REPORT["refusals"]))

    def test_live_positive_and_refusal_paths(self):
        ok, out = g.runtime(EXAMPLE)
        self.assertEqual(ok["status"], "computed_provisional")
        self.assertIn("nextCoupon", out["legs"]["long"])
        bad = copy.deepcopy(EXAMPLE)
        bad["long"]["firstCouponDate"] = "2026-08-15"
        self.assertEqual(g.runtime(bad)[0], {"status": "refused", "code": "INPUT_FIELDS"})
        self.assertTrue(any(True for _ in g.validator(DECLARATION).iter_errors(bad)))

    def test_changed_declaration_is_refused(self):
        original = g.PINS["declaration"]
        try:
            g.PINS["declaration"] = "0" * 64
            with self.assertRaisesRegex(g.ContractError, "declaration_digest_mismatch"):
                g.audit()
        finally:
            g.PINS["declaration"] = original


if __name__ == "__main__":
    unittest.main()
