import copy
import csv
from io import StringIO
import unittest
from pathlib import Path
import sys

sys.path[:0] = [str(Path(__file__).resolve().parents[2] / "services/quant-engine"), str(Path(__file__).resolve().parent)]

from gefi_quant.cash import NumericalError
from gfm04_ecb_curve_inputs import build_curve_inputs
from gfm04_ecb_vintages import COLUMNS, TENORS
from test_gfm04_ecb_vintages import curve


def source(rows):
    stream = StringIO()
    writer = csv.DictWriter(stream, fieldnames=sorted(COLUMNS))
    writer.writeheader()
    writer.writerows(rows)
    return stream.getvalue().encode()


class EcbCurveInputs(unittest.TestCase):
    def test_exact_rate_tokens_and_existing_producer_shape(self):
        rows = curve("2020-03-31", "2020-04-01T10:00:00Z")
        values = ("-0.25000", "0", "0.125000000000", "1", "2.50000", "3.00000")
        for row, rate in zip(rows, values):
            row["OBS_VALUE"] = rate
        before = copy.deepcopy(rows)
        raw = source(rows)
        result = build_curve_inputs(raw, "2020-03", "2020-03")
        self.assertEqual(rows, before)
        c, = result["curves"]
        self.assertEqual([p["rate"] for p in c["points"]], list(values))
        self.assertEqual([p["tenorMonths"] for p in c["points"]], [12,24,60,120,240,360])
        self.assertEqual((c["unit"],c["compounding"],c["regime"]), ("percent","continuous","unlabelled"))
        self.assertEqual(c["asOf"], "2020-04-06T00:00:00Z")
        self.assertEqual(result["provenance"][0]["completeCurveVisibleAt"], "2020-04-01T10:00:00Z")
        self.assertEqual(result["forecastExecution"], "not_run")

    def test_late_quote_uses_the_earlier_complete_curve_without_backfill(self):
        rows = curve("2020-03-27", "2020-03-30T10:00:00Z")
        late = curve("2020-03-31", "2020-04-01T10:00:00Z", TENORS[:-1])
        late += curve("2020-03-31", "2020-04-06T00:00:01Z", TENORS[-1:])
        late = [dict(r, OBS_VALUE="9") for r in late]
        result = build_curve_inputs(source(rows+late), "2020-03", "2020-03")
        self.assertEqual({v["observationDate"] for v in result["provenance"][0]["vintages"]}, {"2020-03-27"})
        self.assertEqual({p["rate"] for p in result["curves"][0]["points"]}, {"-0.25000"})

    def test_validity_boundary_selects_replacement_exactly_at_cutoff(self):
        rows = curve("2020-03-31", "2020-04-01T10:00:00Z")
        rows[0]["VALID_TO"] = "2020-04-06T00:00:00Z"
        rows.append(dict(rows[0], VALID_FROM=rows[0]["VALID_TO"], VALID_TO="", OBS_VALUE="-0.125000"))
        result = build_curve_inputs(source(rows), "2020-03", "2020-03")
        self.assertEqual(result["curves"][0]["points"][0]["rate"], "-0.125000")

    def test_unavailable_months_are_not_filled_or_renumbered(self):
        result = build_curve_inputs(source(curve("2020-03-31", "2020-04-01T10:00:00Z")), "2020-02", "2020-04")
        self.assertEqual([c["period"] for c in result["curves"]], ["2020-03"])
        self.assertEqual([m["period"] for m in result["unavailableMonths"]], ["2020-02","2020-04"])

    def test_source_identity_binds_values_and_refuses_invalid_unrounded_tokens(self):
        rows = curve("2020-03-31", "2020-04-01T10:00:00Z")
        first = build_curve_inputs(source(rows), "2020-03", "2020-03")
        rows[0]["OBS_VALUE"] = "0"
        other = build_curve_inputs(source(rows), "2020-03", "2020-03")
        self.assertNotEqual(first["source"]["sourceSha256"],other["source"]["sourceSha256"])
        for invalid in ("NaN", "1e-3", "101"):
            rows[0]["OBS_VALUE"] = invalid
            with self.assertRaises(NumericalError):
                build_curve_inputs(source(rows), "2020-03", "2020-03")

    def test_invalid_windows_and_overlapping_vintages_are_refused(self):
        rows = curve("2020-03-31", "2020-04-01T10:00:00Z")
        for start,end in (("2020-04","2020-03"),("1900-01","2020-03")):
            with self.assertRaises(ValueError):
                build_curve_inputs(source(rows),start,end)
        with self.assertRaisesRegex(ValueError,"Overlapping"):
            build_curve_inputs(source(rows+[dict(rows[0],OBS_VALUE="0")]),"2020-03","2020-03")
