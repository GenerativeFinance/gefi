"""Independent integer check of the downloaded synthetic six-month receipt."""
import hashlib
import json
from pathlib import Path

root = Path(__file__).resolve().parent
raw = (root / "approved-historical-result.json").read_bytes()
artifact = json.loads(raw)
inputs = artifact["input"]
assert inputs["events"] == []
assert inputs["growthPpm"] == inputs["collectionDelayDays"] == 0
assert inputs["currency"] == "USD" and inputs["minorDigits"] == 2
assert inputs["horizonMonths"] == len(artifact["result"]["periods"]) == 6
balance = int(inputs["openingCashMinor"])
receipts = int(inputs["monthlyReceiptsMinor"])
payments = int(inputs["monthlyPaymentsMinor"])
observations = []
for index, observed in enumerate(artifact["result"]["periods"], 1):
    expected = {
        "openingMinor": str(balance),
        "inflowsMinor": str(receipts),
        "outflowsMinor": str(payments),
        "closingMinor": str(balance + receipts - payments),
    }
    actual = {key: observed[key] for key in expected}
    assert actual == expected, (index, expected, actual)
    observations.append({"period": index, "expected": expected, "observed": actual})
    balance += receipts - payments
digest = hashlib.sha256(raw).hexdigest()
assert digest == "40a0c7b3cf783b32d4b56f78e12dc2d871312259288538e331504aba412c0066"
assert artifact["runId"] == "62b39c48-de53-4c48-a4e9-7365d56f9e6e"
assert artifact["manifestId"] == "a7653e4ae12558f2e52d002ae13f5f82e08e71189343b79398b1898a8f4c889d"
result = {
    "scope": "one synthetic downloaded historical artifact; integer monthly cash bridges only",
    "bytes": len(raw), "sha256": digest, "runId": artifact["runId"],
    "toleranceMinor": 0, "periods": observations, "mismatches": 0,
}
(root / "verify-artifact.json").write_text(json.dumps(result, indent=2) + "\n")
print(f"{len(observations)} bridges, zero mismatches; {len(raw)} bytes; {digest}")
