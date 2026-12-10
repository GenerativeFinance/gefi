"""Independent Decimal reconciliation of archived quantities, without scoring."""
from decimal import Decimal
from hashlib import sha256
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
PLATFORM = HERE.parents[4]
archive = PLATFORM / "evaluation/results/gfm05-missing-quantity/final-attempt-1.json"
report = json.loads(archive.read_bytes())
observed = json.loads((HERE / "observed.json").read_bytes())
assert sha256(archive.read_bytes()).hexdigest() == "b11da262d7a363285aead0c6e20c562d4d9047987bfb999ec58dcfe0b611bcfc"
assert len(report["observations"]) == len(observed["study"]["rows"]) == 48
for raw, actual in zip(report["observations"], observed["study"]["rows"], strict=True):
    visible = sum(raw["origin"]["actualBarrels"][:raw["origin"]["reportedCount"]])
    draws = sorted(raw["samples"]["conditional"])
    median = draws[(len(draws) - 1) // 2]
    assert Decimal(actual["observed"]) == visible
    assert Decimal(actual["total"]) == median
    assert Decimal(actual["missing"]) + visible == median
    assert actual["port"] == raw["origin"]["port"]
    assert actual["period"] == raw["asOfObserved"]["week"]
    numerator, denominator = raw["origin"]["reportedCount"], raw["knownManifestCount"]
    assert actual["coverage"].startswith(f"{numerator}/{denominator} manifests")
    assert Decimal(raw["asOfObserved"]["coverage"]) == Decimal(numerator) / denominator
assert observed["absentPeriodRows"] == []
zero = observed["zero"]["rows"][0]
assert [zero[k] for k in ("observed", "missing", "total")] == ["0", "0", "0"]
bad = observed["unitMismatch"]["rows"][0]
assert bad["unit"] == "tonnes" and bad["observed"] == "2085"
assert bad["missing"] is bad["total"] is None
assert [x["observed"] for x in observed["lineage"]["rows"]] == ["700", "940", "1040", "1040", "1240", "1240", None]
assert all(x["missing"] is None and x["total"] is None for x in observed["lineage"]["rows"])
print("48/48 observed sums, conditional medians, residuals, port/period identities and manifest fractions reconcile; 7/7 lineage probes and four consumer boundaries match.")
