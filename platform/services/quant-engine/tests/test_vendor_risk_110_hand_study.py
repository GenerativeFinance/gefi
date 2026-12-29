"""The frozen hand study of vendor-risk-1.1.0, and two rules that hold for any list of vendors (#122)."""
import copy
import json
import random
import unittest
from fractions import Fraction
from pathlib import Path

from gefi_quant.vendor_risk_coverage import assess_vendors_with_coverage
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/vendor-risk-110-2026-12-28-inputs.json").read_text())


def exact(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def request(rng):
    """The first case with other scores, feeds and incidents."""
    data = copy.deepcopy(SPEC["cases"][0]["input"])
    for row in data["evidence"]:
        row["riskScore"] = f"0.{rng.randint(0, 99):02d}"
    data["evidence"] = rng.sample(data["evidence"], rng.randint(0, 3))
    data["incidentCoverage"] = rng.sample(data["incidentCoverage"], rng.randint(0, 2))
    data["incidents"] = [{"id": f"i{k}", "vendorId": rng.choice(["alpha", "beta", "gamma"]), "occurredOn": "2026-04-01", "reportedOn": "2026-04-02", "severity": rng.choice(["material", "minor"])} for k in range(rng.randint(0, 6))]
    return data


class VendorRiskHandStudy(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 18)

    def test_a_score_lies_between_its_bounds_and_is_the_sum_of_its_parts(self):
        rng, absent = random.Random(122), 0
        for _ in range(200):
            for row in assess_vendors_with_coverage(request(rng))["vendors"]:
                low, high = (exact(row["compositeBounds"][k]) for k in ("lower", "upper"))
                self.assertTrue(0 <= low <= high <= 1)
                if row["compositeScore"] is None:
                    absent += 1
                    continue
                score = exact(row["compositeScore"])
                self.assertTrue(low <= score <= high)
                self.assertEqual(score, sum(exact(part["contribution"]) for part in row["components"].values() if part["contribution"]))
        self.assertGreater(absent, 20)

    def test_one_more_known_incident_never_lowers_the_lower_bound(self):
        rng = random.Random(9)
        for _ in range(100):
            data = request(rng)
            more = {**data, "incidents": [*data["incidents"], {"id": "more", "vendorId": "alpha", "occurredOn": "2026-04-01", "reportedOn": "2026-04-02", "severity": "minor"}]}
            before, after = (exact(assess_vendors_with_coverage(x)["vendors"][0]["compositeBounds"]["lower"]) for x in (data, more))
            self.assertGreaterEqual(after, before)


if __name__ == "__main__":
    unittest.main()
