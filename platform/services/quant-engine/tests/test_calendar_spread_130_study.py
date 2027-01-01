"""The frozen, hand-calculated study of calendar-spread-1.3.0 (#175). Made-up contracts only."""
import json
import unittest
from pathlib import Path

from gefi_quant import calendar_spread_120 as earlier, calendar_spread_130 as corrected
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/calendar-spread-130-2027-01-01-inputs.json").read_text())
EXACT = ("deltaPerUnitRelativeForward", "vegaPerVolPoint", "method")


class CalendarSpread130Study(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 24)

    def results(self):
        for case in SPEC["cases"]:
            if not any(check["path"] == "errorCode" for check in case["checks"]):
                yield case["id"], earlier.calendar_spread(case["input"]), corrected.calendar_spread(case["input"])

    def test_only_the_two_sensitivities_of_options_differ_from_the_earlier_version(self):
        compared = 0
        for name, before, now in self.results():
            with self.subTest(case=name):
                self.assertEqual((before.pop("modelVersion"), now.pop("modelVersion")), (earlier.VERSION, corrected.VERSION))
                if now.get("contractType") == "option":
                    compared += 1
                    for field in EXACT:
                        self.assertNotIn(None, (before["sensitivities"].pop(field), now["sensitivities"].pop(field)))
                self.assertEqual(before, now)
        self.assertEqual(compared, 8)

    def test_the_old_step_lost_a_quarter_of_the_vega_below_its_size(self):
        before, now = next((before, now) for name, before, now in self.results() if name == "a-volatility-below-the-old-step")
        self.assertAlmostEqual(before["sensitivities"]["vegaPerVolPoint"] / now["sensitivities"]["vegaPerVolPoint"], 0.75, places=6)

    def test_a_call_and_a_put_differ_by_the_forward(self):
        call = next(case["input"] for case in SPEC["cases"] if case["id"] == "option-calendar")
        put = {**call, **{leg: {**call[leg], "optionType": "put"} for leg in ("near", "far")}}
        one, other = (corrected.calendar_spread(data)["sensitivities"] for data in (call, put))
        # One call less one put is one discounted forward: here 100 x 100 - 100 x 100 over the two legs.
        self.assertAlmostEqual(one["deltaPerUnitRelativeForward"], other["deltaPerUnitRelativeForward"], places=9)
        self.assertEqual(one["vegaPerVolPoint"], other["vegaPerVolPoint"])


if __name__ == "__main__":
    unittest.main()
