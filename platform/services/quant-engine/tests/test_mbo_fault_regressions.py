"""GF-M24 regressions for recorded faults that the existing MBO tests missed (#1236, #1243).

The faults are recorded in platform/ci/financial-faults/gfm24-mbo.json. Expected values are derived by hand below, never
taken from the producer.
"""
import copy
import json
from pathlib import Path
import unittest

from gefi_quant.mbo import mbo_dated_vesting

BASE = json.loads(Path(__file__).with_name("mbo-fixtures.json").read_text())["cases"][0]["input"]


def dated(schedule, extra_period=False):
    config = copy.deepcopy(BASE)
    del config["vestedPpm"]
    config["incentivePoolPpm"] = 100_000
    config["vestingSchedule"] = [{"vestDate": date, "awardPpm": ppm} for date, ppm in schedule]
    if extra_period:
        periods = config["transaction"]["debt"]["periods"]
        periods.append({**copy.deepcopy(periods[0]), "startDate": "2027-01-01", "endExclusive": "2028-01-01"})
    return config


class MBOFaultRegressions(unittest.TestCase):
    # Loan 200 at 10% for one year with operating cash 60: 20 interest, 40 swept, 160 owed at exit.
    # Equity proceeds 400 - 10 - 160 = 230, hurdle 100, pool 10%: the full incentive is 130 x 10% = 13.

    def test_an_award_dated_on_the_opening_date_is_vested(self):
        result = mbo_dated_vesting(dated([("2026-01-01", 1_000_000)]))
        self.assertEqual(result["vestedPpm"], 1_000_000)
        self.assertEqual(result["stakeholderPayouts"]["managementIncentive"], "13")

    def test_vesting_stops_at_the_modelled_exit_not_the_last_debt_period(self):
        # Exit is after period 1 (2027-01-01) although the debt schedule runs to 2028. The June 2027 award is not earned.
        # Incentive 13 x 60% = 7.8. Common 222.2: sponsor 80% = 177.76, management 20% = 44.44.
        # Floors 177 + 44 + 7 = 228; the two spare units go to remainders 0.80 (incentive) and 0.76 (sponsor).
        result = mbo_dated_vesting(dated([("2026-06-01", 600_000), ("2027-06-01", 400_000)], extra_period=True))
        self.assertEqual(result["vestingAsOfDate"], "2027-01-01")
        self.assertEqual(result["vestedPpm"], 600_000)
        self.assertEqual(result["stakeholderPayouts"],
                         {"sponsor": "178", "managementCommon": "44", "managementIncentive": "8"})


if __name__ == "__main__":
    unittest.main()
