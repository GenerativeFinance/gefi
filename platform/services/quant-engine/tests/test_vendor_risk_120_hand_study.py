"""The frozen hand study of vendor-risk-1.2.0, and what it keeps from version 1.1.0 (#122)."""
import copy
import json
import random
import unittest
from pathlib import Path

from gefi_quant.vendor_risk_coverage import assess_vendors_with_coverage
from gefi_quant.vendor_risk_120 import assess_vendors
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/vendor-risk-120-2026-12-28-inputs.json").read_text())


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
        self.assertEqual(len(execute(SPEC)), 20)

    def test_plain_names_give_the_answer_of_1_1_0(self):
        rng, names = random.Random(122), ["Alpha GmbH", "ALPHA Ltd.", "Beta", "beta co", "--"]
        for _ in range(100):
            data = request(rng)
            for row in data["vendors"]:
                row["legalName"] = rng.choice(names)
            old, new = assess_vendors_with_coverage(data), assess_vendors(data)
            changed = {key for key in old if old[key] != new[key]}
            self.assertEqual(changed, {"modelVersion", "rules"})
            self.assertEqual({key for key in old["rules"] if old["rules"][key] != new["rules"][key]}, {"identityMerge"})

    def test_equal_names_are_paired_whatever_signs_they_use(self):
        data = SPEC["cases"][0]["input"]
        for a, b in (("O'Brien", "O\u2019Brien"), ("A - B GmbH", "A \u2013 B GmbH"), ("Alpha", "\uff21lpha"), ("Caf\u00e9", "Cafe\u0301")):
            rows = [{**row, "legalName": name} for row, name in zip(data["vendors"], (a, b, "Other", "Another"))]
            with self.subTest(name=a):
                self.assertEqual([g["vendorIds"] for g in assess_vendors({**data, "vendors": rows})["mergeCandidates"]], [["alpha", "beta"]])


if __name__ == "__main__":
    unittest.main()
