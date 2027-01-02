"""The frozen, hand-calculated study of calendar-spread-1.2.0 (#175). Made-up contracts only."""
import json
import unittest
from pathlib import Path

from gefi_quant import calendar_spread as first, calendar_spread_120 as corrected
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/calendar-spread-120-2027-01-01-inputs.json").read_text())
ADDED = ("priceFreshness", "warnings", "varianceOrder", "modelVersion", "configurationSha256", "input")


class CalendarSpread120Study(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 20)

    def test_no_amount_differs_from_the_first_version(self):
        for case in SPEC["cases"]:
            if any(check["path"] == "errorCode" for check in case["checks"]) or case["id"] == "proof-required-blocked":
                continue
            with self.subTest(case=case["id"]):
                plain = {key: value for key, value in case["input"].items() if key not in ("priceDates", "maxPriceAgeDays")}
                before, now = first.calendar_spread(plain), corrected.calendar_spread(case["input"])
                self.assertEqual({k: v for k, v in before.items() if k not in ADDED}, {k: v for k, v in now.items() if k not in ADDED})


if __name__ == "__main__":
    unittest.main()
