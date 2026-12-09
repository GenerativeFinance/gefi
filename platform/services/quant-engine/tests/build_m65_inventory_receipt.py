"""New tiny inventory controls only; never imports or reruns the #817 study."""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import platform
import sys

from gefi_quant.market_making import market_making
from gefi_quant.cash import NumericalError

ROOT = Path(__file__).resolve().parents[3]
SPEC = ROOT / "evaluation/fixtures/gfm65-inventory-reader-v1.json"
DECLARATION = ROOT / "services/quant-engine/declarations/avellaneda-stoikov-replay-1.0.0.json"
DECLARATION_SHA = "35b2c4304fd38d133432766e61f14fae5be5ab8c9c1a28a71eb6243a2cab37a0"


def canonical(v):
    return json.dumps(v, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def exact(v):
    return Fraction(int(v["exact"]["numerator"]), int(v["exact"]["denominator"]))


def config(spec, case):
    c = deepcopy({**spec["baseInput"], **case["overrides"]})
    for field in case["remove"]:
        c.pop(field)
    return c


def execute(spec, case):
    c = config(spec, case)
    before = deepcopy(c)
    try:
        output = market_making(c)
        row = {"id": case["id"], "status": "simulated", "input": c, "output": output, "error": None}
    except NumericalError as e:
        row = {"id": case["id"], "status": "configuration_refused", "input": c, "output": None,
               "error": {"code": e.code, "field": e.field, "phase": "before_event_replay", "eventTime": None}}
    if c != before:
        raise ValueError("input mutated")
    row["configurationSha256"] = sha256(canonical(c)).hexdigest()
    return row


def check(spec, case, row):
    expected = case["expected"]
    checks = []

    def equal(path, actual, target):
        checks.append({"path": path, "expected": target, "observed": actual, "matches": actual == target})

    def money(path, actual, target):
        equal(path, str(exact(actual)), str(Fraction(target)))

    equal("status", row["status"], expected["status"])
    if row["status"] == "configuration_refused":
        for field, value in (("code", expected["errorCode"]), ("field", expected["errorField"]), ("eventTime", None)):
            equal("error." + field, row["error"][field], value)
        equal("output", row["output"], None)
        return checks
    result = row["output"]
    v = result["variants"][0]
    equal("modelVersion", result["modelVersion"], spec["producerVersion"])
    equal("configurationSha256", result["configurationSha256"], row["configurationSha256"])
    equal("input", result["input"], row["input"])
    equal("inventoryLimit", row["input"]["inventoryLimit"], expected["limit"])
    equal("positionUnit", result["positionUnit"], spec["positionUnit"])
    equal("timeUnit", result["timeUnit"], spec["timeUnit"])
    equal("finalInventory", v["finalInventory"], expected["finalInventory"])
    money("finalCash", v["finalCash"], expected["finalCash"])
    money("pnl.total", v["pnl"]["total"], expected["totalPnl"])
    money("fillRate", v["fillRate"], expected["fillRate"])
    money("cashConservationResidual", v["cashConservationResidual"], "0")
    equal("inventoryConservationResidual", v["inventoryConservationResidual"], 0)
    equal("fills.count", len(v["fills"]), len(expected["fills"]))
    for i, (f, e) in enumerate(zip(v["fills"], expected["fills"])):
        for key in ("eventSeq", "quantity"):
            equal(f"fills.{i}.{key}", f[key], e[key])
        for key in ("time", "price"):
            money(f"fills.{i}.{key}", f[key], e[key])
    refusals = [q for q in v["quotes"] if q["state"] == "suppressed_inventory_limit"]
    equal("inventoryRefusals.count", len(refusals), len(expected["inventoryRefusals"]))
    for i, (q, e) in enumerate(zip(refusals, expected["inventoryRefusals"])):
        equal(f"refusals.{i}.id", q["id"], e["id"])
        money(f"refusals.{i}.postedAt", q["postedAt"], e["time"])
        money(f"refusals.{i}.endedAt", q["endedAt"], e["time"])
        inv = row["input"]["initialInventory"] + sum(f["quantity"] * (1 if f["side"] == "bid" else -1)
               for f in v["fills"] if exact(f["time"]) <= exact(q["postedAt"]))
        equal(f"refusals.{i}.inventory", inv, e["inventory"])
    for e in expected["quoteChanges"]:
        q = next(q for q in v["quotes"] if q["id"] == e["id"])
        money(e["id"] + ".postedAt", q["postedAt"], e["time"])
        money(e["id"] + ".price", q["price"], e["price"])
        equal(e["id"] + ".state", q["state"], e["state"])
    return checks


def record():
    declaration = DECLARATION.read_bytes()
    if sha256(declaration).hexdigest() != DECLARATION_SHA:
        raise ValueError("declaration changed")
    d = json.loads(declaration)
    producer = d["producer"]
    # Verify the unchanged accepted source/import closure, rather than silently repinning it.
    for s in [producer, *producer["dependencies"]]:
        if sha256((ROOT / s["path"]).read_bytes()).hexdigest() != s["sha256"]:
            raise ValueError("producer source changed: " + s["path"])
    raw = SPEC.read_bytes()
    spec = json.loads(raw)
    rows = []
    for c in spec["cases"]:
        row = execute(spec, c)
        row["checks"] = check(spec, c, row)
        if any(not x["matches"] for x in row["checks"]):
            raise ValueError(json.dumps(row["checks"]))
        rows.append(row)
    return {"schema": "gefi.gfm65.inventory-controls-observed.v1", "scope": spec["scope"],
            "producerVersion": spec["producerVersion"], "fixtureSha256": sha256(raw).hexdigest(),
            "declarationSha256": DECLARATION_SHA, "producerSources": [producer, *producer["dependencies"]],
            "environment": {"python": sys.version, "platform": platform.platform()},
            "study817Calls": 0, "empiricalStatus": "not_run", "cases": rows}


if __name__ == "__main__":
    out = ROOT / "evaluation/results/gfm65-inventory-reader/producer-controls.json"
    if out.exists():
        raise SystemExit("Refusing to overwrite retained observations")
    result = record()
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, indent=2) + "\n")
    checks = [x for r in result["cases"] for x in r["checks"]]
    print(json.dumps({"cases": len(result["cases"]), "checks": len(checks), "matched": sum(x["matches"] for x in checks),
                      "study817Calls": 0, "output": str(out)}))
