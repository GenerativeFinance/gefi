"""Read only the three exact synthetic browser downloads; compare to Decimal inputs."""
import hashlib
import json
from decimal import Decimal as D, getcontext
from pathlib import Path

getcontext().prec = 50
root = Path(__file__).parent
cash = D("5400000")
expected = []
for i in range(24):
    revenue = D("180000") * D("1.03") ** i
    gross = revenue * D(".72")
    opex = D("400000") * D("1.01") ** i
    net = gross - opex
    cash += net
    expected.append(dict(month=i+1, revenue=revenue, grossProfit=gross, opex=opex, netCashFlow=net, cash=cash))

names = [
    "LOCAL-RUN-03e1d746-9f7a-417c-9b87-f8f16b1d8949-runway-result.json",
    "LOCAL-RUN-9c37519e-feb0-4bb1-8673-64b2486c651d-runway-result.json",
    "LOCAL-RUN-ae79051b-20d3-499a-ad22-555f7a6b05af-runway-result.json",
]
results = []
for width, name in zip([1440,1024,390], names):
    data = (Path("/Users/guillaumelauzier/Downloads") / name).read_bytes()
    bundle = json.loads(data)
    inputs = {a["id"]: a["value"] for a in bundle["assumptions"]}
    assert inputs["A-03"] == .03 and inputs["A-04"] == .72 and inputs["A-06"] == .01
    assert bundle["runId"] == bundle["explanation"]["runId"]
    assert bundle["summary"]["runway"] == "20"
    assert bundle["summary"]["firstNegative"]["label"] == "Sep 2028"
    assert bundle["explanation"]["growth"] == .03
    assert bundle["unit"] == "USD" and len(bundle["periods"]) == 24
    rows = []
    for e, observed in zip(expected, bundle["periods"]):
        differences = {k: D(str(observed[k])) - v for k,v in e.items() if k != "month"}
        assert all(abs(d) < D(".005") for d in differences.values())
        rows.append({"month":e["month"],"expected":{k:str(v) for k,v in e.items() if k!="month"},
                     "observed":observed,"differences":{k:str(v) for k,v in differences.items()}})
    (root / name).write_bytes(data)
    results.append({"width":width,"filename":name,"bytes":len(data),"sha256":hashlib.sha256(data).hexdigest(),
                    "runId":bundle["runId"],"inputs":inputs,"expectedClosing":str(cash),
                    "observedClosing":bundle["summary"]["closing"],"rows":rows})
output = {"scope":"independent Decimal numerical reference for this fictional browser example; no empirical forecast",
          "precision":50,"toleranceUsd":"0.005","formula":"cash[m] = cash[m-1] + 180000*(1.03**(m-1))*.72 - 400000*(1.01**(m-1))",
          "openingCashUsd":"5400000","horizonMonths":24,"results":results}
(root/"independent-reference.json").write_text(json.dumps(output,indent=2)+"\n")
print("3 browser-saved identities, 72 monthly rows / 360 financial values passed independent Decimal reference")
