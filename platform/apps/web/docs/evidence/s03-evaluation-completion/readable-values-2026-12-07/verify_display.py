"""Verify captured UI representations against preserved records; never rerun a financial producer."""
import argparse
from collections import Counter
from datetime import date
from decimal import Decimal, localcontext
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import re

parser = argparse.ArgumentParser()
parser.add_argument("--source", type=Path, required=True)
parser.add_argument("--observed", type=Path, required=True)
parser.add_argument("--out", type=Path, required=True)
args = parser.parse_args()
source_bytes = args.source.read_bytes()
source = json.loads(source_bytes)
captured = json.loads(args.observed.read_bytes())
missing = object()
checks = []


def source_field(criterion, value, index, label):
    if value is missing:
        return missing, "missing"
    if criterion == "period-balances":
        return value[index] if index < len(value) else missing, "money"
    if criterion == "pending-receipt-balance":
        return value, "money"
    if criterion == "cash-crossing-and-runway-tags":
        field = ["thresholdDate", "zeroDate", "staticStatus"][index]
        return value.get(field, missing), "state" if index == 2 else "date"
    if criterion == "exact-cash-and-nav":
        return value.get(["fundCashMinor", "holdingNavMinor", "fundNavMinor"][index], missing), "money"
    match = re.fullmatch(r"Recorded position (\d+) · (units|DPI|TVPI|distributions)", label)
    if match:
        position = value["positions"][int(match[1]) - 1]
        field = match[2]
        if field == "units":
            return position.get("units", missing), "units"
        if field == "distributions":
            return position.get("distributedMinor", missing), "distribution"
        return position.get("metrics", {}).get(field.lower(), missing), "multiple"
    return value.get("fundMetrics", {}).get(label.split()[-1].lower(), missing), "multiple"


def verify(raw, kind, text, unit):
    if raw is missing:
        assert text == "Not recorded", text
    elif kind == "money":
        match = re.fullmatch(r"([−]?[\d,]+\.\d{2}) (USD|EUR) \((-?\d+) minor units\)", text)
        assert match, text
        assert match[2] + " minor units" == unit
        assert match[3] == raw
        with localcontext() as context:
            context.prec = max(100, len(raw) * 2 + 10)
            assert Decimal(match[1].replace(",", "").replace("−", "-")) * 100 == Decimal(raw)
    elif kind == "date":
        if raw is None:
            assert text == "Not reached within the modeled horizon"
        else:
            assert date.fromisoformat(raw).isoformat() == raw
            assert text == raw + " (UTC)"
    elif kind == "state":
        assert raw in ("finite", "unbounded")
        assert text == raw.capitalize() + " under the recorded static-burn definition"
    elif kind == "units":
        assert text == raw + " units"
    elif kind == "distribution":
        assert text == raw + " minor units · currency not declared by this criterion"
    elif kind == "multiple":
        assert text == raw["numerator"] + "/" + raw["denominator"] + " exact multiple"
        displayed = text.split()[0].split("/")
        assert Fraction(int(displayed[0]), int(displayed[1])) == Fraction(int(raw["numerator"]), int(raw["denominator"]))
    else:
        raise AssertionError(kind)


seen = set()
for case in captured:
    profile = next(item for item in source["profiles"] if item["profile"] == case["profile"])
    observation = next(item for item in profile["observations"] if item["id"] == case["caseId"])
    assert (case["profile"], case["caseId"]) not in seen
    seen.add((case["profile"], case["caseId"]))
    assert case["rawClosed"] and case["focusId"] == "case-result"
    for section in case["sections"]:
        criterion = section["criterion"]
        item = observation["criteria"][criterion]
        for index, (label, expected, observed) in enumerate(section["rows"]):
            for side, text in [("expected", expected), ("actual", observed)]:
                raw, kind = source_field(criterion, item.get(side, missing), index, label)
                verify(raw, kind, text, profile["metrics"][criterion]["unit"])
                checks.append({"profile": case["profile"], "case": case["caseId"], "criterion": criterion,
                               "field": label, "side": side, "kind": kind,
                               "expectedRaw": {"notRecorded": True} if raw is missing else raw,
                               "observedText": text, "matched": True})
assert seen == {(p["profile"], o["id"]) for p in source["profiles"] for o in p["observations"]}
result = {"classification": "UI representation checks only; no producer execution or experiment promotion",
          "sourceSha256": hashlib.sha256(source_bytes).hexdigest(), "cases": len(seen),
          "comparisons": len(checks), "mismatches": 0, "kinds": dict(Counter(c["kind"] for c in checks)), "checks": checks}
args.out.write_text(json.dumps(result, indent=2) + "\n")
print(json.dumps({k: v for k, v in result.items() if k != "checks"}))
