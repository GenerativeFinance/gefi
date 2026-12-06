import csv
from io import StringIO
import unittest

from gfm04_ecb_vintages import COLUMNS, SERIES_PREFIX, TENORS, inspect_history


def curve(day, valid_from, tenors=TENORS):
    return [{
        "KEY": SERIES_PREFIX + tenor,
        "TIME_PERIOD": day,
        "OBS_VALUE": "-0.25000",
        "UNIT": "PCPA",
        "UNIT_MULT": "0",
        "ACTION": "Replace",
        "VALID_FROM": valid_from,
        "VALID_TO": "",
    } for tenor in tenors]


def inspect(rows):
    output = StringIO()
    writer = csv.DictWriter(output, fieldnames=sorted(COLUMNS))
    writer.writeheader()
    writer.writerows(rows)
    return inspect_history(output.getvalue().encode(), "2020-03", "2020-03")


class EcbVintageQualificationTest(unittest.TestCase):
    def test_late_tenor_never_enters_the_earlier_cutoff(self):
        rows = curve("2020-03-27", "2020-03-30T10:00:00Z")
        rows += curve("2020-03-31", "2020-04-01T10:00:00Z", TENORS[:-1])
        rows += curve("2020-03-31", "2020-04-06T10:00:00Z", TENORS[-1:])
        self.assertEqual(inspect(rows)["months"], [{
            "month": "2020-03",
            "cutoff": "2020-04-06T00:00:00Z",
            "observationDate": "2020-03-27",
            "completeCurveVisibleAt": "2020-03-30T10:00:00Z",
        }])

    def test_expired_observations_and_deletions_do_not_fill_missing_tenor(self):
        rows = curve("2020-03-31", "2020-04-01T10:00:00Z")
        rows[-1]["VALID_TO"] = "2020-04-05T10:00:00Z"
        rows.append({**rows[-1], "ACTION": "Delete", "VALID_FROM": "", "OBS_VALUE": ""})
        rows += curve("2020-03-31", "2020-04-09T10:00:00Z", TENORS[-1:])
        report = inspect(rows)
        self.assertEqual(report["monthsWithCompleteCutoffCurve"], 0)
        self.assertIsNone(report["months"][0]["completeCurveVisibleAt"])
        self.assertEqual(report["archivedActionCounts"], {"Delete": 1, "Replace": 7})

    def test_refuses_overlapping_vintages_and_unidentified_units(self):
        rows = curve("2020-03-31", "2020-04-01T10:00:00Z")
        with self.assertRaisesRegex(ValueError, "Overlapping ECB vintages"):
            inspect(rows + [dict(rows[0], VALID_FROM="2020-04-02T10:00:00Z")])
        with self.assertRaisesRegex(ValueError, "Unexpected ECB observation metadata"):
            inspect([dict(rows[0], UNIT="BP")])
