"""Independent calendar/integer reference for the newly downloaded v2 fixture."""
import calendar
import hashlib
import json
from datetime import date, timedelta
from pathlib import Path

root = Path(__file__).resolve().parent
path = root / "approved-v2-result.json"
raw = path.read_bytes()
artifact = json.loads(raw)
inputs = artifact["input"]
assert inputs["events"] == []
assert inputs["growthPpm"] == inputs["collectionDelayDays"] == 0
assert inputs["currency"] == "USD" and inputs["minorDigits"] == 2
assert inputs["monthlyPaymentsMinor"] == "300000"
assert inputs["horizonMonths"] == len(artifact["result"]["periods"]) == 6
balance = int(inputs["openingCashMinor"])
receipts = int(inputs["monthlyReceiptsMinor"])
payments = int(inputs["monthlyPaymentsMinor"])
start = date.fromisoformat(inputs["startDate"])
threshold = zero = None
observations = []
for index, observed in enumerate(artifact["result"]["periods"], 1):
    last = date(start.year, start.month, calendar.monthrange(start.year, start.month)[1])
    end = last + timedelta(days=1)
    closing = balance + receipts - payments
    expected = {"startDate": start.isoformat(), "endExclusive": end.isoformat(),
                "openingMinor": str(balance), "inflowsMinor": str(receipts),
                "outflowsMinor": str(payments), "closingMinor": str(closing)}
    assert observed == expected, (index, expected, observed)
    if threshold is None and closing < int(inputs["thresholdMinor"]):
        threshold = {"status": "observed", "date": last.isoformat(), "pointIndex": index}
    if zero is None and closing <= 0:
        zero = {"status": "observed", "date": last.isoformat(), "pointIndex": index}
    observations.append({"period": index, "expected": expected, "observed": observed})
    balance, start = closing, end
assert artifact["result"]["thresholdCrossing"] == threshold
assert artifact["result"]["zeroCashCrossing"] == zero
digest = hashlib.sha256(raw).hexdigest()
assert digest == "6b972b5cb32d678a7c29de9a9bab1bbcb26c24095869828ac2f95eec91efb309"
assert artifact["runId"] == "ce1f9391-1510-46df-9bd8-4605fdc00470"
assert artifact["manifestId"] == "0c15b7f687885d1bd95c4d19ca61dad2b96e25c9d5deaead55cf2194e1ed2e16"
assert path.read_bytes() == raw
result = {"scope": "one synthetic v2 download; independent integer/calendar reference, no producer import",
          "bytes": len(raw), "sha256": digest, "runId": artifact["runId"],
          "recordedSourceRevision": artifact["sourceRevision"], "engineDigest": artifact["engineDigest"],
          "environmentDigest": artifact["environmentDigest"], "toleranceMinor": 0,
          "periods": observations, "expectedThresholdCrossing": threshold,
          "observedThresholdCrossing": artifact["result"]["thresholdCrossing"],
          "expectedZeroCashCrossing": zero, "observedZeroCashCrossing": artifact["result"]["zeroCashCrossing"],
          "mismatches": 0}
(root / "verify-v2-artifact.json").write_text(json.dumps(result, indent=2) + "\n")
print(f"6 calendar/monetary bridges and both crossings match; {len(raw)} bytes; {digest}")
