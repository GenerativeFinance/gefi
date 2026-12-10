"""Independent Decimal reference for the native browser-saved 3% example."""
import hashlib
import json
from decimal import Decimal as D, getcontext
from pathlib import Path

getcontext().prec = 50
root = Path(__file__).resolve().parent
raw = (root / "local-runway-result.json").read_bytes()
bundle = json.loads(raw)
assert bundle["runId"] == "LOCAL-RUN-5fb6fb49-7ef6-4e43-ae77-f46ed5b29f88"
assert bundle["explanation"]["runId"] == bundle["runId"]
inputs = {item["id"]: item["value"] for item in bundle["assumptions"]}
assert inputs["A-03"] == .03 and inputs["A-04"] == .72 and inputs["A-06"] == .01
assert bundle["summary"]["runway"] == "20" and bundle["summary"]["firstNegative"]["label"] == "Sep 2028"
assert bundle["unit"] == "USD" and len(bundle["periods"]) == 24
cash = D("5400000")
rows = []
for index, observed in enumerate(bundle["periods"]):
    revenue = D("180000") * D("1.03") ** index
    gross = revenue * D(".72")
    opex = D("400000") * D("1.01") ** index
    net = gross - opex
    cash += net
    expected = dict(revenue=revenue, grossProfit=gross, opex=opex, netCashFlow=net, cash=cash)
    differences = {key: D(str(observed[key])) - value for key, value in expected.items()}
    assert all(abs(value) < D(".005") for value in differences.values())
    rows.append({"month": index + 1, "expected": {key: str(value) for key, value in expected.items()},
                 "observed": observed, "differences": {key: str(value) for key, value in differences.items()}})
result = {"scope": "one saved synthetic calculation; no empirical forecast", "runId": bundle["runId"],
          "bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest(), "inputs": inputs,
          "precision": 50, "toleranceUsd": "0.005", "expectedClosing": str(cash),
          "observedClosing": bundle["summary"]["closing"], "rows": rows}
(root / "download-reference.json").write_text(json.dumps(result, indent=2) + "\n")
print(f'24 rows / 120 values match; {len(raw)} bytes; {result["sha256"]}')
