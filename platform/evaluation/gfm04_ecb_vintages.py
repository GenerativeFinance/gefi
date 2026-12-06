"""Qualify monthly point-in-time ECB AAA spot-curve vintages without scoring yields."""

import argparse
from collections import Counter, defaultdict
import csv
from datetime import date, datetime, timezone
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path

TENORS = ("SR_1Y", "SR_2Y", "SR_5Y", "SR_10Y", "SR_20Y", "SR_30Y")
SERIES_PREFIX = "YC.B.U2.EUR.4F.G_N_A.SV_C_YM."
COLUMNS = {"KEY", "TIME_PERIOD", "OBS_VALUE", "UNIT", "UNIT_MULT", "ACTION", "VALID_FROM", "VALID_TO"}


def timestamp(value):
    if not value.endswith("Z"):
        raise ValueError(f"Expected an ECB UTC validity timestamp: {value}")
    return datetime.fromisoformat(value)


def month_cutoff(year, month):
    """Use the snapshot available by 00:00 UTC on day six of the following month."""
    next_year, zero_month = divmod(year * 12 + month, 12)
    return datetime(next_year, zero_month + 1, 6, tzinfo=timezone.utc)


def inspect_history(raw, first_month, last_month):
    parsed = csv.DictReader(StringIO(raw.decode("utf-8-sig")))
    if not COLUMNS.issubset(parsed.fieldnames or []):
        raise ValueError("ECB history export is missing observation-level validity columns")

    days = defaultdict(lambda: defaultdict(list))
    action_counts = Counter()
    versions = Counter()
    for row in parsed:
        key = row["KEY"]
        tenor = key.removeprefix(SERIES_PREFIX)
        if key != SERIES_PREFIX + tenor or tenor not in TENORS:
            raise ValueError(f"Unexpected ECB series: {key}")
        observed = date.fromisoformat(row["TIME_PERIOD"])
        action = row["ACTION"]
        action_counts[action] += 1
        versions[observed, tenor] += 1
        if action == "Delete":
            if row["VALID_FROM"] or not row["VALID_TO"] or row["OBS_VALUE"]:
                raise ValueError(f"Unexpected ECB deletion metadata: {key} at {observed}")
            timestamp(row["VALID_TO"])
            continue
        if (action != "Replace" or not row["OBS_VALUE"] or row["UNIT"] != "PCPA"
                or row["UNIT_MULT"] != "0"):
            raise ValueError(f"Unexpected ECB observation metadata: {key} at {observed}")
        start = timestamp(row["VALID_FROM"])
        end = timestamp(row["VALID_TO"]) if row["VALID_TO"] else None
        if start.date() < observed or (end is not None and end <= start):
            raise ValueError(f"Invalid ECB observation validity range: {key} at {observed}")
        days[observed][tenor].append((start, end))

    months = []
    month = date.fromisoformat(first_month + "-01")
    last = date.fromisoformat(last_month + "-01")
    if month > last:
        raise ValueError("The first month must precede or equal the last month")
    observations_by_month = defaultdict(list)
    for observed in sorted(days):
        observations_by_month[observed.year, observed.month].append(observed)
    while month <= last:
        cutoff = month_cutoff(month.year, month.month)
        complete = []
        for observed in observations_by_month[month.year, month.month]:
            available = []
            for versions_for_tenor in days[observed].values():
                active = [start for start, end in versions_for_tenor if start <= cutoff and (end is None or cutoff < end)]
                if len(active) > 1:
                    raise ValueError(f"Overlapping ECB vintages: {observed} at {cutoff}")
                available.extend(active)
            if len(available) == len(TENORS):
                complete.append((observed, max(available)))
        selected = complete[-1] if complete else None
        months.append({
            "month": month.isoformat()[:7],
            "cutoff": cutoff.isoformat().replace("+00:00", "Z"),
            "observationDate": selected[0].isoformat() if selected else None,
            "completeCurveVisibleAt": selected[1].isoformat().replace("+00:00", "Z") if selected else None,
        })
        month = date(cutoff.year, cutoff.month, 1)
    return {
        "source": "ECB statistics",
        "sourceSha256": sha256(raw).hexdigest(),
        "series": [SERIES_PREFIX + tenor for tenor in TENORS],
        "quoteUnit": "percent per annum",
        "compounding": "continuous",
        "archivedActionCounts": dict(sorted(action_counts.items())),
        "observationTenorPairsWithMultipleRows": sum(count > 1 for count in versions.values()),
        "monthsWithCompleteCutoffCurve": sum(row["observationDate"] is not None for row in months),
        "months": months,
        "scope": "availability_metadata_only",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ecb_csv", type=Path)
    parser.add_argument("first_month")
    parser.add_argument("last_month")
    args = parser.parse_args()
    print(json.dumps(inspect_history(args.ecb_csv.read_bytes(), args.first_month, args.last_month), indent=2))


if __name__ == "__main__":
    main()
