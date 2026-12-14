"""Collected point-in-time intake checks for the frozen synthetic GF-M05 pack."""

from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

EVALUATION = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(EVALUATION))
from gfm05_source_vintage import evaluate, load_pack, probe, validate_partitions  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402


class CommoditySourceVintageTests(unittest.TestCase):
    def test_all_registered_probes_and_retained_observations_reproduce(self):
        report = evaluate()
        archive = json.loads((EVALUATION / "results/gfm05-source-vintage/attempt-1.json").read_bytes())
        self.assertEqual({k: v for k, v in report.items() if k != "environment"},
                         {k: v for k, v in archive.items() if k != "environment"})
        self.assertEqual((report["status"], report["matched"], report["scored"]), ("passed", 7, 7))
        self.assertEqual((report["empiricalFlowVolumeMAE"], report["priceImpactError"]), ("not_measured", "not_measured"))
        denied = report["cases"][-1]
        self.assertEqual((denied["observed"], denied["producer"]), ({"status": "use_denied"}, None))

    def test_expired_permission_refuses_a_source_and_its_later_correction(self):
        _, _, fixture = load_pack()
        late = fixture["checks"][4]
        customs = next(source for source in fixture["sources"] if source["sourceId"] == "synthetic-customs")
        customs["expiresAt"] = late["asOf"]
        result = probe(fixture, late)
        for key in ("south-customs", "south-customs-revision"):
            self.assertEqual(result["withheld"][key], "source_use_denied")
        self.assertEqual(result["observed"]["observedBarrels"], "940")

    def test_uncertain_revision_ancestry_and_future_roster_are_withheld(self):
        _, _, fixture = load_pack()
        late = fixture["checks"][4]
        original = next(row for row in fixture["vintages"] if row["observation"]["recordId"] == "south-customs")
        original["availableAt"] = None
        roster = next(row for row in fixture["coverageRosters"] if row["corridorId"] == "south")
        roster["publishedAt"] = "2024-03-19T12:00:01Z"
        result = probe(fixture, late)
        self.assertEqual(result["withheld"]["south-customs"], "availability_unknown")
        self.assertEqual(result["withheld"]["south-customs-revision"], "revision_parent_unavailable")
        self.assertEqual(result["observed"]["coverageFlag"], "coverage_unavailable")
        self.assertIsNone(result["observed"]["estimateBarrels"])

    def test_policy_and_roster_controls_do_not_infer_conversion_or_receiver_time(self):
        _, _, fixture = load_pack()
        bad_unit = deepcopy(fixture)
        bad_unit["canonicalUnits"]["oil"] = "tonnes"
        with self.assertRaisesRegex(NumericalError, "CROSS_DIMENSION_CONVERSION_UNDECLARED"):
            probe(bad_unit, bad_unit["checks"][0])

        overlapping = deepcopy(fixture)
        overlapping["coverageRosters"][1]["segments"][3]["start"] = "2024-03-16T06:30:00Z"
        with self.assertRaisesRegex(ValueError, "invalid expected receiver segment"):
            probe(overlapping, overlapping["checks"][4])

        fixture["partitions"]["candidate_holdout"]["dischargePort"] = fixture["partitions"]["calibration"]["dischargePort"]
        with self.assertRaisesRegex(ValueError, "different discharge port"):
            validate_partitions(fixture["partitions"])
