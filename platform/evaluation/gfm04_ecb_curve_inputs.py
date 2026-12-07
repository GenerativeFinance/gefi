"""Map qualified ECB history vintages to the existing curve input shape; no forecasts."""
import argparse
import csv
from datetime import date
from io import StringIO
import json
from pathlib import Path

from gefi_quant.yield_curve import parse_curve
from gfm04_ecb_vintages import SERIES_PREFIX, TENORS, inspect_history, timestamp

VERSION = "ecb-curve-inputs-1.0.0"
TENOR_MONTHS = dict(zip(TENORS, (12, 24, 60, 120, 240, 360)))


def build_curve_inputs(raw, first_month, last_month):
    if not isinstance(raw, bytes) or len(raw) > 32 * 1024 * 1024:
        raise ValueError("ECB input must be at most32MiB of source bytes")
    first, last = date.fromisoformat(first_month + "-01"), date.fromisoformat(last_month + "-01")
    count = (last.year - first.year) * 12 + last.month - first.month + 1
    if not 1 <= count <= 600:
        raise ValueError("ECB input window must contain1..600 months")
    source = inspect_history(raw, first_month, last_month)
    rows = list(csv.DictReader(StringIO(raw.decode("utf-8-sig"))))
    indexed = {}
    for row in rows:
        if row["ACTION"] == "Replace":
            indexed.setdefault((row["TIME_PERIOD"], row["KEY"]), []).append(row)
    curves, provenance, unavailable = [], [], []
    for month in source["months"]:
        if month["observationDate"] is None:
            unavailable.append({"period": month["month"], "asOf": month["cutoff"],
                                "reason": "complete_curve_unavailable_at_cutoff"})
            continue
        cutoff = timestamp(month["cutoff"])
        points, vintages = [], []
        for tenor in TENORS:
            key = SERIES_PREFIX + tenor
            active = [r for r in indexed.get((month["observationDate"], key), [])
                      if timestamp(r["VALID_FROM"]) <= cutoff
                      and (not r["VALID_TO"] or cutoff < timestamp(r["VALID_TO"]))]
            if len(active) != 1:
                raise ValueError("ECB selected curve lost its unique source vintage")
            row, = active
            points.append({"tenorMonths": TENOR_MONTHS[tenor], "rate": row["OBS_VALUE"]})
            vintages.append({"series": key, "observationDate": row["TIME_PERIOD"], "rateToken": row["OBS_VALUE"],
                             "validFrom": row["VALID_FROM"], "validTo": row["VALID_TO"] or None})
        curve = {"curveId": "ecb-aaa-" + month["month"], "geography": "euro-area-aaa-sovereign",
                 "asOf": month["cutoff"], "period": month["month"],
                 "constructionVersion": "ecb-aaa-nominal-svensson-v1", "compounding": "continuous",
                 "unit": "percent", "regime": "unlabelled", "points": points}
        parse_curve(curve)  # Accepted units/range/tenors/round-trip; no token rounding or forecasting.
        curves.append(curve)
        provenance.append({"curveId": curve["curveId"], "decisionCutoff": month["cutoff"],
                           "completeCurveVisibleAt": month["completeCurveVisibleAt"], "vintages": vintages})
    return {"adapterVersion": VERSION, "scope": "producer_curve_inputs_not_forecast_evidence",
            "sourceIdentityStatus": "caller_declared_not_registry_verified",
            "forecastExecution": "not_run", "datasetAdmission": "not_executed", "source": source,
            "curves": curves, "provenance": provenance, "unavailableMonths": unavailable,
            "limitations": ["ECB statistical estimates only; no underlying bond quote rights inferred.",
                            "No regime assignment, forecast metrics, authorized snapshot or holdout access.",
                            "Unavailable months are retained; do not silently treat a gapped panel as consecutive."]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("first_month")
    parser.add_argument("last_month")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    content = json.dumps(build_curve_inputs(args.source.read_bytes(), args.first_month, args.last_month),
                         sort_keys=True, indent=2) + "\n"
    with args.output.open("x", encoding="utf8") as target:
        target.write(content)
