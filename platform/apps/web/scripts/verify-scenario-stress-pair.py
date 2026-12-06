"""Independent integer ledger/rank/digest evaluation of recorded outputs; no model executes."""
import argparse
import hashlib
import json
import subprocess
from fractions import Fraction
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--output", type=Path, required=True)
args = parser.parse_args()
root = Path(__file__).resolve().parents[4]
data = (root / "platform/apps/web/public/scenario-stress-worked-pair.json").read_bytes()
pair = json.loads(data)
proof = {"classification": __doc__, "fileSha256": hashlib.sha256(data).hexdigest(), "sourceRevision": pair["sourceRevision"], "sourceFiles": {}, "identities": [], "quantiles": []}
assert proof["fileSha256"] == "62e3f110d278d6543bb7d37311d0302852219e34693ff56a8ef0b060cc6a302e"
for path, expected in pair["sourceFiles"].items():
    blob = subprocess.check_output(["git", "show", pair["sourceRevision"] + ":" + path], cwd=root)
    observed = hashlib.sha256(blob).hexdigest()
    assert observed == expected, path
    proof["sourceFiles"][path] = {"expected": expected, "observed": observed}
means = {}
for label, case in pair["variants"].items():
    inputs, output = case["input"], case["output"]
    cumulative, receipts_total = [], 0
    for path_index, path in enumerate(output["paths"]):
        cash = int(inputs["openingCashMinor"])
        for month, receipts, payments, closing in zip(output["horizonMonths"], path["receiptsMinor"], path["paymentsMinor"], path["closingCashMinor"], strict=True):
            previous = cash
            cash += int(receipts) - int(payments)
            difference = int(closing) - cash
            assert difference == 0
            proof["identities"].append({"condition": label, "path": path_index + 1, "month": month, "openingMinor": str(previous), "receiptsMinor": receipts, "paymentsMinor": payments, "expectedClosingMinor": str(cash), "observedClosingMinor": closing, "differenceMinor": str(difference)})
        cumulative.append(cash - int(inputs["openingCashMinor"]))
        receipts_total += sum(map(int, path["receiptsMinor"]))
    cumulative.sort()
    for quantile, rank in [("0.05", 2), ("0.5", 20), ("0.95", 38)]:
        expected = cumulative[rank - 1]
        observed = int(output["cumulativeNetMinorQuantiles"][quantile])
        assert expected == observed
        proof["quantiles"].append({"condition": label, "q": quantile, "rank": rank, "population": 40, "expectedMinor": str(expected), "observedMinor": str(observed), "differenceMinor": str(observed - expected)})
    means[label] = Fraction(receipts_total, 40)
ratio = means["stress"] / means["normal"]
proof["stressNormalRatio"] = {"numerator": str(ratio.numerator), "denominator": str(ratio.denominator)}
proof["medianStressMinusNormalMinor"] = str(int(pair["variants"]["stress"]["output"]["cumulativeNetMinorQuantiles"]["0.5"]) - int(pair["variants"]["normal"]["output"]["cumulativeNetMinorQuantiles"]["0.5"]))
assert len(proof["identities"]) == 480
args.output.write_text(json.dumps(proof, indent=2) + "\n")
print(json.dumps({"identities": 480, "maximumDifferenceMinor": 0, "quantiles": 6, "sourceDigests": 4, "medianDeltaMinor": proof["medianStressMinusNormalMinor"]}))
